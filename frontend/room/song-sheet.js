// The host selects the active line. Phones use timestamps only for tap-to-align.
// Use a new revision when switching editions or turning captions off and back on.
export function lyricSource() {
  let rows,
    revision = 0
  return {
    update(next) {
      if (!next.length) {
        rows = null
        return
      }
      if (rows !== next) {
        rows = next
        revision++
      }
      return revision
    },
    send(peer, id) {
      if (!rows || id !== revision) return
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
  let id, text, times, complete
  return {
    get times() {
      return complete ? times : undefined
    },
    select(next) {
      if (next === id) return
      id = next
      times = []
      text = undefined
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
      text.push(...msg.text)
      complete = msg.last === true
      return complete
    },
  }
}

// Changes apply to a single playback revision. Concurrent half-second taps are
// relative to the latest host value, never to a stale copy on the phone.
export function adjustTiming(cmd, playback, currentTime) {
  if (!playback.sheet || playback.sheet !== cmd.id || !Number.isFinite(playback.position)) return
  const value = cmd.value
  if (value === 'reset') return 0
  if (value === 0.5 || value === -0.5) return Math.round((playback.offset + value) * 100) / 100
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
  return Math.round((value.at - value.position) * 100) / 100
}
