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
import { jamendoTracks } from './jamendo.js'
import { recordProvider } from '../usage.js'
export { resetYouTubeCache } from './youtube.js'

function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}

async function search(request, env) {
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
  const enabled = Array.isArray(body.enabled) ? body.enabled : ['yt', 'jm']
  const queries = []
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
  if (enabled.includes('yt'))
    queries.push(tracked('kn_ok', 'kn_err', () => karaoke(title, options)))
  if (enabled.includes('am') && hasApple(env) && !body.mv) {
    const storefront = validStorefront(body.storefront) ? body.storefront : undefined
    const lang = validAppleLang(body.lang) ? body.lang : undefined
    for (const term of terms)
      queries.push(appleTracks(term, storefront, lang, env, options, observe))
  }
  if (env.YOUTUBE_API_KEY && enabled.includes('yt'))
    for (const term of terms) queries.push(youtubeTracks(term, env.YOUTUBE_API_KEY, observe))
  if (env.JAMENDO_CLIENT_ID && enabled.includes('jm') && !body.mv)
    for (const term of terms)
      queries.push(
        tracked('jm_ok', 'jm_err', () => jamendoTracks(env.JAMENDO_CLIENT_ID, { search: term }))
      )

  const results = await Promise.allSettled(queries)
  const tracks = [
    ...new Map(results.flatMap((x) => x.value || []).map((track) => [track.id, track])).values(),
  ]
  const partial = results.some((x) => x.status === 'rejected')
  const failedAll = results.length && results.every((x) => x.status === 'rejected')
  observe(
    !tracks.length ? 'search_empty' : partial ? 'search_partial' : 'search_ok',
    tracks.length,
    Date.now() - started
  )
  return json({ tracks, partial }, failedAll ? 502 : 200)
}

const spotifyClientId = (env) => {
  const id = typeof env?.SPOTIFY_CLIENT_ID === 'string' ? env.SPOTIFY_CLIENT_ID.trim() : ''
  return /^[A-Za-z0-9]{20,64}$/.test(id) ? id : ''
}

// Lookup is deliberately separate from room signaling. No room parameters or cookies
// are forwarded, and the server only contacts fixed provider endpoints.
export async function mediaRequest(request, env) {
  const url = new URL(request.url)
  if (request.method === 'POST' && url.pathname === '/api/search') return search(request, env)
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
        spotify: !!spotifyClientId(env),
      })
    if (route === '/api/spotify/config') {
      const clientId = spotifyClientId(env)
      if (!clientId) return json({}, 404)
      return json({ clientId })
    }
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
    if (route === '/api/jamendo' && env.JAMENDO_CLIENT_ID) {
      const single = media(get('id'))?.provider === 'jm'
      const search = get('q').trim()
      if (!single && (!search || search.length > 80)) return json({}, 400)
      const tracks = await jamendoTracks(env.JAMENDO_CLIENT_ID, {
        id: single ? get('id') : undefined,
        search,
        metadataOnly: get('metadata') === '1',
      })
      return json({ tracks })
    }
    return json({}, 404)
  } catch {
    return json({}, 502)
  }
}
