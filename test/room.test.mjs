import { test } from 'node:test'
import { box, random } from '../shared/sealed.js'
import assert from 'node:assert/strict'
import { Room } from '../backend/room/room.js'
import { parseLrc, lines } from '../frontend/room/lyrics.js'
test('queue, permissions, duplicate requests and history', () => {
  const room = new Room()
  room.tracks = ['a', 'b', 'c'].map((id) => ({ id }))
  room.connect('one', false)
  room.connect('two', false)
  room.connect('owner', true)
  assert.equal(room.apply('one', { op: 'add', id: 'a' }), '请先填写昵称')
  for (const value of ['  ', '​', null, {}]) assert.ok(room.apply('one', { op: 'name', value }))
  room.apply('one', { op: 'name', value: ' 小林 ' })
  const add = (id) => room.apply('one', { op: 'add', id })
  assert.ok(add('missing'))
  for (const id of ['a', 'b', 'c']) assert.equal(add(id), undefined)
  assert.equal(room.current.name, '小林')
  assert.ok(add('a'))
  assert.ok(add('b'))
  assert.equal(room.canControl('one'), true)
  room.apply('host', { op: 'share', value: false })
  assert.ok(room.apply('two', { op: 'remove', id: room.queue[0].seq }))
  assert.equal(room.canControl('one'), false)
  assert.ok(room.apply('one', { op: 'share', value: true }))
  assert.ok(room.apply('one', { op: 'next', id: room.current.seq, admin: true }))
  assert.equal(room.current.id, 'a')
  room.apply('owner', { op: 'top', id: room.queue[1].seq, order: room.order })
  room.apply('one', { op: 'remove', id: room.queue[1].seq })
  const seq = room.current.seq
  room.apply('owner', { op: 'next', id: seq, control: room.control })
  assert.ok(room.apply('owner', { op: 'next', id: seq, control: room.control }))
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
test(' Web Crypto pairing envelope only opens with the invitation key and matching message role', async () => {
  const secret = random(32)
  const a = await box(secret)
  const b = await box(secret)
  const msg = await a.seal('offer/session', 'example connection data')
  assert.equal(await b.open('offer/session', msg), 'example connection data')
  await assert.rejects(b.open('answer/session', msg))
  const other = await box(random(32))
  await assert.rejects(other.open('offer/session', msg))
})

test('concurrent requests never double-skip, replace a winning top request or mutate another room', () => {
  const room = new Room()
  const other = new Room()
  room.tracks = ['1', '2', '3', '4'].map((id) => ({ id }))
  for (let i = 0; i < 50; i++) {
    room.connect(i, false)
    room.apply(i, { op: 'name', value: String(i) })
    room.apply(i, { op: 'add', id: String((i % 4) + 1) })
  }
  assert.equal(room.queue.length, 3)
  const [a, b, c] = room.queue
  const order = room.order
  assert.equal(room.apply(1, { op: 'top', id: c.seq, order }), undefined)
  assert.ok(room.apply(2, { op: 'top', id: b.seq, order }))
  assert.deepEqual(room.queue, [c, a, b])
  const pending = { id: room.current.seq, control: room.control }
  assert.equal(room.claimControl(3, pending), undefined)
  assert.ok(room.claimControl(4, pending))
  assert.ok(room.apply(5, { ...pending, op: 'next' }))
  const next = { id: room.current.seq, control: room.control, op: 'next' }
  for (let i = 0; i < 50; i++) room.apply(i, next)
  room.apply('host', next)
  assert.equal(room.current, c)
  assert.ok(room.apply(3, { op: 'next', id: c.seq, control: room.control }))
  assert.equal(room.current, c)
  assert.equal(room.history.length, 1)
  assert.equal(other.current, null)
  assert.equal(other.queue.length, 0)
})

test('restore keeps valid songs in order with new ownership and no guest privileges', () => {
  const room = new Room()
  room.tracks = [{ id: 'a' }, { id: 'b' }]
  room.restore({
    current: { id: 'gone' },
    queue: [{ id: 'a', peer: 'old' }, { id: 'a' }, { id: 'b' }],
    history: [{ id: 'a', name: '歌友' }],
    sharedControls: false,
  })
  assert.equal(room.current.id, 'a')
  assert.equal(room.current.peer, 'host')
  assert.deepEqual(
    room.queue.map((t) => t.id),
    ['b']
  )
  assert.equal(room.history[0].name, '歌友')
  assert.equal(room.guests.size, 0)
  assert.equal(room.sharedControls, false)
  assert.ok(room.serial >= room.queue[0].seq)
})

test('empty custom catalog allows online songs and drops retired tracks on restoration', () => {
  const room = new Room()
  room.connect('a', false)
  room.apply('a', { op: 'name', value: '测试' })
  assert.equal(room.apply('a', { op: 'add', id: 'yt:TestVideo01', value: 'MV' }), undefined)
  const restored = new Room()
  restored.restore({
    current: { id: 'retired' },
    history: [{ id: 'retired' }],
    queue: [room.current],
    media: room.tracks,
  })
  assert.equal(restored.current.id, room.current.id)
  assert.deepEqual(restored.history, [])
})

test('nicknames are unique within a room across edits, case, spacing and width', () => {
  const room = new Room()
  for (const id of ['a', 'b']) room.connect(id, false)
  const name = (id, value) => room.apply(id, { op: 'name', value })
  assert.equal(name('a', 'Lily'), undefined)
  assert.equal(name('b', 'Ben'), undefined)
  for (const n of ['L I L Y', 'ＬＩＬＹ', 'lily', 'Li\u200bly'])
    assert.match(name('b', n), /已被使用/)
  assert.equal(room.guests.get('b').name, 'Ben')
  assert.equal(name('a', 'Lily'), undefined)
  room.guests.delete('a')
  assert.equal(name('b', 'lily'), undefined)
})

test('one-step move, role changes, stale taps, concurrent deletion and playback handoff', () => {
  const r = new Room()
  r.tracks = ['now', 'a', 'b', 'c', 'd'].map((id) => ({ id }))
  for (const id of ['singer', 'other', 'manager']) {
    r.connect(id, id === 'manager')
    r.apply(id, { op: 'name', value: id })
  }
  for (const { id } of r.tracks) r.apply('singer', { op: 'add', id })
  const [a, b, c, d] = r.queue
  const move = (item, order = r.order, peer = 'other') =>
    r.apply(peer, { op: 'up', id: item.seq, order })
  assert.ok(move(a))
  assert.ok(move(r.current))
  const old = r.order
  assert.equal(move(d), undefined)
  assert.deepEqual(r.queue, [a, b, d, c])
  assert.ok(move(d, old))
  assert.ok(r.apply('manager', { op: 'top', id: c.seq, order: old }))
  const stale = r.order
  assert.equal(r.apply('other', { op: 'remove', id: b.seq }), undefined)
  assert.ok(r.apply('singer', { op: 'remove', id: b.seq }))
  assert.ok(move(d, stale))
  assert.ok(move(b))
  r.apply('host', { op: 'share', value: false })
  assert.ok(move(d, r.order, 'singer'))
  assert.equal(move(d, r.order, 'manager'), undefined)
  assert.deepEqual(r.queue, [d, a, c])
  assert.equal(r.current.id, 'now')
  const previous = r.order
  r.playNext()
  assert.ok(move(c, previous, 'manager'))
  assert.ok(r.apply('manager', { op: 'remove', id: d.seq }))
  assert.equal(r.apply('manager', { op: 'remove', id: c.seq }), undefined)
  assert.deepEqual(r.queue, [a])
})

test('worker publishes incremented control version before dispatching playback control', async () => {
  const events = []
  const prevPost = globalThis.postMessage
  const prevOn = globalThis.onmessage
  globalThis.postMessage = (msg) => events.push(msg)
  globalThis.onmessage = null
  try {
    await import('../backend/room/worker.js')
    const send = (data) => globalThis.onmessage({ data })
    send({ type: 'library', tracks: [{ id: 'a' }], saved: null })
    send({ type: 'join', peer: 'p1', admin: false })
    send({ type: 'command', peer: 'p1', cmd: { op: 'name', value: '歌友' } })
    send({ type: 'command', peer: 'p1', cmd: { op: 'add', id: 'a' } })
    const latestState = [...events].reverse().find((m) => m.type === 'state')
    events.length = 0
    send({
      type: 'command',
      peer: 'p1',
      cmd: {
        op: 'pause',
        id: latestState.state.current.seq,
        control: latestState.state.control,
      },
    })
    assert.deepEqual(
      events.map((m) => m.type),
      ['state', 'control']
    )
    assert.equal(events[0].state.control, latestState.state.control + 1)
    assert.equal(events[1].cmd.op, 'pause')
  } finally {
    globalThis.postMessage = prevPost
    globalThis.onmessage = prevOn
  }
})
