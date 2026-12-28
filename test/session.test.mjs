import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hostSession, remembered, lifetime } from '../frontend/session.js'

test('72h local host lease, code rotation and expiry', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 123456 })
  const map = new Map()
  Object.defineProperty(navigator, 'locks', { configurable: true, value: {} })
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      setItem: (k, v) => map.set(k, v),
      getItem: (k) => map.get(k) ?? null,
      removeItem: (k) => map.delete(k),
    },
  })
  t.after(() => {
    delete navigator.locks
    delete globalThis.localStorage
  })
  assert.equal(remembered(), null)
  const session = hostSession(null, false)
  const first = remembered()
  session.rotate(false)
  assert.ok(first.token !== remembered().token)
  assert.equal(first.number, remembered().number)
  assert.equal(lifetime, 72 * 3600000)
  t.mock.timers.tick(lifetime - 1)
  assert.equal(remembered().number, first.number)
  session.save()
  assert.equal(remembered().expires, first.expires)
  const restored = hostSession(remembered(), false)
  assert.equal(remembered().expires, first.expires)
  assert.equal(restored.touch(), true)
  t.mock.timers.tick(lifetime - 1)
  assert.equal(remembered().number, first.number)
  restored.save()
  t.mock.timers.tick(1)
  assert.equal(restored.touch(), false)
  restored.save()
  assert.equal(remembered(), null)
  assert.equal(map.size, 0)
  session.remember(false)
  session.save()
  assert.equal(remembered(), null)
})
