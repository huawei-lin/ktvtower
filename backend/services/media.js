import { searchBodyBytes } from '../../shared/limits.js'
import { editionQuery } from '../../shared/edition.js'
import { karaoke } from './discovery.js'
import {
  appleDeveloperToken,
  appleTracks,
  hasApple,
  validAppleLang,
  validStorefront,
} from './apple.js'
import { media, parseShare, validQuery } from '../../shared/media.js'
import { youtubeTracks } from './youtube.js'
import { ingestCatalogCandidates, searchCatalog } from './catalog.js'
import { recordProvider } from '../usage.js'
export { resetYouTubeCache } from './youtube.js'
export { resetCatalogCache } from './catalog.js'

function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}

function mergeTracks(list) {
  const merged = new Map()
  for (const track of list) {
    const prev = merged.get(track.id)
    if (!prev) {
      merged.set(track.id, track)
    } else if (prev.catalogEdition && !track.catalogEdition) {
      merged.set(track.id, {
        ...prev,
        ...(track.definition && !prev.definition ? { definition: track.definition } : {}),
        ...(typeof prev.mv === 'boolean' ? { mv: prev.mv } : {}),
      })
    } else {
      merged.set(track.id, track)
    }
  }
  return [...merged.values()]
}

async function search(request, env, ctx) {
  if (
    request.headers.get('Content-Type') !== 'application/json' ||
    Number(request.headers.get('Content-Length')) > searchBodyBytes
  )
    return json({}, 400)
  let body
  try {
    // A streamed request may have no Content-Length. Bound it before parsing.
    const bytes = new Uint8Array(searchBodyBytes)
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
  const enabled = Array.isArray(body.enabled) ? body.enabled : ['yt']
  const { title, preference } = editionQuery(query)
  // Only the submitted song gets an additional lookup. A tag change is local.
  const backing =
    preference === 'karaoke'
      ? query
      : title + (/\p{Script=Han}/u.test(title) ? ' 伴奏' : ' karaoke')
  const started = Date.now()
  const country = request.cf?.country
  const observe = (outcome, items, ms) => recordProvider(env, outcome, items, ms, country)
  const tracked = async (okLabel, errLabel, task) => {
    const t0 = Date.now()
    try {
      const list = await task()
      observe(okLabel, list.length, Date.now() - t0)
      return list
    } catch (err) {
      observe(errLabel, 0, Date.now() - t0)
      throw err
    }
  }
  const terms = [...new Set([title, backing].filter(validQuery))]
  const appleQueries = []
  if (enabled.includes('am') && hasApple(env) && !body.mv) {
    const storefront = validStorefront(body.storefront) ? body.storefront : undefined
    const lang = validAppleLang(body.lang) ? body.lang : undefined
    for (const term of terms)
      appleQueries.push(appleTracks(term, storefront, lang, env, options, observe))
  }

  let catalogHit = false
  let results = []

  // Tier 1: Query curated D1 catalog first when bound. Only fall back to external
  // YouTube providers when curated D1 finds no matching track for the request.
  if (env?.CATALOG_DB && enabled.includes('yt')) {
    const d1Promise = searchCatalog(query, env, observe)
    const [d1Result, ...appleResults] = await Promise.allSettled([d1Promise, ...appleQueries])
    const d1Tracks = d1Result.status === 'fulfilled' ? d1Result.value : []
    catalogHit =
      preference === 'karaoke'
        ? d1Tracks.some((t) => t.catalogEdition === 'karaoke')
        : d1Tracks.length > 0
    results = [d1Result, ...appleResults]

    if (!catalogHit) {
      const rawVideos = []
      const fallback = [tracked('kn_ok', 'kn_err', () => karaoke(title, options))]
      if (env.YOUTUBE_API_KEY)
        for (const term of terms)
          fallback.push(youtubeTracks(term, env.YOUTUBE_API_KEY, observe, rawVideos))
      const fallbackResults = await Promise.allSettled(fallback)
      results.push(...fallbackResults)
      if (rawVideos.length) {
        const ingest = ingestCatalogCandidates(query, rawVideos, env, observe)
        if (ctx?.waitUntil) ctx.waitUntil(ingest)
        else await ingest
      }
    }
  } else {
    const queries = [...appleQueries]
    if (enabled.includes('yt'))
      queries.push(tracked('kn_ok', 'kn_err', () => karaoke(title, options)))
    if (env.YOUTUBE_API_KEY && enabled.includes('yt'))
      for (const term of terms) queries.push(youtubeTracks(term, env.YOUTUBE_API_KEY, observe))
    results = await Promise.allSettled(queries)
  }

  const tracks = mergeTracks(results.flatMap((x) => x.value || []))
  const partial = results.some((x) => x.status === 'rejected')
  const failedAll = results.length && results.every((x) => x.status === 'rejected')
  observe(
    !tracks.length ? 'search_empty' : partial ? 'search_partial' : 'search_ok',
    tracks.length,
    Date.now() - started
  )
  return json({ tracks, partial, catalogHit }, failedAll ? 502 : 200)
}

// Lookup is deliberately separate from room signaling. No room parameters or cookies
// are forwarded, and the server only contacts fixed provider endpoints.
export async function mediaRequest(request, env, ctx) {
  const url = new URL(request.url)
  if (request.method === 'POST' && url.pathname === '/api/search') return search(request, env, ctx)
  if (request.method !== 'GET') return json({}, 405)
  const route = url.pathname
  const get = (key) => url.searchParams.get(key) || ''
  const options = { redirect: 'manual', signal: AbortSignal.timeout(5500) }
  try {
    if (route === '/api/sources')
      return json({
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
      return json({ tracks: await youtubeTracks(q, env.YOUTUBE_API_KEY) })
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
    return json({}, 404)
  } catch {
    return json({}, 502)
  }
}
