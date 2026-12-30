import { media, validQuery } from '../../shared/media.js'
import { editionQuery } from '../../shared/edition.js'

const STORAGE_KEY = 'ktvtower.youtube.key.v1'
const CACHE_TTL = 24 * 60 * 60 * 1000
const EMPTY_TTL = 60 * 60 * 1000
const CACHE_MAX = 200
const COOLDOWN_MS = 10 * 60 * 1000
const KEY_PATTERN = /^[A-Za-z0-9_-]{20,80}$/

const cache = new Map()
let cooldownUntil = 0

export function resetLocalYouTubeCache() {
  cache.clear()
  cooldownUntil = 0
}

export function validYouTubeKey(raw) {
  return typeof raw === 'string' && KEY_PATTERN.test(raw.trim())
}

export function loadYouTubeKey() {
  try {
    const value = localStorage.getItem(STORAGE_KEY) || ''
    return validYouTubeKey(value) ? value.trim() : ''
  } catch {
    return ''
  }
}

export function saveYouTubeKey(raw) {
  const key = typeof raw === 'string' ? raw.trim() : ''
  if (!validYouTubeKey(key)) return false
  try {
    localStorage.setItem(STORAGE_KEY, key)
  } catch {
    return false
  }
  resetLocalYouTubeCache()
  return true
}

export function clearYouTubeKey() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore storage errors when disabled.
  }
  resetLocalYouTubeCache()
}

const normalize = (q) => q.trim().normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')

function readCache(key) {
  const entry = cache.get(key)
  if (!entry) return null
  if (entry.expires <= Date.now()) {
    cache.delete(key)
    return null
  }
  cache.delete(key)
  cache.set(key, entry)
  return entry.tracks
}

function writeCache(key, tracks) {
  cache.delete(key)
  cache.set(key, { tracks, expires: Date.now() + (tracks.length ? CACHE_TTL : EMPTY_TTL) })
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value)
}

async function addQuality(tracks, options) {
  const details = new URLSearchParams({
    part: 'contentDetails',
    id: tracks.map((t) => t.id.slice(3)).join(','),
    fields: 'items(id,contentDetails/definition)',
  })
  try {
    const info = await fetch('https://www.googleapis.com/youtube/v3/videos?' + details, options)
    if (info.ok)
      for (const row of (await info.json()).items || []) {
        const track = tracks.find((t) => t.id === 'yt:' + row.id)
        if (track && ['hd', 'sd'].includes(row.contentDetails?.definition))
          track.definition = row.contentDetails.definition
      }
  } catch {
    // Quality metadata is optional.
  }
}

async function fetchTerm(term, key, signal) {
  const cacheKey = normalize(term)
  const cached = readCache(cacheKey)
  if (cached) return cached
  if (Date.now() < cooldownUntil) throw Error('YouTube quota cooldown')
  // Send origin-only referrer so Google Cloud HTTP-referrer key restrictions work
  // without ever exposing room paths or invite fragments.
  const options = {
    signal,
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'origin',
    headers: { 'X-Goog-Api-Key': key },
  }
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    videoSyndicated: 'true',
    videoCategoryId: '10',
    safeSearch: 'moderate',
    maxResults: '10',
    q: term,
    fields: 'items(id/videoId,snippet/title)',
  })
  const response = await fetch('https://www.googleapis.com/youtube/v3/search?' + params, options)
  if (!response.ok) {
    if (response.status === 429) cooldownUntil = Date.now() + COOLDOWN_MS
    else if (response.status === 403) {
      const text = await response.text().catch(() => '')
      if (/quotaExceeded|dailyLimitExceeded|rateLimitExceeded/i.test(text))
        cooldownUntil = Date.now() + COOLDOWN_MS
    }
    throw Error('YouTube API error')
  }
  const tracks = []
  for (const item of (await response.json()).items || []) {
    const title = item.snippet?.title
      ?.replaceAll('&amp;', '&')
      .replaceAll('&#39;', "'")
      .replaceAll('&quot;', '"')
    const track = media('yt:' + item.id?.videoId, title)
    if (track) tracks.push(track)
  }
  if (tracks.length) await addQuality(tracks, options)
  writeCache(cacheKey, tracks)
  return tracks
}

export async function searchYouTubeLocal(q, signal) {
  const key = loadYouTubeKey()
  if (!key) return { tracks: [], partial: false }
  const { title, preference } = editionQuery(q)
  const backing =
    preference === 'karaoke' ? q : title + (/\p{Script=Han}/u.test(title) ? ' 伴奏' : ' karaoke')
  const terms = [...new Set([title, backing].filter(validQuery))]
  const settled = await Promise.allSettled(terms.map((term) => fetchTerm(term, key, signal)))
  const tracks = [...new Map(settled.flatMap((x) => x.value || []).map((t) => [t.id, t])).values()]
  const partial = settled.some((x) => x.status === 'rejected')
  return { tracks, partial }
}
