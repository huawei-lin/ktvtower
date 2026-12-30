import { phoneLimit } from '../shared/limits.js'

// Fixed labels only. Never accept a URL, headers, an exception or a message body.
const events = new Set(['screen', 'phone', 'pair', 'socket_error', 'search', 'api', 'feedback'])
const details = new Set([
  '',
  'search',
  'sources',
  'feedback',
  'apple_token',
  'apple_search',
  'youtube',
  'jamendo',
  'vocadb',
  'karaokenerds',
  'wikipedia',
  'other',
  'host',
  'guest',
  'relay',
  'rate_limit',
])
const routeLabels = new Map([
  ['/api/search', 'search'],
  ['/api/sources', 'sources'],
  ['/api/feedback', 'feedback'],
  ['/api/apple/token', 'apple_token'],
  ['/api/apple/search', 'apple_search'],
  ['/api/youtube', 'youtube'],
  ['/api/jamendo', 'jamendo'],
  ['/api/vocadb', 'vocadb'],
  ['/api/karaokenerds', 'karaokenerds'],
  ['/api/wikipedia', 'wikipedia'],
])

const countryCode = (value) =>
  typeof value === 'string' && /^[A-Z]{2}$/.test(value) ? value : 'XX'
const detailLabel = (value) => (typeof value === 'string' && details.has(value) ? value : '')
const latencyMs = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : 0)

function writePoint(env, point) {
  try {
    env?.METRICS?.writeDataPoint?.(point)
  } catch {
    // Telemetry must never interrupt room traffic.
  }
}

export function count(event, status, env, country, detail = '', durationMs = 0) {
  if (!events.has(event) || !Number.isInteger(status)) return
  console.log({ ktv: event, status })
  writePoint(env, {
    blobs: [event, countryCode(country), detailLabel(detail)],
    doubles: [status, 1, latencyMs(durationMs)],
    indexes: [event],
  })
}

export function countApi(path, response, env, country, durationMs = 0) {
  const detail = routeLabels.get(path) || 'other'
  const event = detail === 'search' ? 'search' : detail === 'feedback' ? 'feedback' : 'api'
  if (event === 'search' || response.status >= 400)
    count(event, response.status, env, country, detail, durationMs)
  else if (Number.isInteger(response.status))
    writePoint(env, {
      blobs: [event, countryCode(country), detail],
      doubles: [response.status, 1, latencyMs(durationMs)],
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
    blobs: ['room', countryCode(country), 'state'],
    doubles: [screens, phones, phones >= phoneLimit ? 1 : 0],
    indexes: [roomId.slice(0, 16).toLowerCase()],
  })
}
