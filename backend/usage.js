// Fixed labels only. Never accept a URL, headers, an exception or a message body.
const events = new Set(['screen', 'phone', 'pair', 'socket_error', 'search', 'api', 'feedback'])

const countryCode = (value) =>
  typeof value === 'string' && /^[A-Z]{2}$/.test(value) ? value : 'XX'

function writePoint(env, point) {
  try {
    env?.METRICS?.writeDataPoint?.(point)
  } catch {
    // Telemetry must never interrupt room traffic.
  }
}

export function count(event, status, env, country) {
  if (!events.has(event) || !Number.isInteger(status)) return
  console.log({ ktv: event, status })
  writePoint(env, {
    blobs: [event, countryCode(country)],
    doubles: [status, 1],
    indexes: [event],
  })
}

export function countApi(path, response, env, country) {
  const event = path === '/api/search' ? 'search' : path === '/api/feedback' ? 'feedback' : 'api'
  if (event === 'search' || response.status >= 400) count(event, response.status, env, country)
  else if (Number.isInteger(response.status))
    writePoint(env, {
      blobs: [event, countryCode(country)],
      doubles: [response.status, 1],
      indexes: [event],
    })
  return response
}

export function recordRoom(env, roomId, { screens, phones }, country) {
  if (typeof roomId !== 'string' || !/^[a-f0-9]{16,64}$/i.test(roomId)) return
  if (
    !Number.isInteger(screens) ||
    screens < 0 ||
    screens > 1 ||
    !Number.isInteger(phones) ||
    phones < 0
  )
    return
  writePoint(env, {
    blobs: ['room', countryCode(country)],
    doubles: [screens, phones],
    indexes: [roomId.slice(0, 16).toLowerCase()],
  })
}
