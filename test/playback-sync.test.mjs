import test from 'node:test'
import assert from 'node:assert/strict'
import {
  progressSubscription,
  watchProgress,
  publishPlayback,
  queuePublisher,
} from '../frontend/room/playback-sync.js'

const tick = { type: 'tick', title: 'A', elapsed: 1, position: 1.2, duration: 20, lyric: 'line' }
function connection() {
  const messages = []
  return {
    messages,
    send(msg) {
      messages.push(msg)
      return true
    },
  }
}

test('subscriptions require support, retry a failed send and deduplicate until reconnect', () => {
  const sub = progressSubscription()
  const peer = connection()
  sub.connect(peer, false)
  sub.update('card')
  sub.connect({ send: () => false }, true)
  sub.update('card')
  sub.connect(peer, true)
  sub.update('off')
  sub.update('off')
  sub.update('card')
  sub.disconnect()
  sub.update('lyrics')
  sub.connect(peer, true)
  sub.update('card')
  assert.deepEqual(
    peer.messages,
    ['off', 'card', 'card'].map((value) => ({ op: 'watchProgress', value }))
  )
})

test('resubscription immediately receives the latest measured tick without duplicate sends', () => {
  const peer = connection(),
    member = {}
  for (const mode of ['off', 'bad', 'card', 'card', 'lyrics', 'off'])
    watchProgress(member, mode, peer, tick)
  assert.deepEqual(peer.messages, [tick, tick])
  assert.equal(member.progress, 'off')
})

test('timing precision follows the view and state transitions reach every phone', () => {
  const peers = new Map(['off', 'card', 'lyrics', 'legacy'].map((k) => [k, connection()]))
  const members = new Map(['off', 'card', 'lyrics'].map((progress) => [progress, { progress }]))
  function check(changes, expected, force = false) {
    const next = { ...tick, ...changes }
    publishPlayback(peers, members, tick, next, force)
    for (const [mode, peer] of peers)
      assert.deepEqual(peer.messages.splice(0), expected.includes(mode) ? [next] : [], mode)
  }
  check({}, [])
  check({ position: 1.3 }, ['lyrics', 'legacy'])
  for (const delta of [{ elapsed: 2 }, { duration: 32 }, { lyric: 'other' }])
    check(delta, ['card', 'lyrics', 'legacy'])
  const all = [...peers.keys()]
  for (const interaction of ['open', 'off', 'youtube']) check({ interaction }, all)
  for (const delta of [{ paused: true }, { browsing: true }, { title: 'B' }, { idle: true }])
    check(delta, all)
  check({}, all, true)
})

test('joining or leaving only initializes new peers, real queue changes still reach everyone', () => {
  const send = queuePublisher()
  const a = connection(),
    b = connection()
  const peers = new Map([['a', a]])
  const state = { count: 1, queue: [1, 2], sharedControls: true }
  send(peers, state, tick)
  peers.set('b', b)
  send(peers, { ...state, count: 2 }, tick)
  assert.deepEqual(a.messages, [{ type: 'state', state }, tick])
  assert.deepEqual(b.messages, [{ type: 'state', state: { ...state, count: 2 } }, tick])
  peers.delete('a')
  send(peers, state, tick)
  assert.equal(b.messages.length, 2)
  send(peers, { ...state, queue: [2, 1] }, tick)
  send(peers, { ...state, queue: [2, 1], sharedControls: false }, tick)
  assert.equal(b.messages.length, 4)
  assert.deepEqual(b.messages[2].state.queue, [2, 1])
  assert.equal(b.messages[3].state.sharedControls, false)
})

test('a lyrics phone receives immediate line changes and bounded updates in long gaps', () => {
  const peer = connection(),
    member = {}
  const peers = new Map([[1, peer]]),
    members = new Map([[1, member]])
  let current = { ...tick, position: 0, elapsed: 0, sheet: 1, lineIndex: 0, timingVersion: 0 }
  watchProgress(member, 'lines', peer, current)
  assert.deepEqual(peer.messages.splice(0), [current])
  function step(position, patch = {}) {
    const next = { ...current, elapsed: Math.floor(position), position, ...patch }
    publishPlayback(peers, members, current, next, false)
    current = next
  }
  for (let i = 1; i < 32; i++) step(i / 4)
  assert.equal(peer.messages.length, 0)
  step(8)
  step(8.25, { lineIndex: 1 })
  step(8.5, { lineIndex: 2 })
  step(8.75, { timingVersion: 1 })
  step(9, { sheet: 2 })
  step(9.25, { duration: 29 })
  step(9.5, { paused: true })
  step(9.5, { paused: false })
  step(18)
  step(2)
  assert.deepEqual(
    peer.messages.map((m) => m.position),
    [8, 8.25, 8.5, 8.75, 9, 9.25, 9.5, 9.5, 18, 2]
  )
})

test('line subscriptions fall back to precise ticks on an older screen', () => {
  const sub = progressSubscription(),
    peer = connection()
  for (const supported of [false, true, 2]) {
    sub.connect(peer, supported)
    sub.update('lines')
    sub.update('lines')
  }
  assert.deepEqual(
    peer.messages.map((msg) => msg.value),
    ['lyrics', 'lines']
  )
})

test('four minutes of 4 Hz playback with 3-second lines sends only line changes to twelve phones', () => {
  const peers = new Map(),
    members = new Map()
  let previous = { ...tick, position: 0, elapsed: 0, sheet: 1, lineIndex: 0 }
  for (let i = 0; i < 12; i++) {
    const peer = connection(),
      member = {}
    peers.set(i, peer)
    members.set(i, member)
    watchProgress(member, 'lines', peer, previous)
  }
  for (let i = 1; i < 960; i++) {
    const next = {
      ...previous,
      position: i / 4,
      elapsed: Math.floor(i / 4),
      lineIndex: Math.floor(i / 12),
    }
    publishPlayback(peers, members, previous, next, false)
    previous = next
  }
  for (const peer of peers.values())
    assert.deepEqual(
      peer.messages.map((m) => m.lineIndex),
      Array.from({ length: 80 }, (_, i) => i)
    )
})
