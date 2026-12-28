import {
  addLimit,
  editLimit,
  actionWindowMs,
  commandBurst,
  burstWindowMs,
  commandChars,
} from '../../shared/limits.js'

// Each connected phone has independent limits. Keep only timestamps and
// discard them with the connection, including on removal or replacement.
export function windowLimit(count, milliseconds) {
  const times = []
  return (now = performance.now()) => {
    while (times.length && times[0] <= now - milliseconds) times.shift()
    if (times.length >= count) return false
    times.push(now)
    return true
  }
}

const edits = new Set(['remove', 'up', 'top', 'next', 'restart', 'pause', 'resume'])

// The host creates a separate gate per connection. Drop bursts silently so
// a flood of commands cannot generate a second flood of notices.
export function commandGate(notify) {
  const canAdd = windowLimit(addLimit, actionWindowMs)
  const canEdit = windowLimit(editLimit, actionWindowMs)
  let windowStart = 0,
    burst = 0
  return (cmd, now = performance.now()) => {
    if (now - windowStart > burstWindowMs) {
      windowStart = now
      burst = 0
    }
    if (++burst > commandBurst || JSON.stringify(cmd).length > commandChars) return false
    if (cmd.op === 'add' && !canAdd(now)) {
      notify('点歌过于频繁，请稍后再试。')
      return false
    }
    if (edits.has(cmd.op) && !canEdit(now)) {
      notify('操作过于频繁，请稍后再试。')
      return false
    }
    return true
  }
}
