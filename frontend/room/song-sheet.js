import { displayLyrics } from './lyric-script.js'

// The host selects the active line. Phones use timestamps only for timing calibration.
// Use a new revision when switching editions or turning captions off and back on.
export function lyricSource() {
  let source,
    display,
    revision = 0
  return {
    get display() {
      return display
    },
    update(next, track) {
      if (!next.length) {
        source = display = undefined
        return
      }
      if (source !== next) {
        source = next
        display = displayLyrics(next, track)
        revision++
      }
      return revision
    },
    send(peer, id) {
      if (!display || id !== revision) return
      const { rows, language } = display
      // 32 × 200 UTF-16 units, even fully JSON-escaped, fit a 64 KiB sealed frame.
      for (let start = 0; start < rows.length; start += 32) {
        const part = rows.slice(start, start + 32)
        const text = part.map((row) => row.text),
          at = part.map((row) => row.at)
        if (
          !peer.send({
            type: 'sheet',
            id,
            start,
            language: start === 0 ? language : undefined,
            text,
            at,
            last: start + text.length === rows.length,
          })
        )
          break
      }
    },
  }
}

// One request per revision, only on the lyrics tab. Drop old data immediately
// on disconnect, on song change, or when the host turns captions off.
export function lyricInbox() {
  let id, text, times, language, complete
  return {
    get language() {
      return complete ? language : undefined
    },
    get times() {
      return complete ? times : undefined
    },
    select(next) {
      if (next === id) return
      id = next
      times = []
      text = language = undefined
      complete = false
    },
    read(request) {
      if (id && !text && request(id)) text = []
      if (complete) return text
    },
    receive(msg) {
      if (
        !text ||
        complete ||
        msg.id !== id ||
        msg.start !== text.length ||
        !Array.isArray(msg.text) ||
        msg.text.length > 32 ||
        text.length + msg.text.length > 1500 ||
        msg.text.some((line) => typeof line !== 'string' || line.length > 200)
      )
        return
      if (
        times &&
        Array.isArray(msg.at) &&
        msg.at.length === msg.text.length &&
        msg.at.every(Number.isFinite)
      )
        times.push(...msg.at)
      else times = undefined
      if (msg.start === 0 && ['ja', 'yue'].includes(msg.language)) language = msg.language
      text.push(...msg.text)
      complete = msg.last === true
      return complete
    },
  }
}

// Match LRC's millisecond precision for both the transmitted position and
// line lookup. A paused player cannot advance past a rounding error.
export const lyricSeconds = (time) => Math.round(time * 1000) / 1000

// Compare the revision as well as the sheet. A second adjustment can restore
// the same offset while an older phone command is still in flight.
export function adjustTiming(cmd, playback, currentTime) {
  if (!playback.sheet || playback.sheet !== cmd.id || !Number.isFinite(playback.position)) return
  if (cmd.timingVersion !== playback.timingVersion) return
  const value = cmd.value
  if (value === 'reset') return 0
  if (value === 0.5 || value === -0.5) return lyricSeconds(playback.offset + value)
  if (
    !Number.isFinite(value?.at) ||
    !Number.isFinite(value.position) ||
    value.position < 0 ||
    value.at < 0 ||
    value.at > playback.duration + 2 ||
    Math.abs(value.position - currentTime) > 20 ||
    value.previous !== playback.offset
  )
    return
  const position = value.usePlayer === true ? lyricSeconds(currentTime) : value.position
  return lyricSeconds(value.at - position)
}
