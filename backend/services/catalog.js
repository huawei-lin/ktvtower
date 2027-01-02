import { catalogResultLimit } from '../../shared/limits.js'
import { media } from '../../shared/media.js'
import { buildSongKeySet, isAsciiAlnum, parseCatalogQuery } from '../../shared/catalog-keys.js'
import {
  MAX_DURATION_SEC,
  MIN_DURATION_SEC,
  parseIsoDuration,
  parseOnDemandCandidate,
} from '../../shared/catalog-parse.js'

const CATALOG_CACHE_TTL = 60 * 60 * 1000
const CATALOG_EMPTY_TTL = 10 * 60 * 1000
const CATALOG_EDGE_TTL = 6 * 60 * 60
const CATALOG_EDGE_EMPTY_TTL = 15 * 60
const CATALOG_CACHE_MAX = 200

const MAX_FETCH_IDS = 48
const JOIN_DRIVE_LIMIT = 32
const JOIN_RESULT_LIMIT = 24
const MAX_INGEST_PER_QUERY = 4
const MAX_INGEST_PER_EDITION = 2
const MAX_INGEST_PER_HOUR = 20
const INGEST_WINDOW_MS = 60 * 60 * 1000
const PRUNE_BATCH_LIMIT = 1000
const MAX_ON_DEMAND_ROWS = 20000
const TRANSIENT_COOLDOWN_MS = 5 * 60 * 1000
const QUOTA_COOLDOWN_MS = 30 * 60 * 1000
const QUOTA_ERROR = /quota|limit|exceeded|full|storage|too many|rate|429/i

const catalogCache = new Map()
let ingestTimes = []
let readBlockedUntil = 0
let writeBlockedUntil = 0

export function resetCatalogCache() {
  catalogCache.clear()
  ingestTimes = []
  readBlockedUntil = 0
  writeBlockedUntil = 0
}

function cooldownFor(err) {
  const text = String(err?.message || err || '')
  return QUOTA_ERROR.test(text) ? QUOTA_COOLDOWN_MS : TRANSIENT_COOLDOWN_MS
}

function cacheRequest(key) {
  return new Request('https://cache.ktvtower.internal/api/catalog?q=' + encodeURIComponent(key))
}

function readMemory(key) {
  const entry = catalogCache.get(key)
  if (!entry) return null
  if (entry.expires <= Date.now()) {
    catalogCache.delete(key)
    return null
  }
  catalogCache.delete(key)
  catalogCache.set(key, entry)
  return entry.tracks
}

function writeMemory(key, tracks, ttl) {
  catalogCache.delete(key)
  catalogCache.set(key, { tracks, expires: Date.now() + ttl })
  if (catalogCache.size > CATALOG_CACHE_MAX) {
    catalogCache.delete(catalogCache.keys().next().value)
  }
}

async function readCache(key) {
  const mem = readMemory(key)
  if (mem) return mem
  try {
    const store = globalThis.caches?.default
    if (!store) return null
    const hit = await store.match(cacheRequest(key))
    if (!hit?.ok) return null
    const data = await hit.json()
    if (!Array.isArray(data?.tracks)) return null
    writeMemory(key, data.tracks, data.tracks.length ? CATALOG_CACHE_TTL : CATALOG_EMPTY_TTL)
    return data.tracks
  } catch {
    return null
  }
}

async function writeCache(key, tracks) {
  const memTtl = tracks.length ? CATALOG_CACHE_TTL : CATALOG_EMPTY_TTL
  const edgeTtl = tracks.length ? CATALOG_EDGE_TTL : CATALOG_EDGE_EMPTY_TTL
  writeMemory(key, tracks, memTtl)
  try {
    const store = globalThis.caches?.default
    if (!store) return
    await store.put(
      cacheRequest(key),
      Response.json({ tracks }, { headers: { 'Cache-Control': 'public, max-age=' + edgeTtl } })
    )
  } catch {
    // Cache API errors must never break search responses.
  }
}

const SQL_EXACT =
  'SELECT song_id, prio FROM song_keys WHERE k = ? AND ed = ? ORDER BY prio DESC, song_id DESC LIMIT ?'
