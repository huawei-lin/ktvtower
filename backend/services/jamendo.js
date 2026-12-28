import { media } from '../../shared/media.js'

export async function jamendoTracks(clientId, { search, id, metadataOnly }) {
  const options = { redirect: 'manual', signal: AbortSignal.timeout(5500) }
  const params = new URLSearchParams({
    client_id: clientId,
    format: 'json',
    audioformat: 'mp32',
    ...(id ? { id: id.slice(3) } : { search, limit: '10' }),
  })
  const result = await fetch('https://api.jamendo.com/v3.0/tracks/?' + params, options)
  if (!result.ok) throw Error('Jamendo unavailable')
  const data = await result.json()
  if (data.headers?.status !== 'success') throw Error('Jamendo unavailable')
  const tracks = []
  for (const row of data.results) {
    const track = media('jm:' + row.id, row.name + ' · ' + row.artist_name)
    if (!track) continue
    if (id) {
      if (track.id !== id) continue
      if (metadataOnly) {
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
        stream.href.includes(clientId)
      )
        continue
      track.stream = stream.href
    }
    tracks.push(track)
  }
  return tracks
}
