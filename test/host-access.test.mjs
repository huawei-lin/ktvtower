import assert from 'node:assert/strict'
import test from 'node:test'
import { random } from '../shared/sealed.js'
import { hostFreeLimit, hostAttemptLimit, hostWindowMs, hostPassSeconds } from '../shared/limits.js'
import { hostAccess, allowHost, reserveHost } from '../backend/host-access.js'
import { deployment, hostCheckShell } from '../scripts/deployment.mjs'
import { fixture } from './deployment-fixture.mjs'
import { readFileSync } from 'node:fs'

const origin = 'https://room.example.org'
const room = random(16)
function request(body = { room }, { cookie = '', ip = '192.0.2.1', headers = {} } = {}) {
  const data = JSON.stringify(body)
  return new Request(origin + '/api/host-access', {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      'Content-Length': String(data.length),
      'CF-Connecting-IP': ip,
      Cookie: cookie,
      ...headers,
    },
    body: data,
  })
}
function environment() {
  const buckets = new Map()
  return {
    KTV_TURNSTILE: '1',
    TURNSTILE_SITE_KEY: 'test-site',
    TURNSTILE_SECRET_KEY: random(24),
    HOST_ACCESS_SECRET: random(32),
    PAIRING: {
      idFromName: (id) => id,
      get(id) {
        if (!buckets.has(id)) {
          const records = new Map()
          const storage = {
            transaction: (fn) =>
              fn({
                get: (k) => records.get(k),
                put: (k, v) => records.set(k, v),
                setAlarm: (t) => records.set('alarm', t),
              }),
          }
          buckets.set(id, { reserveHost: (t) => reserveHost(storage, t) })
        }
        return buckets.get(id)
      },
    },
  }
}

test('open-source build does not enable a widget or require credentials', async () => {
  const template = readFileSync('frontend/index.html', 'utf8')
  assert.equal(hostCheckShell(template, false), template)
  assert.doesNotMatch(template, /challenges.cloudflare.com|data-host-check/)
  const enabled = hostCheckShell(template, true)
  assert.match(enabled, /data-host-check/)
  assert.equal(enabled.match(/https:\/\/challenges.cloudflare.com/g).length, 2)
  for (const target of ['test', 'production']) {
    const config = { KTV_DEPLOY_CONFIG: JSON.stringify(fixture(target)) }
    assert.equal(deployment(config).config.vars.KTV_TURNSTILE, undefined)
    assert.equal(deployment({ ...config, KTV_TURNSTILE: '1' }).config.vars.KTV_TURNSTILE, '1')
    assert.throws(() => deployment({ ...config, KTV_TURNSTILE: 'yes' }))
  }
  assert.equal(await allowHost(request(), {}, room), true)
  assert.equal((await hostAccess(request(), {})).status, 404)
  for (const key of ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY', 'HOST_ACCESS_SECRET']) {
    const env = environment()
    delete env[key]
    assert.equal(await allowHost(request(), env, room), false)
    assert.equal((await hostAccess(request(), env)).status, 503)
  }
})
test('validate the public route only, refuse cross-origin requests, and never accept a client exemption', async () => {
  const env = environment()
  assert.equal(
    (await hostAccess(request({ room }, { headers: { Origin: 'https://other.example.org' } }), env))
      .status,
    403
  )
  for (const body of [
    { room: random(48) },
    { room: '123456' },
    { room, verified: true },
    { room, token: 't'.repeat(2049) },
  ])
    assert.equal((await hostAccess(request(body), env)).status, 400)
  assert.equal((await hostAccess(request({ room, renew: true }), env)).status, 403)
  assert.equal(await allowHost(request(), env, room), false)
})
test('rolling window, signed room grant, verified challenges and temporary hard limit', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const env = environment()
  const first = await hostAccess(request(), env)
  assert.equal(first.status, 200)
  const set = first.headers.get('Set-Cookie')
  assert.ok(set.includes('HttpOnly') && set.includes('Secure') && set.includes('SameSite=Strict'))
  assert.equal(first.headers.get('Cache-Control'), 'no-store')
  const cookie = set.split(';')[0]
  const resume = request({ room, renew: true }, { cookie })
  assert.equal(await allowHost(resume, env, room), true)
  assert.equal(await allowHost(resume, env, random(16)), false)
  assert.equal(await allowHost(request({ room }, { cookie: cookie + 'f' }), env, room), false)
  assert.equal(await allowHost(resume, environment(), room), false)
  for (let i = 1; i < hostFreeLimit; i++)
    assert.equal((await hostAccess(request({ room: random(16) }), env)).status, 200)
  const challenge = await hostAccess(request(), env)
  assert.equal(challenge.status, 403)
  const { sitekey, binding } = await challenge.json()
  assert.equal(sitekey, env.TURNSTILE_SITE_KEY)
  assert.equal((await hostAccess(request({ room }, { ip: '192.0.2.2' }), env)).status, 200)
  let expected = {
    success: true,
    hostname: 'room.example.org',
    action: 'create_room',
    cdata: binding,
  }
  let answer = expected
  const send = t.mock.method(globalThis, 'fetch', async () => Response.json(answer))
  const verify = () => hostAccess(request({ room, token: 'mock' }), env)
  assert.equal((await verify()).status, 200)
  const [url, options] = send.mock.calls[0].arguments
  assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
  assert.equal(options.redirect, 'manual')
  assert.ok(options.body.get('secret') === env.TURNSTILE_SECRET_KEY)
  assert.deepEqual([...options.body.keys()], ['secret', 'response'])
  for (const patch of [
    { success: false },
    { hostname: 'bad.example.org' },
    { action: 'wrong' },
    { cdata: 'wrong' },
  ]) {
    answer = { ...expected, ...patch }
    assert.equal((await verify()).status, 403)
  }
  assert.equal(send.mock.callCount(), hostAttemptLimit - hostFreeLimit)
  const limited = await verify()
  assert.equal(limited.status, 429)
  assert.equal(Number(limited.headers.get('Retry-After')), hostWindowMs / 1000)
  assert.equal((await hostAccess(resume, env)).status, 200)
  t.mock.timers.tick(hostWindowMs - 1)
  assert.equal((await verify()).status, 429)
  t.mock.timers.tick(1)
  assert.equal((await hostAccess(request(), env)).status, 200)
  t.mock.timers.tick(hostPassSeconds * 1000)
  assert.equal(await allowHost(resume, env, room), false)
})
test('Siteverify outage never issues a grant', async (t) => {
  const env = environment()
  t.mock.method(globalThis, 'fetch', async () => {
    throw Error('offline')
  })
  const failed = await hostAccess(request({ room, token: 'mock' }), env)
  assert.equal(failed.status, 503)
  assert.equal(failed.headers.has('Set-Cookie'), false)
})

test('the workerd regression uses the deployment compatibility date', () => {
  const { compatibility_date } = JSON.parse(readFileSync('wrangler.example.jsonc', 'utf8'))
  const config = readFileSync('test/host-access.capnp', 'utf8')
  assert.ok(config.includes('compatibilityDate = "' + compatibility_date + '"'))
})
