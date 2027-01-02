import { test } from 'node:test'
import { phoneMemory, monitorConnection } from '../frontend/room/recovery.js'
import assert from 'node:assert/strict'
import {
  hostSession,
  remembered,
  lifetime,
  rememberPhoneInvite,
  savedPhoneInvite,
  clearPhoneInvite,
} from '../frontend/session.js'

test('1h local host lease, code rotation and expiry', (t) => {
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
  const session = hostSession(null)
  const first = remembered()
  session.rotate()
  assert.ok(first.token !== remembered().token)
  assert.equal(first.number, remembered().number)
  assert.equal(lifetime, 3600000)
  t.mock.timers.tick(lifetime - 1)
  assert.equal(remembered().number, first.number)
  session.save()
  assert.equal(remembered().expires, first.expires)
  const previous = remembered()
  const restored = hostSession({ ...previous, localOnly: true })
  assert.notEqual(remembered().token, previous.token)
  assert.equal(remembered().localOnly, undefined)
  assert.equal(remembered().number, previous.number)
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
  session.end()
  session.save()
  assert.equal(remembered(), null)
})

test('guest ticket stays within its invitation and tab, follows rotation and expires', (t) => {
  const storage = new Map()
  t.mock.timers.enable({ apis: ['Date'], now: 123456 })
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      setItem: (k, v) => storage.set(k, v),
      getItem: (k) => storage.get(k),
      removeItem: (k) => storage.delete(k),
    },
  })
  t.after(() => delete globalThis.sessionStorage)
  const first = 'a'.repeat(96),
    next = 'b'.repeat(96)
  const guest = phoneMemory(first)
  guest.remember('小林', 'receipt')
  assert.equal(phoneMemory(first).previous.name, '小林')
  assert.ok(!JSON.stringify([...storage]).includes(first))
  assert.ok(!phoneMemory(next).previous)
  guest.visit('history')
  assert.equal(phoneMemory(first).page, 'history')
  assert.equal(phoneMemory(next).page, 'library')
  guest.visit('library', 'singer')
  assert.equal(phoneMemory(first).filter, 'all')
  guest.visit('library', 'mv')
  guest.rotate(next)
  assert.equal(phoneMemory(next).filter, 'mv')
  assert.ok(!phoneMemory(first).previous)
  assert.equal(phoneMemory(next).previous.ticket, 'receipt')
  t.mock.timers.tick(lifetime + 1)
  assert.ok(!phoneMemory(next).previous)
  assert.equal(phoneMemory(next).filter, 'all')
  guest.clear()
  assert.equal(storage.size, 0)
  delete globalThis.sessionStorage
  const ephemeral = phoneMemory(first)
  ephemeral.remember('小林', 'r')
  assert.equal(ephemeral.previous.name, '小林')
  assert.ok(!phoneMemory(first).previous)
})

test('foreground probes leave a healthy link alone and replace a silent one only after timeout', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 })
  globalThis.document = new EventTarget()
  globalThis.window = new EventTarget()
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
    delete navigator.onLine
  })
  let streaming = false
  let calls = 0,
    drops = 0,
    checks = 0
  let current = {
    send(msg) {
      assert.equal(msg.op, 'ping')
      calls++
      return true
    },
    stop() {
      drops++
      current = null
    },
  }
  const alive = monitorConnection(
    () => current,
    () => {
      checks++
    },
    () => streaming
  )
  t.mock.timers.tick(24 * 60 * 60 * 1000)
  assert.equal(calls, 0)
  document.dispatchEvent(new Event('click'))
  document.dispatchEvent(new Event('keydown'))
  assert.equal(calls, 1)
  alive()
  streaming = true
  t.mock.timers.tick(15000)
  assert.equal(calls, 2)
  alive()
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(60000)
  assert.equal(drops, 0)
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(calls, 3)
  t.mock.timers.tick(9999)
  assert.equal(drops, 0)
  t.mock.timers.tick(1)
  assert.equal(drops, 1)
  window.dispatchEvent(new Event('online'))
  assert.equal(checks, 1)
})

test('only a confirmed display name persists across rooms, never tickets or privileges', (t) => {
  const local = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => local.get(k),
      setItem: (k, v) => local.set(k, v),
    },
  })
  t.after(() => delete globalThis.localStorage)
  const first = phoneMemory('a'.repeat(96))
  first.remember('  测试一 ', 'receipt')
  first.clear()
  const second = phoneMemory('b'.repeat(96))
  assert.equal(second.preferredName, '测试一')
  assert.ok(!second.previous)
  second.remember('测试二', 'new receipt')
  first.remember('测试一', 'old receipt', true)
  assert.deepEqual([...local], [['ktvtower.nickname.v1', '测试二']])
  local.clear()
  assert.equal(second.preferredName, '')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('storage disabled')
    },
  })
  assert.equal(second.preferredName, '')
  second.remember('测试三', 'ephemeral')
  assert.equal(second.previous.name, '测试三')
})

test('same-tab phone invite recovery validates token, expires after 1h, and clears cleanly', (t) => {
  const storage = new Map()
  t.mock.timers.enable({ apis: ['Date'], now: 500000 })
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      setItem: (k, v) => storage.set(k, v),
      getItem: (k) => storage.get(k) ?? null,
      removeItem: (k) => storage.delete(k),
    },
  })
  t.after(() => delete globalThis.sessionStorage)

  assert.equal(savedPhoneInvite(), null)
  rememberPhoneInvite('invalid')
  assert.equal(savedPhoneInvite(), null)

  const valid = 'a'.repeat(96) + '.x'
  rememberPhoneInvite(valid, '886620')
  assert.deepEqual(savedPhoneInvite(), { token: valid, number: '886620' })

  t.mock.timers.tick(lifetime - 1)
  assert.deepEqual(savedPhoneInvite(), { token: valid, number: '886620' })

  t.mock.timers.tick(2)
  assert.equal(savedPhoneInvite(), null)
  assert.equal(storage.size, 0)

  rememberPhoneInvite(valid, 'bad')
  assert.deepEqual(savedPhoneInvite(), { token: valid, number: '' })
  clearPhoneInvite()
  assert.equal(savedPhoneInvite(), null)
  assert.equal(storage.size, 0)
})
