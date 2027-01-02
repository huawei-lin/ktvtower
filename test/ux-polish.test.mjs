import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createWakeLock } from '../frontend/room/wake-lock.js'
import {
  phoneChannelName,
  claimPhoneSession,
  createPhoneTabBridge,
  watchActivePhoneRoom,
} from '../frontend/room/cross-tab.js'
import { phoneMemory } from '../frontend/room/recovery.js'

function mockBroadcastChannel() {
  const bus = new Map()
  return class FakeBroadcastChannel {
    constructor(name) {
      this.name = name
      this.closed = false
      this.onmessage = null
      if (!bus.has(name)) bus.set(name, new Set())
      bus.get(name).add(this)
    }
    postMessage(data) {
      if (this.closed) throw new Error('Channel closed')
      const cloned = structuredClone(data)
      for (const peer of bus.get(this.name) || []) {
        if (peer === this || peer.closed) continue
        queueMicrotask(() => {
          if (!peer.closed) peer.onmessage?.({ data: cloned })
        })
      }
    }
    close() {
      this.closed = true
      bus.get(this.name)?.delete(this)
    }
  }
}

test('wakeLock safely no-ops when unsupported or rejected', async (t) => {
  globalThis.document = new EventTarget()
  globalThis.document.hidden = false
  globalThis.window = new EventTarget()
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined })
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
    delete navigator.wakeLock
  })

  const unsupported = createWakeLock(() => true)
  await unsupported.sync()
  await unsupported.release()
  unsupported.dispose()

  let attempts = 0
  Object.defineProperty(navigator, 'wakeLock', {
    configurable: true,
    value: {
      async request() {
        attempts++
        throw new Error('NotAllowedError')
      },
    },
  })
  const rejected = createWakeLock(() => true)
  await rejected.sync()
  assert.equal(attempts, 1)
  rejected.dispose()
})

test('wakeLock acquires, releases on hide/state-change, re-acquires on visible, and handles races', async (t) => {
  globalThis.document = new EventTarget()
  globalThis.document.hidden = false
  globalThis.window = new EventTarget()
  const requests = []
  let resolveSlow = null
  Object.defineProperty(navigator, 'wakeLock', {
    configurable: true,
    value: {
      request(kind) {
        assert.equal(kind, 'screen')
        const sentinel = new EventTarget()
        sentinel.released = 0
        sentinel.release = async () => {
          sentinel.released++
          sentinel.dispatchEvent(new Event('release'))
        }
        requests.push(sentinel)
        if (resolveSlow === 'defer') {
          return new Promise((resolve) => {
            resolveSlow = () => resolve(sentinel)
          })
        }
        return Promise.resolve(sentinel)
      },
    },
  })
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
    delete navigator.wakeLock
  })

  let active = true
  const lock = createWakeLock(() => active)
  await lock.sync()
  await lock.sync()
  assert.equal(requests.length, 1)
  assert.equal(requests[0].released, 0)

  // Hiding releases; becoming visible again re-acquires while active.
  globalThis.document.hidden = true
  globalThis.document.dispatchEvent(new Event('visibilitychange'))
  await Promise.resolve()
  assert.equal(requests[0].released, 1)

  globalThis.document.hidden = false
  globalThis.document.dispatchEvent(new Event('visibilitychange'))
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(requests.length, 2)
  assert.equal(requests[1].released, 0)

  // Turning condition off releases immediately, and visibilitychange won't re-acquire.
  active = false
  await lock.sync()
  assert.equal(requests[1].released, 1)
  globalThis.document.dispatchEvent(new Event('visibilitychange'))
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(requests.length, 2)

  // Condition flips false while request() is in flight -> immediately released on resolve.
  active = true
  resolveSlow = 'defer'
  const inflight = lock.sync()
  active = false
  await lock.sync()
  resolveSlow()
  await inflight
  assert.equal(requests.length, 3)
  assert.equal(requests[2].released, 1)

  // Re-acquire and verify pagehide releases and dispose stops listening.
  resolveSlow = null
  active = true
  await lock.sync()
  assert.equal(requests.length, 4)
  globalThis.window.dispatchEvent(new Event('pagehide'))
  await Promise.resolve()
  assert.equal(requests[3].released, 1)

  lock.dispose()
  globalThis.document.dispatchEvent(new Event('visibilitychange'))
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(requests.length, 4)
})