const SQL_PREFIX =
  'SELECT song_id, prio FROM song_keys WHERE k > ? AND k < ? ORDER BY k, ed, prio, song_id LIMIT ?'
const SQL_JOIN =
  'WITH c AS (SELECT song_id, prio FROM song_keys WHERE k = ? AND ed = ? ORDER BY prio DESC, song_id DESC LIMIT ?) ' +
  'SELECT c.song_id, c.prio FROM c ' +
  'JOIN song_keys k2 ON k2.song_id = c.song_id AND k2.k = ? ' +
  'ORDER BY c.prio DESC, c.song_id DESC LIMIT ?'

function buildKeyPlans(parsed) {
  const { tokens, joined, hasHan, preference } = parsed
  if (!joined) return []

  const plans = []
  const exact = (key, tier, limit) => {
    const oLimit =
      preference === 'original'
        ? Math.ceil(limit * 0.75)
        : preference === 'karaoke'
          ? Math.max(4, Math.floor(limit * 0.25))
          : Math.ceil(limit / 2)
    const kLimit = Math.max(4, limit - oLimit)
    plans.push({ sql: SQL_EXACT, args: [key, 0, oLimit], tier })
    plans.push({ sql: SQL_EXACT, args: [key, 1, kLimit], tier })
  }
  const prefix = (key, tier, limit) =>
    plans.push({ sql: SQL_PREFIX, args: [key, key + '\uffff', limit], tier })
  const join = (driveKey, probeKey, tier) => {
    const drive = Math.ceil(JOIN_DRIVE_LIMIT / 2)
    const res = Math.ceil(JOIN_RESULT_LIMIT / 2)
    plans.push({ sql: SQL_JOIN, args: [driveKey, 0, drive, probeKey, res], tier })
    plans.push({ sql: SQL_JOIN, args: [driveKey, 1, drive, probeKey, res], tier })
  }

  if (tokens.length === 1) {
    const w = joined
    if (hasHan) {
      exact('t:' + w, 0, 24)
      exact('a:' + w, 1, 24)
      if (w.length >= 2) prefix('t:' + w, 3, 20)
    } else if (isAsciiAlnum(w)) {
      if (w.length === 1) {
        exact('t:' + w, 0, 12)
      } else {
        exact('t:' + w, 0, 16)
        exact('a:' + w, 1, 16)
        if (w.length <= 10) exact('i:' + w, 2, 16)
        exact('p:' + w, 2, 16)
        if (w.length >= 3) {
          prefix('t:' + w, 3, 12)
          prefix('p:' + w, 3, 12)
          prefix('a:' + w, 3, 12)
        }
      }
    } else {
      exact('t:' + w, 0, 20)
      exact('a:' + w, 1, 20)
      if (w.length >= 2) prefix('t:' + w, 3, 16)
    }
    return plans
  }

  // Multi-token query: match exact joined title/artist plus bounded artist+title pairs.
  exact('t:' + joined, 0, 20)
  exact('a:' + joined, 1, 20)
  if (joined.length >= 3) prefix('t:' + joined, 3, 12)

  // Try up to 2 split boundaries (covers "artist title", "title artist", "jay chou 晴天", "ed sheeran shape of you").
  const splits = []
  if (tokens.length === 2) {
    splits.push([tokens[0], tokens[1]])
  } else {
    splits.push([tokens[0], tokens.slice(1).join('')])
    splits.push([tokens.slice(0, 2).join(''), tokens.slice(2).join('')])
  }

  for (const [left, right] of splits) {
    if (!left || !right) continue
    // Direction 1: left = artist, right = title / pinyin / initials
    join('t:' + right, 'a:' + left, 0)
    if (isAsciiAlnum(right) && right.length >= 2) {
      if (right.length <= 8) join('i:' + right, 'a:' + left, 1)
      join('p:' + right, 'a:' + left, 1)
    }
    // Direction 2: left = title / pinyin / initials, right = artist
    join('t:' + left, 'a:' + right, 0)
    if (isAsciiAlnum(left) && left.length >= 2) {
      if (left.length <= 8) join('i:' + left, 'a:' + right, 1)
      join('p:' + left, 'a:' + right, 1)
    }
  }

  return plans
}

