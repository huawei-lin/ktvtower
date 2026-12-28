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
