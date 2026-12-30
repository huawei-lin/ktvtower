// Fire-and-forget anonymous playback and room health counters.
// Never sends song titles, track IDs, room codes, nicknames, or user identifiers.
export function reportEvent(type, code = 0) {
  if (typeof fetch !== 'function' || typeof location === 'undefined') return
  const payload = Number.isInteger(code) && code > 0 ? { type, code } : { type }
  fetch('/api/event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    keepalive: true,
  }).catch(() => {})
}