function selectBalanced(rows, preference, limit = catalogResultLimit) {
  if (rows.length <= limit) return rows
  const karaoke = rows.filter((r) => r.edition === 'karaoke')
  const original = rows.filter((r) => r.edition === 'original')
  if (!karaoke.length || !original.length) return rows.slice(0, limit)

  const kQuota =
    preference === 'karaoke'
      ? Math.ceil(limit * 0.75)
      : preference === 'original'
        ? Math.floor(limit * 0.25)
        : Math.floor(limit / 2)
  const oQuota = limit - kQuota

  const picked = new Set()
  const out = []
  const take = (list, count) => {
    let added = 0
    for (const row of list) {
      if (added >= count || out.length >= limit) break
      if (picked.has(row.id)) continue
      picked.add(row.id)
      out.push(row)
      added++
    }
  }

  if (preference === 'karaoke') {
    take(karaoke, kQuota)
    take(original, oQuota)
  } else {
    take(original, oQuota)
    take(karaoke, kQuota)
  }
  take(rows, limit - out.length)

  return out.sort(
    (a, b) =>
      a._tier - b._tier ||
      Number(preference ? b.edition === preference : false) -
        Number(preference ? a.edition === preference : false) ||
      b.prio - a.prio ||
      b.hd - a.hd ||
      a.id - b.id
  )
}

function toTrack(row) {
  const track = media('yt:' + row.vid, row.title)
  if (!track) return null
  if (row.artist) {
    track.artist = row.artist
    track.label = track.title + ' · ' + row.artist
  }
  if (row.edition === 'karaoke' || row.edition === 'original') track.catalogEdition = row.edition
  track.mv = Boolean(row.mv)
  if (row.hd) track.definition = 'hd'
  return track
}

export async function searchCatalog(query, env, observe) {
  const db = env?.CATALOG_DB
  if (!db) return []

  const started = Date.now()
  const parsed = parseCatalogQuery(query)
  if (!parsed.joined) return []

  const cacheKey = (parsed.preference || 'all') + ':' + parsed.tokens.join(' ')
  const cached = await readCache(cacheKey)
  if (cached) {
    observe?.('d1_hit', cached.length, Date.now() - started)
    return cached
  }
  if (Date.now() < readBlockedUntil) return []

  const plans = buildKeyPlans(parsed)
  if (!plans.length) return []

  try {
    const batches = await db.batch(plans.map((plan) => db.prepare(plan.sql).bind(...plan.args)))
    const bestTier = new Map()
    for (let i = 0; i < plans.length; i++) {
      const tier = plans[i].tier
      const rows = batches[i]?.results || []
      for (const row of rows) {
        const prev = bestTier.get(row.song_id)
        if (prev === undefined || tier < prev) bestTier.set(row.song_id, tier)
      }
    }

    const ids = [...bestTier.entries()]
      .sort((a, b) => a[1] - b[1])
      .slice(0, MAX_FETCH_IDS)
      .map(([id]) => id)

    if (!ids.length) {
      await writeCache(cacheKey, [])
      observe?.('d1_miss', 0, Date.now() - started)
      return []
    }

    const placeholders = ids.map(() => '?').join(', ')
    const fetched = await db
      .prepare(
        `SELECT id, vid, title, artist, edition, mv, hd, prio FROM songs WHERE id IN (${placeholders})`
      )
      .bind(...ids)
      .all()

    const ranked = (fetched?.results || [])
      .map((row) => ({ ...row, _tier: bestTier.get(row.id) ?? 9 }))
      .sort(
        (a, b) =>
          a._tier - b._tier ||
          Number(parsed.preference ? b.edition === parsed.preference : false) -
            Number(parsed.preference ? a.edition === parsed.preference : false) ||
          b.prio - a.prio ||
          b.hd - a.hd ||
          a.id - b.id
      )

    const tracks = selectBalanced(ranked, parsed.preference, catalogResultLimit)
      .map(toTrack)
      .filter(Boolean)

    await writeCache(cacheKey, tracks)
    observe?.('d1_miss', tracks.length, Date.now() - started)
    return tracks
  } catch (err) {
    readBlockedUntil = Date.now() + cooldownFor(err)
    observe?.('d1_err', 0, Date.now() - started)
    return []
  }
}

