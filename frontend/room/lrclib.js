import { sify } from 'chinese-conv'
import { editionQuery } from '../../shared/edition.js'
import { parseLrc } from './lyrics.js'

const normalize = (s) =>
  typeof s === 'string'
    ? sify(s.normalize('NFKC'))
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, '')
    : ''

export function signature(track) {
  // The queue carries a public "title · artist" label for platform tracks.
  if (!track?.provider || track.rows?.length) return
  const parts = track.title.split(' · ')
  const artist = parts.length > 1 ? parts.pop() : track.artist
  if (!artist || ['YouTube', 'Jamendo', 'Apple Music'].includes(artist)) return
  const title = editionQuery(parts.join(' · '))
    .title.replace(/[（(【[]\s*[）)】\]]/g, '')
    .trim()
  if (!normalize(title) || !normalize(artist) || /https?:|#r=/i.test(title + artist)) return
  return { title, artist }
}

export function matchedLines(records, { title, artist }, duration) {
  if (!Array.isArray(records) || !Number.isFinite(duration) || duration <= 0) return []
  const candidates = records
    .filter(
      (r) =>
        r &&
        !r.instrumental &&
        typeof r.syncedLyrics === 'string' &&
        r.syncedLyrics.length <= 64000 &&
        normalize(r.trackName) === normalize(title) &&
        normalize(r.artistName) === normalize(artist) &&
        Number.isFinite(r.duration) &&
        Math.abs(r.duration - duration) <= 2
    )
    .sort((a, b) => Math.abs(a.duration - duration) - Math.abs(b.duration - duration))
  for (const candidate of candidates) {
    const rows = parseLrc(candidate.syncedLyrics)
    if (
      rows.length <= 1500 &&
      rows.some((row) => row.text && row.at < duration) &&
      rows.at(-1)?.at <= duration + 2
    )
      return rows
  }
  return []
}

// Keep only the currently playing version in memory. Never resolve a phone URL.
export function synchronizedLyrics(changed, report) {
  let job,
    rows = []
  function clear() {
    job?.abort()
    job = undefined
    rows = []
  }
  async function lookup(info, duration, request) {
    try {
      const params = new URLSearchParams({ track_name: info.title, artist_name: info.artist })
      const response = await fetch('https://lrclib.net/api/search?' + params, {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(5500)]),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        redirect: 'error',
      })
      if (job !== request) return
      if (!response.ok) {
        report?.('lyrics_err', response.status)
        return
      }
      const result = matchedLines(await response.json(), info, duration)
      if (job !== request) return
      if (!result.length) {
        report?.('lyrics_miss')
        return
      }
      rows = result
      report?.('lyrics_ok')
      changed()
    } catch (err) {
      if (job === request && err?.name !== 'AbortError' && !request.signal.aborted)
        report?.('lyrics_err')
      // Optional captions must never interrupt playback or trigger a retry loop.
    }
  }
  return {
    clear,
    read(track, duration) {
      if (!job && Number.isFinite(duration) && duration > 0) {
        const info = signature(track)
        if (info) {
          job = new AbortController()
          lookup(info, duration, job)
        }
      }
      return rows
    },
  }
}
