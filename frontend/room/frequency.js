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