test('cross-tab BroadcastChannel hands off phone session and notifies homepage with zero localStorage', async (t) => {
  const prevBC = globalThis.BroadcastChannel
  globalThis.BroadcastChannel = mockBroadcastChannel()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('localStorage must never be touched by cross-tab coordination')
    },
  })
  t.after(() => {
    globalThis.BroadcastChannel = prevBC
    delete globalThis.localStorage
  })

  assert.equal(phoneChannelName, 'ktvtower.phone.v1')
  const token = 'a'.repeat(96) + '.x'
  const otherToken = 'b'.repeat(96) + '.x'
  let takenOver = 0
  let state = {
    connected: true,
    token,
    scope: token.slice(0, 32),
    roomNumber: '886620',
    name: '小林',
    ticket: 'receipt-1',
    page: 'queue',
    filter: 'karaoke',
    collection: 'KTV 必唱',
    collectionPage: 2,
  }
  const bridge = createPhoneTabBridge({
    getState: () => state,
    onTakenOver() {
      takenOver++
      state = { ...state, connected: false }
    },
  })

  // Homepage watcher discovers the live phone tab in another tab.
  const discovered = []
  const closedScopes = []
  const watcher = watchActivePhoneRoom({
    onActive: (info) => discovered.push(info),
    onClosed: (scope) => closedScopes.push(scope),
  })
  await new Promise((r) => setTimeout(r, 10))
  assert.deepEqual(discovered, [{ token, number: '886620', scope: token.slice(0, 32) }])

  // A claim for a different room scope gets no handoff and times out cleanly.
  const unrelated = await claimPhoneSession(otherToken, 25)
  assert.equal(unrelated, null)
  assert.equal(takenOver, 0)

  // A claim for the same room scope receives full handoff state and closes the old tab.
  const handoff = await claimPhoneSession(token, 120)
  assert.deepEqual(handoff, {
    name: '小林',
    ticket: 'receipt-1',
    page: 'queue',
    filter: 'karaoke',
    collection: 'KTV 必唱',
    collectionPage: 2,
  })
  assert.equal(takenOver, 1)

  // Once the old tab is disconnected, a second claim gets nothing.
  assert.equal(await claimPhoneSession(token, 25), null)

  // Announcing roomClosed informs homepage watcher to hide the resume CTA.
  bridge.announceClosed(token.slice(0, 32))
  await new Promise((r) => setTimeout(r, 10))
  assert.deepEqual(closedScopes, [token.slice(0, 32)])

  bridge.close()
  watcher.close()
})

test('phoneMemory.restore imports cross-tab handoff into sessionStorage and sanitizes fields', (t) => {
  const storage = new Map()
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      setItem: (k, v) => storage.set(k, v),
      getItem: (k) => storage.get(k) ?? null,
      removeItem: (k) => storage.delete(k),
    },
  })
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('restore must not touch localStorage')
    },
  })
  t.after(() => {
    delete globalThis.sessionStorage
    delete globalThis.localStorage
  })

  const token = 'c'.repeat(96) + '.x'
  const mem = phoneMemory(token)
  assert.equal(mem.restore({ name: '  ', ticket: 't1' }), false)
  assert.equal(mem.restore({ name: '小林', ticket: '' }), false)
  assert.equal(
    mem.restore({
      name: ' 小林 ',
      ticket: 'receipt-99',
      page: 'recommend',
      filter: 'mv',
      collection: '港台男歌手',
      collectionPage: 3,
    }),
    true
  )
  assert.equal(mem.previous.name, '小林')
  assert.equal(mem.previous.ticket, 'receipt-99')
  assert.equal(mem.page, 'recommend')
  assert.equal(mem.filter, 'mv')
  assert.equal(mem.collection, '港台男歌手')
  assert.equal(mem.collectionPage, 3)

  // Reloading in the same tab reads back the imported sessionStorage entry.
  const reloaded = phoneMemory(token)
  assert.equal(reloaded.previous.ticket, 'receipt-99')
  assert.equal(reloaded.page, 'recommend')
  assert.equal(reloaded.collection, '港台男歌手')
  assert.equal(reloaded.collectionPage, 3)
})

