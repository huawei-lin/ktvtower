import { hostFreeLimit, hostAttemptLimit, hostWindowMs, hostPassSeconds } from '../shared/limits.js'

// Only timestamps live in this per-network object. Reserve atomically before
// attempting Siteverify so concurrent requests cannot overspend the free quota.
export async function reserveHost(storage, hasToken) {
  return storage.transaction(async (tx) => {
    const now = Date.now()
    const times = ((await tx.get('starts')) || []).filter((time) => time > now - hostWindowMs)
    if (times.length >= hostAttemptLimit)
      return { retry: Math.ceil((times[0] + hostWindowMs - now) / 1000) }
    if (times.length >= hostFreeLimit && !hasToken) return { challenge: true }
    times.push(now)
    await tx.put('starts', times)
    await tx.setAlarm(now + hostWindowMs)
    return { reserved: true }
  })
}

const cookie = '__Host-ktv-room'
const encode = (value) => new TextEncoder().encode(value)
const hex = (buffer) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('')
const keyFor = (env) =>
  crypto.subtle.importKey(
    'raw',
    encode(env.HOST_ACCESS_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  )
const sign = async (key, message) => hex(await crypto.subtle.sign('HMAC', key, encode(message)))
const configured = (env) =>
  env.HOST_ACCESS_SECRET?.length >= 32 && env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SITE_KEY

// The browser sends this HttpOnly grant on the WebSocket upgrade. It is
// scoped to the public route, never to the invitation's encryption key.
async function hasPass(request, key, room) {
  const value = request.headers
    .get('Cookie')
    ?.split(/;\s*/)
    .find((s) => s.startsWith(cookie + '='))
    ?.slice(cookie.length + 1)
  const match = /^(\d{13})\.([0-9a-f]{64})$/.exec(value || '')
  if (!match || Number(match[1]) <= Date.now()) return false
  const bytes = Uint8Array.from(match[2].match(/../g), (pair) => parseInt(pair, 16))
  return crypto.subtle.verify(
    'HMAC',
    key,
    bytes,
    encode('host:' + new URL(request.url).origin + ':' + room + ':' + match[1])
  )
}

export async function allowHost(request, env, room) {
  if (env.KTV_TURNSTILE !== '1') return true
  if (!configured(env)) return false
  return hasPass(request, await keyFor(env), room)
}

async function verify(env, token, hostname, binding) {
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    // This Workers compatibility date supports manual redirects. Reject all 3xx below.
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token }),
  })
  if (!response.ok) throw Error('Siteverify unavailable')
  const result = await response.json()
  return (
    result.success === true &&
    result.hostname === hostname &&
    result.action === 'create_room' &&
    result.cdata === binding
  )
}

function reply(status, data = {}, headers = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } })
}

export async function hostAccess(request, env) {
  if (env.KTV_TURNSTILE !== '1') return reply(404)
  const url = new URL(request.url)
  if (request.method !== 'POST') return reply(405)
  if (url.search || request.headers.get('Origin') !== url.origin) return reply(403)
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || ''))
    return reply(415)
  const length = Number(request.headers.get('Content-Length'))
  if (!length || length > 4096) return reply(413)
  const body = await request.json().catch(() => null)
  if (
    typeof body?.room !== 'string' ||
    !/^[a-f0-9]{32}$/.test(body.room) ||
    Object.keys(body).some((k) => !['room', 'token', 'renew'].includes(k))
  )
    return reply(400)
  const { room, token = '' } = body
  if (typeof token !== 'string' || token.length > 2048) return reply(400)
  if (!configured(env)) return reply(503)
  try {
    const key = await keyFor(env)
    if (!(await hasPass(request, key, room))) {
      if (body.renew) return reply(403)
      const ip = request.headers.get('CF-Connecting-IP') || 'local'
      const scope = await sign(key, 'network:' + ip)
      const limiter = env.PAIRING.get(env.PAIRING.idFromName('host-limit:' + scope))
      const decision = await limiter.reserveHost(!!token)
      if (decision.retry) return reply(429, {}, { 'Retry-After': String(decision.retry) })
      const binding = await sign(key, 'challenge:' + url.origin + ':' + room)
      if (decision.challenge) return reply(403, { sitekey: env.TURNSTILE_SITE_KEY, binding })
      if (!decision.reserved || (token && !(await verify(env, token, url.hostname, binding))))
        return reply(403)
    }
    const expires = Date.now() + hostPassSeconds * 1000
    const mac = await sign(key, 'host:' + url.origin + ':' + room + ':' + expires)
    return reply(
      200,
      { allowed: true },
      {
        'Set-Cookie':
          cookie +
          '=' +
          expires +
          '.' +
          mac +
          '; Path=/; Max-Age=' +
          hostPassSeconds +
          '; Secure; HttpOnly; SameSite=Strict',
      }
    )
  } catch {
    return reply(503)
  }
}