export async function ingestCatalogCandidates(query, rawVideos, env, observe) {
  const db = env?.CATALOG_DB
  if (!db || !Array.isArray(rawVideos) || !rawVideos.length) return 0

  const nowMs = Date.now()
  if (nowMs < writeBlockedUntil || nowMs < readBlockedUntil) return 0
  ingestTimes = ingestTimes.filter((t) => nowMs - t < INGEST_WINDOW_MS)
  if (ingestTimes.length >= MAX_INGEST_PER_HOUR) return 0

  const seen = new Set()
  const accepted = []
  const counts = { original: 0, karaoke: 0 }

  for (const video of rawVideos) {
    if (accepted.length >= MAX_INGEST_PER_QUERY) break
    const entry = parseOnDemandCandidate(video, query)
    if (!entry || seen.has(entry.vid)) continue
    if (counts[entry.edition] >= MAX_INGEST_PER_EDITION) continue
    const keys = buildSongKeySet(entry, null)
    if (!keys.length) continue
    seen.add(entry.vid)
    counts[entry.edition]++
    accepted.push({ ...entry, keys })
  }
  if (!accepted.length) return 0

  const started = Date.now()
  const verifiedAt = Math.floor(started / 1000)
  const stmts = []
  for (const item of accepted) {
    stmts.push(
      db
        .prepare(
          'INSERT INTO songs (vid, title, artist, edition, mv, hd, prio, verified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(vid) DO NOTHING'
        )
        .bind(
          item.vid,
          item.title,
          item.artist,
          item.edition,
          item.mv ? 1 : 0,
          item.hd ? 1 : 0,
          item.prio,
          verifiedAt
        )
    )
    const ed = item.edition === 'karaoke' ? 1 : 0
    for (const k of item.keys) {
      stmts.push(
        db
          .prepare(
            'INSERT OR IGNORE INTO song_keys (k, ed, prio, song_id) SELECT ?, ?, ?, id FROM songs WHERE vid = ? AND prio = ?'
          )
          .bind(k, ed, item.prio, item.vid, item.prio)
      )
    }
  }

  try {
    await db.batch(stmts)
    ingestTimes.push(nowMs)
    const parsed = parseCatalogQuery(query)
    if (parsed.tokens.length) {
      const suffix = ':' + parsed.tokens.join(' ')
      const store = globalThis.caches?.default
      for (const prefix of ['all', 'karaoke', 'original']) {
        const key = prefix + suffix
        catalogCache.delete(key)
        if (store) await store.delete(cacheRequest(key)).catch(() => {})
      }
    }
    observe?.('d1_ingest', accepted.length, Date.now() - started)
    return accepted.length
  } catch (err) {
    writeBlockedUntil = Date.now() + cooldownFor(err)
    observe?.('d1_err', 0, Date.now() - started)
    return 0
  }
}

