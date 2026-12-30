import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  attachHost,
  route,
  admit,
  forward,
  disconnected,
  occupancy,
  sessionSummary,
} from '../backend/pairing.js'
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

test('sessionSummary computes host and phone durations, peak phones, and relayed messages without double counting', () => {
  const all = []
  const ctx = {
    getWebSockets: (tag) => all.filter((s) => s.readyState === 1 && (!tag || tag === s.role)),
    getTags: (s) => [s.role],
  }
  const connect = (role) => {
    const socket = {
      role,
      readyState: 1,
      send() {},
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
  const host = connect('host')
  attachHost(host, 1000)

  // Phone 1 pairs at t=2000, sends 2 packets, receives 1 packet, guest closes first at t=12000.
  const id1 = random(12)
  const g1 = connect(id1)
  forward(ctx, g1, 'offer', 2000)
  const u1 = connect('up-' + id1)
  assert.equal(forward(ctx, host, '+' + id1 + 'answer', 2000), 'paired')
  forward(ctx, g1, 'c1', 3000)
  forward(ctx, g1, 'c2', 4000)
  forward(ctx, u1, 's1', 5000)

  // Phone 2 pairs at t=6000 (peakPhones = 2), sends 1 packet, relay closes first at t=16000.
  const id2 = random(12)
  const g2 = connect(id2)
  forward(ctx, g2, 'offer', 6000)
  const u2 = connect('up-' + id2)
  assert.equal(forward(ctx, host, '+' + id2 + 'answer', 6000), 'paired')
  forward(ctx, g2, 'c3', 7000)

  // Close order A: guest1 closes before up-1
  const g1Summary = sessionSummary(ctx, g1, 12000)
  assert.equal(g1Summary.durationMs, 10000)
  assert.equal(g1Summary.session, null)
  g1.close()
  const u1Summary = sessionSummary(ctx, u1, 12000)
  assert.deepEqual(u1Summary.session, {
    role: 'phone',
    durationMs: 10000,
    peakPhones: 1,
    totalPhones: 1,
    messages: 3,
  })
  u1.close()

  // Close order B: up-2 closes before guest2
  const u2Summary = sessionSummary(ctx, u2, 16000)
  assert.deepEqual(u2Summary.session, {
    role: 'phone',
    durationMs: 10000,
    peakPhones: 1,
    totalPhones: 1,
    messages: 1,
  })
  u2.close()
  const g2Summary = sessionSummary(ctx, g2, 16000)
  assert.equal(g2Summary.session, null)
  g2.close()

  // Host closes at t=61000: 60s duration, peak 2, total 2, total relayed messages 4
  const hostSummary = sessionSummary(ctx, host, 61000)
  assert.deepEqual(hostSummary.session, {
    role: 'host',
    durationMs: 60000,
    peakPhones: 2,
    totalPhones: 2,
    messages: 4,
  })
})
