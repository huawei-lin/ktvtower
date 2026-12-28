import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Room } from '../backend/room.js'
import { parseLrc, lines } from '../frontend/lyrics.js'
import { pack, unpack } from '../shared/rtc.js'
test('queue, permissions, duplicate requests and history', () => {
  const room = new Room()
  room.tracks = ['a', 'b', 'c'].map((id) => ({ id }))
  room.connect('one', false)
  room.connect('two', false)
  room.connect('owner', true)
  const add = (id) => room.apply('one', { op: 'add', id })
  assert.ok(add('missing'))
  for (const id of ['a', 'b', 'c']) assert.equal(add(id), undefined)
  assert.ok(add('a'))
  assert.ok(add('b'))
  assert.ok(room.apply('two', { op: 'remove', id: room.queue[0].seq }))
  assert.ok(room.apply('one', { op: 'next', admin: true }))
  assert.equal(room.current.id, 'a')
  room.apply('owner', { op: 'top', id: room.queue[1].seq })
  room.apply('one', { op: 'remove', id: room.queue[1].seq })
  room.apply('owner', { op: 'next' })
  assert.equal(room.current.id, 'c')
  assert.equal(room.queue.length, 0)
  room.guests.delete('one')
  assert.ok(add('a'))
  room.playNext()
  assert.equal(room.current, null)
  assert.deepEqual(
    room.history.map((t) => t.id),
    ['c', 'a']
  )
})
test('timing, repeated LRC tags, offset and interlude', () => {
  const l = parseLrc('[offset:200]\n[00:03.2][00:12.200]你好\n[00:06.20]')
  assert.equal(l.length, 3)
  assert.deepEqual(lines(l, 3), ['', '你好', ''])
  assert.deepEqual(lines(l, 8), ['你好', '间奏 · 4', '你好'])
  assert.equal(lines(l, 1)[1], '前奏 · 2')
})
test('pairing information round-trips and rejects non-local candidates', () => {
  const sdp =
    'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 device.local 9 typ host\r\n'
  const id = 'ab12cd34ef56'
  assert.deepEqual(unpack('https://example.org/#join=' + pack(id, sdp)), { id, sdp })
  assert.throws(() => unpack(pack(id, sdp.replace('typ host', 'typ relay'))))
  assert.throws(() => unpack('bad'))
})
