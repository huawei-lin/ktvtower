import { searchLimit, searchWindowMs, concurrentSearches } from '../../shared/limits.js'
import { featured } from './featured.js'
import groups from './recommendations.json' with { type: 'json' }
import { windowLimit } from './frequency.js'
import { editionQuery } from '../../shared/edition.js'
import { sify } from 'chinese-conv'
import { media, parseShare, validQuery, validArtwork, providers } from '../../shared/media.js'
import { loadYouTubeKey, searchYouTubeLocal } from './youtube.js'

async function json(url, signal, options) {
  const response = await fetch(url, {
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal,
    ...options,
  })
  if (url === '/api/search' && response.status === 429) return { tracks: [], limited: true }
  if (!response.ok) throw Error('搜索服务暂不可用')
  return response.json()
}
function endpoint(url, params) {
  return url + '?' + new URLSearchParams(params)
}
const normalized = (text) =>
  sify(text.normalize('NFKC'))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
async function vocal(q, signal, enabled) {
  const data = await json(
    endpoint('https://vocadb.net/api/songs', {
      query: q,
      fields: 'PVs',
      maxResults: 8,
      nameMatchMode: 'Auto',
      sort: 'RatingScore',
    }),
    signal
  )
  const tracks = []
  for (const row of data.items) {
    for (const pv of row.pvs || []) {
      if (pv.disabled) continue
      if (pv.service !== 'Youtube') continue
      const id = 'yt:' + pv.pvId
      if (!enabled.includes(media(id)?.provider)) continue
      tracks.push({ id, title: row.name, artist: row.artistString, source: 'VocaDB' })
    }
  }
  return { tracks }
}
// Public song pages give candidate IDs only. Verify titles independently before display.
async function videos(q, signal) {
  const chinese = /\p{Script=Han}/u.test(q)
  const data = await json(
    endpoint('https://' + (chinese ? 'zh' : 'en') + '.wikipedia.org/w/api.php', {
      action: 'query',
      format: 'json',
      origin: '*',
      formatversion: 2,
      generator: 'search',
      gsrlimit: 10,
      gsrsearch: q + (chinese ? ' 歌曲' : ' song'),
      prop: 'extlinks',
      ellimit: 500,
      elprotocol: 'https',
      elquery: 'www.youtube.com',
    }),
    signal
  )
  if (data.error) throw Error('搜索服务暂不可用')
  const words = q.split(/\s+/).map(normalized).filter(Boolean)
  const ids = new Set()
  for (const page of (data.query?.pages || []).sort((a, b) => a.index - b.index)) {
    const name = normalized(page.title)
    if (!words.some((w) => name.includes(w) || w.includes(name))) continue
    for (const link of page.extlinks || []) {
      if (!link.url?.startsWith('https://www.youtube.com/watch?')) continue
      const track = parseShare(link.url)
      if (track?.provider === 'yt') ids.add(track.id)
    }
  }
  const results = await Promise.allSettled(
    [...ids].slice(0, 4).map(async (id) => {
      const { title } = await json(
        endpoint('https://www.youtube.com/oembed', {
          url: 'https://www.youtube.com/watch?v=' + id.slice(3),
          format: 'json',
        }),
        signal
      )
      if (words.every((w) => normalized(title).includes(w))) return { id, title }
    })
  )
  return {
    tracks: results.map((r) => r.value).filter(Boolean),
    partial: results.length > 0 && results.every((r) => r.status === 'rejected'),
  }
}
export function resultTrack(row) {
  const track = media(row?.id, row?.title)
  if (!track || !providers.includes(track.provider) || !row.title) return
  if (['hd', 'sd'].includes(row.definition)) track.definition = row.definition
  if (row.artist && row.artist !== track.artist && typeof row.artist === 'string') {
    track.artist = media(track.id, row.artist).title.slice(0, 48)
    track.label = track.title + ' · ' + track.artist
  }
  if (['VocaDB', 'Karaoke Nerds'].includes(row.source)) track.source = row.source
  if (['karaoke', 'original'].includes(row.catalogEdition))
    track.catalogEdition = row.catalogEdition
  if (typeof row.mv === 'boolean') track.mv = row.mv
  if ((track.provider === 'am' || track.provider === 'sp') && validArtwork(row.artwork))
    track.artwork = row.artwork
  if (Number.isFinite(row.duration) && row.duration > 0) track.duration = Math.round(row.duration)
  return track
}

