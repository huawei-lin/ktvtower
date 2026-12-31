// An MV must expose an end event to join a room queue. Keep parsing legacy
// identifiers for migration, but never return them to the picker or player.
export const videoProviders = ['yt']
export const providers = [...videoProviders, 'jm', 'am', 'sp']

// Only compact, canonical identifiers cross the room protocol. Never load a guest URL.
export function media(id, label) {
  if (typeof id !== 'string' || id.length > 40) return
  const [provider, code, part] = id.split(':')
  let artist
  if (/^yt:[a-zA-Z0-9_-]{11}$/.test(id)) artist = 'YouTube'
  else if (/^bv:BV[A-Za-z0-9]{10}:[1-9]\d{0,2}$/.test(id)) artist = '哔哩哔哩'
  else if (/^jm:[1-9]\d{0,9}$/.test(id)) artist = 'Jamendo'
  else if (/^am:[1-9]\d{0,15}$/.test(id)) artist = 'Apple Music'
  else if (/^sp:[A-Za-z0-9]{22}$/.test(id)) artist = 'Spotify'
  else return
  const name =
    typeof label === 'string'
      ? label
          // oxlint-disable-next-line no-control-regex -- Strip control and bidi characters from external titles.
          .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
          .trim()
          .slice(0, 64)
      : ''
  const title = name || artist + ' · ' + code + (part && part !== '1' ? ' P' + part : '')
  return { id, provider, artist, title, lyrics: false }
}

export function parseShare(value) {
  const text = value.trim()
  const raw = text.match(/https?:\/\/[^\s<>"'，。！？）】]+/i)?.[0] || text
  const name = text.match(/【([^】]+)】/)?.[1]
  if (/^BV[a-zA-Z0-9]{10}$/.test(raw)) return media('bv:' + raw + ':1')
  let url
  try {
    url = new URL(raw)
  } catch {
    return
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port)
    return
  const host = url.hostname,
    path = url.pathname,
    params = url.searchParams
  if (host === 'b23.tv' && /^\/[a-zA-Z0-9_-]{3,32}\/?$/.test(path))
    return { short: path.split('/')[1], title: name }
  if (['www.bilibili.com', 'bilibili.com', 'm.bilibili.com'].includes(host)) {
    const bv = path.match(/^\/video\/(BV[a-zA-Z0-9]{10})\/?$/)?.[1]
    if (bv) return media('bv:' + bv + ':' + (params.get('p') || '1'), name)
  }
  let code
  if (host === 'youtu.be') code = path.match(/^\/([^/]+)\/?$/)?.[1]
  if (
    [
      'www.youtube.com',
      'youtube.com',
      'm.youtube.com',
      'music.youtube.com',
      'www.youtube-nocookie.com',
    ].includes(host)
  ) {
    code =
      path === '/watch' ? params.get('v') : path.match(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/)?.[1]
  }
  if (code) return media('yt:' + code, name)
  if (host === 'www.jamendo.com' || host === 'jamendo.com') {
    const track = path.match(/^\/(?:[a-z]{2}\/)?track\/(\d+)(?:\/|$)/)?.[1]
    if (track) return media('jm:' + track, name)
  }
  if (host === 'open.spotify.com') {
    const track = path.match(/^\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})(?:\/|$)/)?.[1]
    if (track) return media('sp:' + track, name)
  }
}

export function frameURL(id, origin, start = 0, autoplay = true) {
  const track = media(id)
  if (!videoProviders.includes(track?.provider)) throw Error('不支持的视频')
  const [, code] = id.split(':')
  const url = new URL('https://www.youtube-nocookie.com/embed/' + code)
  url.search = new URLSearchParams({
    enablejsapi: 1,
    playsinline: 1,
    controls: 0,
    disablekb: 1,
    iv_load_policy: 3,
    origin,
    rel: 0,
    start: Math.floor(start),
    autoplay: autoplay ? 1 : 0,
  })
  return url
}

export function artwork(id) {
  const track = media(id)
  if (!track) return
  const code = id.split(':')[1]
  if (track.provider === 'yt') return 'https://i.ytimg.com/vi/' + code + '/mqdefault.jpg'
}

export function validArtwork(value) {
  if (typeof value !== 'string' || value.length > 240) return false
  try {
    const url = new URL(value)
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash
    )
      return false
    if (
      /^is\d-ssl\.mzstatic\.com$/.test(url.hostname) &&
      /^\/image\/thumb\/[\w./%-]+\.(?:jpg|jpeg|png|webp)$/i.test(url.pathname)
    )
      return true
    if (url.hostname === 'i.scdn.co' && /^\/image\/[A-Za-z0-9_-]{16,64}$/.test(url.pathname))
      return true
    return false
  } catch {
    return false
  }
}

export function validQuery(q) {
  return (
    typeof q === 'string' &&
    q.trim().length > 0 &&
    q.length <= 80 &&
    // oxlint-disable-next-line no-control-regex -- Reject C0 controls before forwarding a query.
    !/[:/?#@\\\u0000-\u001f]/.test(q)
  )
}
