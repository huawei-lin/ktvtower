import { media } from '../../shared/media.js'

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