// Only published names can become cache keys. Keep validated packets separate
// so that a hit respects the same relay message limit as a network response.
const names = new Set([
  ...featured,
  ...Object.values(groups.歌曲)
    .flat()
    .map(([title]) => title),
  ...Object.values(groups.歌手).flat(),
])
const picks = new Map()
const active = new Set()
export function stopSearches() {
  for (const job of active) job.abort()
  active.clear()
  picks.clear()
}
export function searchFor(peer, touch) {
  const canSearch = windowLimit(searchLimit, searchWindowMs)
  let current,
    last = 0
  function cancel() {
    if (current) {
      current.abort()
      active.delete(current)
      current = null
    }
  }
  async function run({ q, id, mv }, enabled, storefront, lang) {
    cancel()
    const reply = (tracks, done, partial, limited) =>
      peer.send({ type: 'results', id, tracks, done, partial, limited })
    if (!Number.isSafeInteger(id) || !validQuery(q)) return
    if (active.size >= concurrentSearches || !canSearch()) return reply([], true, true, true)
    const job = (current = new AbortController())
    active.add(job)
    try {
      const key = names.has(q) && JSON.stringify([q, !!mv, enabled, storefront, lang])
      const cached = key && picks.get(key)
      if (cached && cached.until > Date.now()) {
        touch()
        cached.packets.forEach((tracks, i) =>
          reply(tracks, i === cached.packets.length - 1, false, false)
        )
        return
      }
      const delay = last + 400 - Date.now()
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
      if (job.signal.aborted) return
      last = Date.now()
      touch()
      const signal = AbortSignal.any([job.signal, AbortSignal.timeout(7500)])
      const formatTracks = (rows) =>
        (rows || [])
          .map(resultTrack)
          .filter((t) => t && enabled.includes(t.provider))
          .slice(0, 64)
          .map(
            ({ id, title, artist, source, catalogEdition, mv, definition, artwork, duration }) => ({
              id,
              title,
              artist,
              source,
              ...(catalogEdition ? { catalogEdition } : {}),
              ...(typeof mv === 'boolean' ? { mv } : {}),
              definition,
              ...(artwork ? { artwork } : {}),
              ...(duration ? { duration } : {}),
            })
          )

      const needServer = enabled.includes('yt') || (!mv && enabled.includes('am'))
      if (!needServer) return reply([], true, false)

      const packets = []
      let limited = false,
        partial = false,
        catalogHit = false

      try {
        const data = await json('/api/search', signal, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            q,
            mv: !!mv,
            enabled,
            ...(storefront ? { storefront } : {}),
            ...(lang ? { lang } : {}),
          }),
        })
        limited ||= !!data.limited
        partial ||= !!data.partial
        catalogHit = !!data.catalogHit
        const tracks = formatTracks(data.tracks)
        if (job.signal.aborted) return
        if (tracks.length) packets.push(tracks)
        const needFallback = enabled.includes('yt') && !catalogHit
        reply(tracks, !needFallback, partial, limited)
        if (!needFallback) {
          if (key && !job.signal.aborted && !partial && !limited && packets.length) {
            if (picks.size >= 64) picks.delete(picks.keys().next().value)
            picks.set(key, { until: Date.now() + 3600000, packets })
          }
          return
        }
      } catch {
        partial = true
        if (job.signal.aborted) return
        if (!enabled.includes('yt')) return reply([], true, true, limited)
        reply([], false, true, limited)
      }

      const { title } = editionQuery(q)
      const fallback = [vocal(title, signal, enabled), videos(title, signal)]
      if (loadYouTubeKey()) fallback.push(searchYouTubeLocal(q, signal))
      let left = fallback.length
      await Promise.all(
        fallback.map(async (query) => {
          let tracks = []
          try {
            const data = await query
            limited ||= !!data.limited
            partial ||= !!data.partial
            tracks = formatTracks(data.tracks)
          } catch {
            partial = true
          }
          if (job.signal.aborted) return
          if (tracks.length) packets.push(tracks)
          reply(tracks, --left === 0, partial, limited)
        })
      )
      if (key && !job.signal.aborted && !partial && !limited && packets.length) {
        if (picks.size >= 64) picks.delete(picks.keys().next().value)
        picks.set(key, { until: Date.now() + 3600000, packets })
      }
    } finally {
      active.delete(job)
      if (current === job) current = null
    }
  }
  return { run, cancel }
}