export async function pruneCatalog(
  env,
  observe,
  limit = PRUNE_BATCH_LIMIT,
  maxOnDemand = MAX_ON_DEMAND_ROWS
) {
  const db = env?.CATALOG_DB
  const apiKey = env?.YOUTUBE_API_KEY
  if (!db || !apiKey) return { checked: 0, kept: 0, dropped: 0 }

  const started = Date.now()
  const batchLimit = Math.max(1, Math.min(PRUNE_BATCH_LIMIT, Math.floor(limit)))
  let rows = []
  try {
    const selected = await db
      .prepare(
        'SELECT id, vid FROM songs ORDER BY CASE WHEN prio <= 60 THEN 0 ELSE 1 END, verified_at ASC LIMIT ?'
      )
      .bind(batchLimit)
      .all()
    rows = selected?.results || []
  } catch {
    observe?.('d1_err', 0, Date.now() - started)
    return { checked: 0, kept: 0, dropped: 0 }
  }
  if (!rows.length) return { checked: 0, kept: 0, dropped: 0 }

  const keepIds = []
  const dropIds = []
  for (let i = 0; i < rows.length; i += 50) {
    const chunk = rows.slice(i, i + 50)
    const params = new URLSearchParams({
      part: 'contentDetails,status',
      id: chunk.map((r) => r.vid).join(','),
      fields: 'items(id,contentDetails/duration,status(embeddable,privacyStatus))',
    })
    let res
    try {
      res = await fetch('https://www.googleapis.com/youtube/v3/videos?' + params, {
        redirect: 'manual',
        headers: { 'X-Goog-Api-Key': apiKey },
        signal: AbortSignal.timeout(10000),
      })
    } catch {
      break
    }
    if (!res.ok) break
    const items = (await res.json()).items || []
    const byVid = new Map(items.map((item) => [item.id, item]))
    for (const row of chunk) {
      const info = byVid.get(row.vid)
      const dur = parseIsoDuration(info?.contentDetails?.duration)
      const ok =
        info?.status?.embeddable === true &&
        info?.status?.privacyStatus === 'public' &&
        dur >= MIN_DURATION_SEC &&
        dur <= MAX_DURATION_SEC
      if (ok) keepIds.push(row.id)
      else dropIds.push(row.id)
    }
  }

  // Cap total on-demand rows (prio <= 60) so curated tracks are never squeezed out.
  if (Number.isFinite(maxOnDemand) && maxOnDemand >= 0) {
    try {
      const overflow = await db
        .prepare(
          'SELECT id FROM songs WHERE prio <= 60 ORDER BY verified_at DESC, id DESC LIMIT -1 OFFSET ?'
        )
        .bind(Math.floor(maxOnDemand))
        .all()
      const dropSet = new Set(dropIds)
      for (const row of overflow?.results || []) {
        if (!dropSet.has(row.id)) {
          dropIds.push(row.id)
          dropSet.add(row.id)
        }
      }
      if (dropSet.size) {
        for (let i = keepIds.length - 1; i >= 0; i--)
          if (dropSet.has(keepIds[i])) keepIds.splice(i, 1)
      }
    } catch {
      // Non-fatal; continue with verified removals.
    }
  }

  const nowSec = Math.floor(Date.now() / 1000)
  const deleteStmts = []
  const updateStmts = []
  for (let i = 0; i < dropIds.length; i += 50) {
    const ids = dropIds.slice(i, i + 50)
    const ph = ids.map(() => '?').join(', ')
    deleteStmts.push(db.prepare(`DELETE FROM song_keys WHERE song_id IN (${ph})`).bind(...ids))
    deleteStmts.push(db.prepare(`DELETE FROM songs WHERE id IN (${ph})`).bind(...ids))
  }
  for (let i = 0; i < keepIds.length; i += 50) {
    const ids = keepIds.slice(i, i + 50)
    const ph = ids.map(() => '?').join(', ')
    updateStmts.push(
      db.prepare(`UPDATE songs SET verified_at = ? WHERE id IN (${ph})`).bind(nowSec, ...ids)
    )
  }
  deleteStmts.push(db.prepare('DELETE FROM song_keys WHERE song_id NOT IN (SELECT id FROM songs)'))

  // Run deletes first so a full database can always reclaim space even if updates fail.
  try {
    if (deleteStmts.length) await db.batch(deleteStmts)
    if (updateStmts.length) await db.batch(updateStmts)
  } catch (err) {
    writeBlockedUntil = Date.now() + cooldownFor(err)
    observe?.('d1_err', 0, Date.now() - started)
    return { checked: keepIds.length + dropIds.length, kept: keepIds.length, dropped: 0 }
  }

  observe?.('d1_prune', dropIds.length, Date.now() - started)
  return { checked: keepIds.length + dropIds.length, kept: keepIds.length, dropped: dropIds.length }
}
