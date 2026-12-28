import { media } from '../../shared/media.js'

// Read public metadata only. Only canonical video IDs reach a player.
export async function qqVideos(query, options) {
  const params = new URLSearchParams({ format: 'json', key: query })
  const response = await fetch(
    'https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?' + params,
    options
  )
  if (!response.ok) throw Error('QQ search unavailable')
  const data = await response.json()
  if (data.code !== 0 || !data.data) throw Error('QQ search unavailable')
  return (data.data.mv?.itemlist || [])
    .slice(0, 10)
    .map((row) => {
      const track = media('qq:' + row.vid, row.name)
      if (!track || !row.name) return
      return { ...track, artist: String(row.singer || 'QQ 音乐').slice(0, 48) }
    })
    .filter(Boolean)
}

export function karaokeRows(text) {
  const tracks = []
  // Web-only rows link a song title and artist to one or more YouTube editions.
  for (const group of text.split('<tr class="group">').slice(1)) {
    const pair = group.match(/href="\/Song\/([^/"?]+)\/([^/"?]+)\//)
    const video = group.match(/href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})(?:&|")/)
    if (!pair || !video) continue
    try {
      const track = media('yt:' + video[1], decodeURIComponent(pair[1]))
      tracks.push({
        ...track,
        artist: decodeURIComponent(pair[2]).slice(0, 48),
        source: 'Karaoke Nerds',
      })
    } catch {
      continue
    }
    if (tracks.length >= 10) break
  }
  return tracks
}

export async function karaoke(query, options) {
  const params = new URLSearchParams({ query, webFilter: 'OnlyWeb' })
  const response = await fetch('https://karaokenerds.com/Search?' + params, options)
  if (!response.ok) throw Error('Karaoke directory unavailable')
  const content = await response.text()
  if (!content.includes('name="webFilter"')) throw Error('Unknown results')
  return karaokeRows(content)
}
