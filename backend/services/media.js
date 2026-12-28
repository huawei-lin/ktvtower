import { qqVideos, karaoke } from './discovery.js'
import { media, parseShare, validQuery } from '../../shared/media.js'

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
      body = await request.json()
    } catch {
      return json({}, 400)
    }
    const query = body?.q
    if (!validQuery(query)) return json({}, 400)
    const options = { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(4800) }
    const enabled = Array.isArray(body.enabled) ? body.enabled : ['qq', 'yt', 'jm']
    const queries = []
    if (enabled.includes('qq')) queries.push(qqVideos(query, options))
    if (enabled.includes('yt') && /^[\p{Script=Latin}\d\s.,'’&!()-]+$/u.test(query))
      queries.push(karaoke(query, options))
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
      const local = new URL('/api/' + name, url)
      local.searchParams.set('q', query)
      queries.push(
        mediaRequest(new Request(local), env).then(async (r) => {
          if (!r.ok) throw Error('Search unavailable')
          return (await r.json()).tracks
        })
      )
    }
    const results = await Promise.allSettled(queries)
    return json(
      {
        tracks: results.flatMap((x) => x.value || []),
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
      return json({ jamendo: !!env.JAMENDO_CLIENT_ID, youtube: !!env.YOUTUBE_API_KEY })
    if (route === '/api/youtube' && env.YOUTUBE_API_KEY) {
      const q = get('q').trim()
      if (!q || q.length > 80 || q.includes('://')) return json({}, 400)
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
      if (!result.ok) return json({}, 502)
      const tracks = []
      for (const item of (await result.json()).items) {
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