test('worker emits room-wide skip attribution only on manual next, never on finished or errors', async () => {
  const events = []
  const prevPost = globalThis.postMessage
  const prevOn = globalThis.onmessage
  globalThis.postMessage = (msg) => events.push(msg)
  globalThis.onmessage = null
  try {
    await import('../backend/room/worker.js?skip-test=' + Date.now())
    const send = (data) => globalThis.onmessage({ data })
    send({ type: 'library', tracks: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], saved: null })
    send({ type: 'join', peer: 'p1', admin: false })
    send({ type: 'command', peer: 'p1', cmd: { op: 'name', value: '小林' } })
    send({ type: 'command', peer: 'p1', cmd: { op: 'add', id: 'a' } })
    send({ type: 'command', peer: 'p1', cmd: { op: 'add', id: 'b' } })
    send({ type: 'command', peer: 'p1', cmd: { op: 'add', id: 'c' } })

    const latest = () => [...events].reverse().find((m) => m.type === 'state').state
    let s = latest()
    events.length = 0

    // Guest manual skip emits room-wide attribution notice.
    send({
      type: 'command',
      peer: 'p1',
      cmd: { op: 'next', id: s.current.seq, control: s.control },
    })
    assert.deepEqual(
      events.filter((m) => m.type === 'notice'),
      [{ type: 'notice', peer: 'all', key: '{0} 切到了下一首', isHost: false, actor: '小林' }]
    )

    // Natural playback end ('finished') must NOT emit a skip notice.
    s = latest()
    events.length = 0
    send({
      type: 'command',
      peer: 'host',
      cmd: { op: 'finished', id: s.current.seq, control: s.control },
    })
    assert.deepEqual(
      events.filter((m) => m.type === 'notice'),
      []
    )

    // Host manual skip after debounce emits host attribution notice.
    s = latest()
    await new Promise((r) => setTimeout(r, 950))
    events.length = 0
    send({
      type: 'command',
      peer: 'host',
      cmd: { op: 'next', id: s.current.seq, control: s.control },
    })
    assert.deepEqual(
      events.filter((m) => m.type === 'notice'),
      [{ type: 'notice', peer: 'all', key: '{0} 切到了下一首', isHost: true, actor: '' }]
    )

    // Failed manual skip (no current track) only notices the caller, never 'all'.
    events.length = 0
    send({ type: 'command', peer: 'p1', cmd: { op: 'next', id: 999, control: 0 } })
    const failedNotices = events.filter((m) => m.type === 'notice')
    assert.equal(failedNotices.length, 1)
    assert.equal(failedNotices[0].peer, 'p1')
  } finally {
    globalThis.postMessage = prevPost
    globalThis.onmessage = prevOn
  }
})

test('bilingual room dictionary includes all new UX polish notices', () => {
  const english = JSON.parse(readFileSync('frontend/room/english.json', 'utf8'))
  for (const key of [
    '房主',
    '成员',
    '{0} 切到了下一首',
    '下一首轮到你唱：{0}',
    '轮到你上场：{0}',
  ]) {
    assert.equal(typeof english[key], 'string', 'Missing English key: ' + key)
    assert.ok(english[key].length > 0)
  }
})
