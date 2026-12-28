import { test } from 'node:test'
import assert from 'node:assert/strict'
import { route, admit, forward, disconnected } from '../backend/pairing.js'
import { validInvitation } from '../frontend/room/quick.js'
import { pack, unpack } from '../shared/rtc.js'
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
  assert.ok(validInvitation(room + secret))
  assert.ok(validInvitation(room + secret + '.x'))
  assert.ok(!validInvitation(room + secret + '.x1'))
})

test('only the cross-network WebRTC flow accepts server reflexive candidates', () => {
  const offer = pack(
    random(6),
    'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 192.0.2.1 43000 typ srflx\r\n'
  )
  assert.throws(() => unpack(offer))
  assert.ok(unpack(offer, true).sdp.includes('srflx'))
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
  const guest = connect(id)
  assert.equal(admit(ctx, 'up-' + id), 404)
  forward(ctx, guest, 'offer')
  const up = connect('up-' + id)
  assert.deepEqual(host.packets, [id + 'offer'])
  assert.equal(guest.deserializeAttachment(), true)
  forward(ctx, host, '+' + id + 'answer')
  const pending = connect(random(12))
  host.close()
  disconnected(ctx, host)
  assert.equal(pending.readyState, 3)
  assert.equal(admit(ctx, random(12)), 404)
  forward(ctx, guest, 'command')
  forward(ctx, up, 'state')
  assert.deepEqual(guest.packets, ['answer', 'state'])
  assert.deepEqual(up.packets, ['command'])
  forward(ctx, guest, 'x'.repeat(4097))
  assert.equal(guest.readyState, 3)
  disconnected(ctx, guest)
  assert.equal(up.readyState, 3)
})
