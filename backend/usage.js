import { phoneLimit } from '../shared/limits.js'

// Fixed labels only. Never accept a URL, headers, an exception or a message body.
const events = new Set(['screen', 'phone', 'pair', 'socket_error', 'search', 'api', 'feedback'])
const details = new Set([
  '',
  'search',
  'sources',
  'feedback',
  'host_access',
  'apple_token',
  'apple_search',
  'spotify_config',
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
const providers = new Set([
  'yt_hit',
  'yt_miss',
  'yt_quota',
  'yt_err',
  'am_hit',
  'am_miss',
  'am_429',
  'am_err',
  'kn_ok',
  'kn_err',
  'jm_ok',
  'jm_err',
  'search_ok',
  'search_partial',
  'search_empty',
])
const roles = new Set(['host', 'guest', 'relay'])
const sessionRoles = new Set(['host', 'phone'])
const clientEvents = new Set([
  'room_create',
  'room_resume',
  'lang_zh',
  'lang_en',
  'play_yt',
  'play_am',
  'play_sp',
  'play_jm',
  'play_local',
  'end_yt',
  'end_am',
  'end_sp',
  'end_jm',
  'end_local',
  'err_yt_embed',
  'err_yt_other',
  'err_yt_autoplay',
  'err_yt_timeout',
  'err_am_play',
  'err_am_sub',
  'err_sp_play',
  'err_sp_sub',
  'err_jm_play',
  'err_audio_play',
  'lyrics_ok',
  'lyrics_miss',
  'lyrics_err',
  'am_auth_ok',
  'am_auth_fail',
  'am_no_sub',
  'sp_auth_ok',
  'sp_auth_fail',
  'sp_no_sub',
  'queue_depth',
])
const routeLabels = new Map([
  ['/api/host-access', 'host_access'],
  ['/api/search', 'search'],
  ['/api/sources', 'sources'],
  ['/api/feedback', 'feedback'],
  ['/api/apple/token', 'apple_token'],
  ['/api/apple/search', 'apple_search'],
  ['/api/spotify/config', 'spotify_config'],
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

export function recordProvider(env, outcome, items = 0, durationMs = 0, country) {
  if (!providers.has(outcome)) return
  const tracks = Number.isInteger(items) && items >= 0 ? items : 0
  writePoint(env, {
    blobs: ['provider', countryCode(country), outcome],
    doubles: [tracks, 1, latencyMs(durationMs)],
    indexes: ['provider'],
  })
}

export function recordClose(env, role, code, country, durationMs = 0) {
  if (!roles.has(role) || !Number.isInteger(code) || code < 1000 || code > 4999) return
  writePoint(env, {
    blobs: ['ws_close', countryCode(country), role],
    doubles: [code, 1, latencyMs(durationMs)],
    indexes: ['ws_close'],
  })
}

export function recordSession(env, role, stats, country) {
  if (!sessionRoles.has(role) || !stats || typeof stats !== 'object') return
  writePoint(env, {
    blobs: ['session', countryCode(country), role],
    doubles: [
      latencyMs(stats.durationMs),
      latencyMs(stats.peakPhones),
      latencyMs(stats.totalPhones),
      latencyMs(stats.messages),
    ],
    indexes: ['session'],
  })
}

export function recordClient(env, type, code = 0, country) {
  if (typeof type !== 'string' || !clientEvents.has(type)) return false
  const safeCode = Number.isInteger(code) && code >= 0 && code <= 9999 ? code : 0
  writePoint(env, {
    blobs: ['client', countryCode(country), type],
    doubles: [safeCode, 1, 0],
    indexes: ['client'],
  })
  return true
}

export async function clientEvent(request, env) {
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers })
  const typeHeader = request.headers.get('Content-Type') || ''
  if (
    !typeHeader.startsWith('application/json') ||
    Number(request.headers.get('Content-Length')) > 128
  )
    return new Response(null, { status: 400, headers })
  let body
  try {
    const bytes = new Uint8Array(128)
    let length = 0
    for await (const chunk of request.body || []) {
      if (length + chunk.byteLength > bytes.length)
        return new Response(null, { status: 413, headers })
      bytes.set(chunk, length)
      length += chunk.byteLength
    }
    body = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)))
  } catch {
    return new Response(null, { status: 400, headers })
  }
  const code = body?.code === undefined ? 0 : body.code
  if (
    !body ||
    typeof body !== 'object' ||
    !Number.isInteger(code) ||
    code < 0 ||
    code > 9999 ||
    !recordClient(env, body.type, code, request.cf?.country)
  )
    return new Response(null, { status: 400, headers })
  return new Response(null, { status: 204, headers })
}

export function recordRoom(
  env,
  roomId,
  { screens, phones, durationMs = 0, peakPhones = 0, totalPhones = 0, messages = 0 },
  country
) {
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
    doubles: [
      screens,
      phones,
      phones >= phoneLimit ? 1 : 0,
      latencyMs(durationMs),
      latencyMs(peakPhones),
      latencyMs(totalPhones),
      latencyMs(messages),
    ],
    indexes: [roomId.slice(0, 16).toLowerCase()],
  })
}
