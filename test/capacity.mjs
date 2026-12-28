// Exercise the actual encrypted transport against an isolated loopback server.
import { WebSocket } from 'ws'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { localPair } from '../scripts/local-pair.mjs'
import { listen, quickJoin, checkRoom } from '../frontend/room/quick.js'
import { phoneLimit } from '../shared/limits.js'
import { random } from '../shared/sealed.js'

const server = localPair(createServer()).listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const original = globalThis.WebSocket
const clients = new Set()
const errors = []
globalThis.location = new URL(origin)
Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
globalThis.WebSocket = class extends WebSocket {
  constructor(url) {
    super(url, { origin })
    clients.add(this)
    this.on('error', (error) => errors.push(error.code))
    this.once('close', () => clients.delete(this))
  }
}
let listener
const token = random(48)
const connected = new Set()
function register(id, peer) {
  connected.add(id)
  return {
    message: (msg) => peer.send({ ack: msg.num }),
    leave: () => connected.delete(id),
  }
}
function join(num) {
  return new Promise((resolve, reject) => {
    quickJoin(
      token + '.x',
      {
        open: (peer) => peer.send({ num }),
        message: (msg) => resolve(msg.ack),
        leave() {},
      },
      (reason) => reject(Error('Join failed: ' + reason))
    )
  })
}
try {
  await new Promise((resolve) => {
    listener = listen(register, token, (url) => url && resolve())
  })
  assert.equal(phoneLimit, 12)
  const numbers = Array.from({ length: phoneLimit }, (_, i) => i + 1)
  assert.deepEqual(await Promise.all(numbers.map(join)), numbers)
  assert.equal(connected.size, phoneLimit)
  assert.equal(clients.size, 1 + 2 * phoneLimit)
  assert.deepEqual(errors, [])
  await assert.rejects(join(phoneLimit + 1), /Join failed: full/)
  assert.equal(await checkRoom(token + '.x'), 'full')
  assert.equal(await checkRoom(token.slice(0, 32) + random(32) + '.x'), 'invalid')
  assert.deepEqual(errors, [])
  // The extra slots carry only short invitation checks. Even these are bounded.
  for (let i = 0; i < 8; i++) {
    const ws = new globalThis.WebSocket(
      origin.replace('http:', 'ws:') + '/pair/' + token.slice(0, 32) + '/' + random(12)
    )
    await once(ws, 'open')
  }
  await assert.rejects(join(phoneLimit + 2), /Join failed/)
  assert.deepEqual(errors, ['ECONNRESET'])
  assert.equal(connected.size, phoneLimit)
  console.log('Passed: one invitation, 12 simultaneous encrypted clients, 13th refused')
} finally {
  listener?.stop()
  for (const ws of clients) ws.close()
  server.close()
  globalThis.WebSocket = original
  delete globalThis.location
  delete navigator.onLine
}
