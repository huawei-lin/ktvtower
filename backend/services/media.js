import { editionQuery } from '../../shared/edition.js'
import { qqVideos, karaoke } from './discovery.js'
import {
  appleDeveloperToken,
  appleTracks,
  hasApple,
  validAppleLang,
  validStorefront,
} from './apple.js'
import { media, parseShare, validQuery } from '../../shared/media.js'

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

function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}

// Lookup is deliberately separate from room signaling. No room parameters or cookies
// are forwarded, and the server only contacts fixed provider endpoints.
export async function mediaRequest(request, env) {
  const url = new URL(request.url)
  if (request.method === 'POST' && url.pathname === '/api/search') {
    if (
      request.headers.get('Content-Type') !== 'application/json' ||
      Number(request.headers.get('Content-Length')) > 1024
    )
      return json({}, 400)
    let body
    try {
      // A streamed request may have no Content-Length. Bound it before parsing.
      const bytes = new Uint8Array(1024)
      let length = 0
      for await (const chunk of request.body) {
        if (length + chunk.byteLength > bytes.length) return json({}, 413)
        bytes.set(chunk, length)
        length += chunk.byteLength
      }
      body = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)))
    } catch {
      return json({}, 400)
    }
    const query = body?.q
    if (!validQuery(query)) return json({}, 400)
    const options = { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(4800) }
    const enabled = Array.isArray(body.enabled) ? body.enabled : ['qq', 'yt', 'jm']
    const queries = []
    const { title, preference } = editionQuery(query)
    // Only the submitted song gets an additional lookup. A tag change is local.
    const backing =
      preference === 'karaoke'
        ? query
        : title + (/\p{Script=Han}/u.test(title) ? ' 伴奏' : ' karaoke')
    const terms = [...new Set([title, backing].filter(validQuery))]
    if (enabled.includes('qq')) for (const term of terms) queries.push(qqVideos(term, options))
    if (enabled.includes('yt')) queries.push(karaoke(title, options))
    if (enabled.includes('am') && hasApple(env) && !body.mv) {
      const storefront = validStorefront(body.storefront) ? body.storefront : undefined
      const lang = validAppleLang(body.lang) ? body.lang : undefined
      for (const term of terms) queries.push(appleTracks(term, storefront, lang, env, options))
    }
    for (const [name, key] of [
      ['youtube', env.YOUTUBE_API_KEY],
      ['jamendo', env.JAMENDO_CLIENT_ID],
    ]) {
      if (
        !key ||
        !enabled.includes(name === 'youtube' ? 'yt' : 'jm') ||
        (name === 'jamendo' && body.mv)
      )
        continue
      for (const term of terms) {
        const local = new URL('/api/' + name, url)
        local.searchParams.set('q', term)
        queries.push(
          mediaRequest(new Request(local), env).then(async (r) => {
            if (!r.ok) throw Error('Search unavailable')
            return (await r.json()).tracks
          })
        )
      }
    }
    const results = await Promise.allSettled(queries)
    return json(
      {
        tracks: [
          ...new Map(
            results.flatMap((x) => x.value || []).map((track) => [track.id, track])
          ).values(),
        ],
        partial: results.some((x) => x.status === 'rejected'),
      },
      results.length && results.every((x) => x.status === 'rejected') ? 502 : 200
    )
  }
  if (request.method !== 'GET') return json({}, 405)
  const route = url.pathname
  const get = (key) => url.searchParams.get(key) || ''
  const options = { redirect: 'manual', signal: AbortSignal.timeout(5500) }
  try {
    if (route === '/api/sources')
      return json({
        jamendo: !!env.JAMENDO_CLIENT_ID,
        youtube: !!env.YOUTUBE_API_KEY,
        apple: hasApple(env),
      })
    if (route === '/api/apple/token') {
      if (!hasApple(env)) return json({}, 404)
      return json(await appleDeveloperToken(env, url.origin))
    }
    if (route === '/api/youtube' && env.YOUTUBE_API_KEY) {
      const q = get('q').trim()
      if (!q || q.length > 80 || q.includes('://')) return json({}, 400)
      const cacheKey = normalizeYouTubeQuery(q)
      const cached = await readYouTubeCache(cacheKey)
      if (cached) return json({ tracks: cached })
      if (Date.now() < youtubeCooldownUntil) return json({}, 502)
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
      const result = await fetch('https://www.googleapis.com/youtube/v3/search?' + params, {
        ...options,
        headers: { 'X-Goog-Api-Key': env.YOUTUBE_API_KEY },
      })
      if (!result.ok) {
        if (result.status === 429) {
          youtubeCooldownUntil = Date.now() + YOUTUBE_COOLDOWN_MS
        } else if (result.status === 403) {
          const text = await result.text().catch(() => '')
          if (/quotaExceeded|dailyLimitExceeded|rateLimitExceeded/i.test(text))
            youtubeCooldownUntil = Date.now() + YOUTUBE_COOLDOWN_MS
        }
        return json({}, 502)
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
      if (tracks.length) {
        const details = new URLSearchParams({
          part: 'contentDetails',
          id: tracks.map((t) => t.id.slice(3)).join(','),
          fields: 'items(id,contentDetails/definition)',
        })
        try {
          const info = await fetch('https://www.googleapis.com/youtube/v3/videos?' + details, {
            ...options,
            headers: { 'X-Goog-Api-Key': env.YOUTUBE_API_KEY },
          })
          if (info.ok)
            for (const row of (await info.json()).items || []) {
              const track = tracks.find((t) => t.id === 'yt:' + row.id)
              if (track && ['hd', 'sd'].includes(row.contentDetails?.definition))
                track.definition = row.contentDetails.definition
            }
        } catch {
          // The optional quality lookup must not discard usable search results.
        }
      }
      await writeYouTubeCache(cacheKey, tracks)
      return json({ tracks })
    }
    if (route === '/api/b23' && /^[A-Za-z0-9_-]{3,32}$/.test(get('code'))) {
      const result = await fetch('https://b23.tv/' + get('code'), options)
      const target = parseShare(result.headers.get('location') || '')
      await result.body?.cancel()
      if (target?.provider === 'bv') return json({ id: target.id })
      return json({}, 404)
    }
    if (route === '/api/title' && media(get('id'))?.provider === 'yt') {
      const params = new URLSearchParams({
        format: 'json',
        url: 'https://www.youtube.com/watch?v=' + get('id').slice(3),
      })
      const result = await fetch('https://www.youtube.com/oembed?' + params, options)
      if (!result.ok) return json({}, 404)
      return json({ title: media(get('id'), (await result.json()).title).title })
    }
    if (route === '/api/jamendo' && env.JAMENDO_CLIENT_ID) {
      const single = media(get('id'))?.provider === 'jm'
      const search = get('q').trim()
      if (!single && (!search || search.length > 80)) return json({}, 400)
      const params = new URLSearchParams({
        client_id: env.JAMENDO_CLIENT_ID,
        format: 'json',
        audioformat: 'mp32',
        ...(single ? { id: get('id').slice(3) } : { search, limit: '10' }),
      })
      const result = await fetch('https://api.jamendo.com/v3.0/tracks/?' + params, options)
      if (!result.ok) return json({}, 502)
      const data = await result.json()
      if (data.headers?.status !== 'success') return json({}, 502)
      const tracks = []
      for (const row of data.results) {
        const track = media('jm:' + row.id, row.name + ' · ' + row.artist_name)
        if (!track) continue
        if (single) {
          if (track.id !== get('id')) continue
          if (get('metadata') === '1') {
            tracks.push(track)
            continue
          }
          const stream = new URL(row.audio)
          if (
            stream.protocol !== 'https:' ||
            !stream.hostname.endsWith('.jamendo.com') ||
            stream.username ||
            stream.password ||
            stream.port ||
            stream.href.includes(env.JAMENDO_CLIENT_ID)
          )
            continue
          track.stream = stream.href
        }
        tracks.push(track)
      }
      return json({ tracks })
    }
    return json({}, 404)
  } catch {
    return json({}, 502)
  }
}
