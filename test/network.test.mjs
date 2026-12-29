import { test } from 'node:test'
import assert from 'node:assert/strict'
import { route, admit, forward, disconnected, occupancy } from '../backend/pairing.js'
import { listen, validInvitation } from '../frontend/room/quick.js'
import { random } from '../shared/sealed.js'

test('display numbers have no lookup route and cannot stand in for an invitation', () => {
  const room = random(16)
  const secret = random(32)
  const id = random(12)
  const origin = 'https://example.org'
  const request = (value, from = origin) =>
    new Request(origin + '/pair/' + value + '/' + id, {
      headers: { Origin: from, Upgrade: 'websocket' },
    })
  assert.equal(route(request('123456')), null)
  assert.equal(route(request(room, 'https://elsewhere.org')), null)
  assert.equal(route(request(room))[1], room)
  assert.ok(!validInvitation('123456') && !validInvitation(room) && !validInvitation(secret))
  assert.ok(!validInvitation(room + secret))
  assert.ok(validInvitation(room + secret + '.x'))
  assert.ok(!validInvitation(room + secret + '.x1'))
})

test('the host has to promote each pair, rotating the invite leaves accepted channels open', () => {
  const all = []
  const ctx = {
    getWebSockets: (tag) => all.filter((s) => s.readyState === 1 && (!tag || tag === s.role)),
    getTags: (s) => [s.role],
  }
  function connect(role) {
    assert.equal(admit(ctx, role), 0)
    const socket = {
      role,
      readyState: 1,
      packets: [],
      send(frame) {
        this.packets.push(frame)
      },
      serializeAttachment(v) {
        this.state = structuredClone(v)
      },
      deserializeAttachment() {
        return structuredClone(this.state)
      },
      close() {
        this.readyState = 3
      },
    }
    all.push(socket)
    return socket
  }
  const id = random(12)
  assert.equal(admit(ctx, id), 404)
  const host = connect('host')
  assert.deepEqual(occupancy(ctx), { screens: 1, phones: 0 })
  const guest = connect(id)
  assert.equal(admit(ctx, 'up-' + id), 404)
  forward(ctx, guest, 'offer')
  const up = connect('up-' + id)
  assert.deepEqual(host.packets, [id + 'offer'])
  assert.equal(guest.deserializeAttachment(), true)
  assert.equal(forward(ctx, host, '+' + id + 'answer'), 'paired')
  assert.deepEqual(occupancy(ctx), { screens: 1, phones: 1 })
  const pending = connect(random(12))
  assert.deepEqual(occupancy(ctx), { screens: 1, phones: 1 })
  host.close()
  disconnected(ctx, host)
  assert.deepEqual(occupancy(ctx), { screens: 0, phones: 1 })
  assert.equal(pending.readyState, 3)
  assert.equal(admit(ctx, random(12)), 404)
  assert.equal(forward(ctx, guest, 'command'), undefined)
  assert.equal(forward(ctx, up, 'state'), undefined)
  assert.deepEqual(guest.packets, ['answer', 'state'])
  assert.deepEqual(up.packets, ['command'])
  forward(ctx, guest, 'x'.repeat(4097))
  assert.equal(guest.readyState, 3)
  disconnected(ctx, guest)
  assert.equal(up.readyState, 3)
})

test('closing host no longer blocks a reload or tears down its successor', () => {
  const sockets = []
  const ctx = {
    getWebSockets: (tag) => sockets.filter((s) => !tag || tag === s.role),
    getTags: (s) => [s.role],
  }
  function socket(role) {
    const peer = {
      role,
      readyState: 1,
      packets: [],
      send(msg) {
        this.packets.push(msg)
      },
      close() {
        this.readyState = 2
      },
      serializeAttachment(data) {
        this.data = data
      },
      deserializeAttachment() {
        return this.data
      },
    }
    sockets.push(peer)
    return peer
  }
  const old = socket('host')
  assert.equal(admit(ctx, 'host'), 409)
  old.close()
  assert.equal(admit(ctx, 'host'), 0)
  assert.equal(admit(ctx, random(12)), 404)
  const host = socket('host')
  const guest = socket(random(12))
  disconnected(ctx, old)
  assert.equal(host.readyState, 1)
  assert.equal(guest.readyState, 1)
  forward(ctx, guest, 'offer')
  assert.deepEqual(host.packets, [guest.role + 'offer'])
  forward(ctx, old, guest.role + 'late')
  assert.deepEqual(guest.packets, [])
  forward(ctx, host, 'ping')
  assert.equal(host.packets.at(-1), 'pong')
  for (let n = 0; n < 49; n++) socket(random(12)).close()
  assert.equal(admit(ctx, random(12)), 0)
})

test('a stuck invite handshake and an unresponsive host socket recover without replacing the link', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const original = globalThis.WebSocket
  const sockets = []
  globalThis.location = new URL('https://example.org')
  globalThis.document = new EventTarget()
  globalThis.WebSocket = class {
    readyState = 0
    constructor() {
      sockets.push(this)
    }
    close() {
      this.readyState = 2
    }
    send(data) {
      assert.equal(data, 'ping')
    }
    open() {
      this.readyState = 1
      this.onopen()
    }
  }
  t.after(() => {
    globalThis.WebSocket = original
    delete globalThis.location
    delete globalThis.document
  })
  const token = random(48)
  const links = []
  const host = listen(
    () => {},
    token,
    (link) => links.push(link)
  )
  t.mock.timers.tick(8000)
  assert.equal(sockets[0].readyState, 2)
  assert.deepEqual(links, [null])
  t.mock.timers.tick(500)
  sockets[1].open()
  sockets[0].onclose()
  document.dispatchEvent(new Event('visibilitychange'))
  sockets[1].onmessage({ data: 'pong' })
  t.mock.timers.tick(6000)
  assert.equal(sockets[1].readyState, 1)
  document.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(6000)
  assert.equal(sockets[1].readyState, 2)
  host.retry()
  sockets[2].open()
  assert.ok(links[1] && links[1] === links[3] && links[2] === null)
  const closed = host.stop(true)
  t.mock.timers.tick(1200)
  await closed
  document.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(30000)
  assert.equal(sockets.length, 3)
})
