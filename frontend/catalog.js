import { parseLrc } from './lyrics.js'

// Only the host resolves playback resources. Guests see public metadata.
export async function catalog() {
  const response = await fetch('./music/catalog.json', {
    cache: 'no-cache',
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) throw Error('在线曲库暂时不可用')
  const songs = await response.json()
  const tracks = new Map()
  for (const { id, title, artist, duration, lrc } of songs) {
    if (!/^[a-z0-9-]+$/.test(id) || !title || typeof lrc !== 'string') continue
    const src = new URL('./music/' + id + '.mp3', location.href)
    tracks.set(id, { id, title, artist, duration, rows: parseLrc(lrc), src: src.href })
  }
  if (!tracks.size) throw Error('暂无可用歌曲')
  return tracks
}
