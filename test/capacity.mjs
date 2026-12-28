// Exercise the actual encrypted transport against an isolated loopback server.
import { WebSocket } from 'ws'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { localPair } from '../scripts/local-pair.mjs'
import { listen, quickJoin, checkRoom } from '../frontend/room/quick.js'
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
  const numbers = Array.from({ length: 24 }, (_, i) => i + 1)
  assert.deepEqual(await Promise.all(numbers.map(join)), numbers)
  assert.equal(connected.size, 24)
  assert.equal(clients.size, 49)
  assert.deepEqual(errors, [])
  await assert.rejects(join(25), /Join failed: full/)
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
  await assert.rejects(join(26), /Join failed/)
  assert.deepEqual(errors, ['ECONNRESET'])
  assert.equal(connected.size, 24)
  console.log('Passed: one invitation, 24 simultaneous encrypted clients, 25th refused')
} finally {
  listener?.stop()
  for (const ws of clients) ws.close()
  server.close()
  globalThis.WebSocket = original
  delete globalThis.location
  delete navigator.onLine
}
