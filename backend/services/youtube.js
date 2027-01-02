import { media } from '../../shared/media.js'

const YOUTUBE_CACHE_TTL = 24 * 60 * 60 * 1000
const YOUTUBE_EMPTY_TTL = 60 * 60 * 1000
const YOUTUBE_CACHE_MAX = 200
const YOUTUBE_COOLDOWN_MS = 10 * 60 * 1000

const youtubeCache = new Map()
let youtubeCooldownUntil = 0

export function resetYouTubeCache() {
  youtubeCache.clear()
  youtubeCooldownUntil = 0
}

function normalizeYouTubeQuery(q) {
  return q.trim().normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
}

function youtubeCacheRequest(key) {
  return new Request('https://cache.ktvtower.internal/api/youtube?q=' + encodeURIComponent(key))
}

function readMemoryCache(key) {
  const entry = youtubeCache.get(key)
  if (!entry) return null
  if (entry.expires <= Date.now()) {
    youtubeCache.delete(key)
    return null
  }
  youtubeCache.delete(key)
  youtubeCache.set(key, entry)
  return entry.tracks
}

function writeMemoryCache(key, tracks, ttl) {
  youtubeCache.delete(key)
  youtubeCache.set(key, { tracks, expires: Date.now() + ttl })
  if (youtubeCache.size > YOUTUBE_CACHE_MAX) {
    youtubeCache.delete(youtubeCache.keys().next().value)
  }
}

async function readYouTubeCache(key) {
  const mem = readMemoryCache(key)
  if (mem) return mem
  try {
    const store = globalThis.caches?.default
    if (!store) return null
    const hit = await store.match(youtubeCacheRequest(key))
    if (!hit?.ok) return null
    const data = await hit.json()
    if (!Array.isArray(data?.tracks)) return null
    writeMemoryCache(key, data.tracks, data.tracks.length ? YOUTUBE_CACHE_TTL : YOUTUBE_EMPTY_TTL)
    return data.tracks
  } catch {
    return null
  }
}

async function writeYouTubeCache(key, tracks) {
  const ttl = tracks.length ? YOUTUBE_CACHE_TTL : YOUTUBE_EMPTY_TTL
  writeMemoryCache(key, tracks, ttl)
  try {
    const store = globalThis.caches?.default
    if (!store) return
    await store.put(
      youtubeCacheRequest(key),
      Response.json(
        { tracks },
        { headers: { 'Cache-Control': 'public, max-age=' + Math.floor(ttl / 1000) } }
      )
    )
  } catch {
    // Cache API errors must never break search responses.
  }
}

async function addQuality(tracks, options, metaOut) {
  const details = new URLSearchParams({
    part: metaOut ? 'snippet,contentDetails,status,statistics' : 'contentDetails',
    id: tracks.map((t) => t.id.slice(3)).join(','),
    fields: metaOut
      ? 'items(id,snippet(title,channelTitle,categoryId),contentDetails(duration,definition),status(embeddable,privacyStatus),statistics/viewCount)'
      : 'items(id,contentDetails/definition)',
  })
  try {
    const info = await fetch('https://www.googleapis.com/youtube/v3/videos?' + details, options)
    if (info.ok)
      for (const row of (await info.json()).items || []) {
        if (metaOut) metaOut.push(row)
        const track = tracks.find((t) => t.id === 'yt:' + row.id)
        if (track && ['hd', 'sd'].includes(row.contentDetails?.definition))
          track.definition = row.contentDetails.definition
      }
  } catch {
    // The optional quality lookup must not discard usable search results.
  }
}

export async function youtubeTracks(q, key, observe, metaOut) {
  const started = Date.now()
  const options = {
    redirect: 'manual',
    signal: AbortSignal.timeout(5500),
    headers: { 'X-Goog-Api-Key': key },
  }
  const cacheKey = normalizeYouTubeQuery(q)
  const cached = await readYouTubeCache(cacheKey)
  if (cached) {
    observe?.('yt_hit', cached.length, Date.now() - started)
    return cached
  }
  if (Date.now() < youtubeCooldownUntil) {
    observe?.('yt_quota', 0, Date.now() - started)
    throw Error('YouTube search unavailable')
  }
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    videoSyndicated: 'true',
    videoCategoryId: '10',
    safeSearch: 'moderate',
    maxResults: '10',
    q,
    fields: 'items(id/videoId,snippet/title)',
  })
  let result
  try {
    result = await fetch('https://www.googleapis.com/youtube/v3/search?' + params, options)
  } catch (err) {
    observe?.('yt_err', 0, Date.now() - started)
    throw err
  }
  if (!result.ok) {
    let quota = false
    if (result.status === 429) {
      quota = true
      youtubeCooldownUntil = Date.now() + YOUTUBE_COOLDOWN_MS
    } else if (result.status === 403) {
      const text = await result.text().catch(() => '')
      if (/quotaExceeded|dailyLimitExceeded|rateLimitExceeded/i.test(text)) {
        quota = true
        youtubeCooldownUntil = Date.now() + YOUTUBE_COOLDOWN_MS
      }
    }
    observe?.(quota ? 'yt_quota' : 'yt_err', 0, Date.now() - started)
    throw Error('YouTube search unavailable')
  }
  const tracks = []
  for (const item of (await result.json()).items || []) {
    const title = item.snippet?.title
      ?.replaceAll('&amp;', '&')
      .replaceAll('&#39;', "'")
      .replaceAll('&quot;', '"')
    const track = media('yt:' + item.id?.videoId, title)
    if (track) tracks.push(track)
  }

  if (tracks.length) await addQuality(tracks, options, metaOut)
  await writeYouTubeCache(cacheKey, tracks)
  observe?.('yt_miss', tracks.length, Date.now() - started)
  return tracks
}
