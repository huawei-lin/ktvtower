import { renewHost } from './host-access.js'
import { phoneLimit } from '../../shared/limits.js'
import { invitationUrl } from '../routes.js'
import { box, random } from '../../shared/sealed.js'
import { relay } from './relay.js'

export const validInvitation = (value) => /^[a-f0-9]{96}\.x$/.test(value)
function socket(room, id) {
  const url = new URL('/pair/' + room + '/' + id, location.origin)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return new WebSocket(url)
}

export function listen(register, token, status, seats = new Set()) {
  const room = token.slice(0, 32)
  const url = invitationUrl(token + '.x')
  const cipher = box(token.slice(32))
  const pending = new Set()
  let ws,
    timer,
    deadline,
    heartbeat,
    finished = false,
    renewing = false,
    authDenied = false,
    attempts = 0,
    delay = 500
  async function respond(packet, connection) {
    if (typeof packet !== 'string') return
    const id = packet.slice(0, 24)
    // A generic empty reply closes only this request, without identifying the reason.
    function reject() {
      if (!finished && connection === ws && connection.readyState === 1) connection.send(id)
    }
    let handle, peer
    const callbacks = {
      opened() {
        pending.delete(peer)
        if (finished) return peer.stop()
        handle = register(random(8), peer)
      },
      received: (msg) => handle?.message(msg),
      closed() {
        pending.delete(peer)
        seats.delete(peer)
        handle?.leave()
      },
    }
    const reply = async (answer) => {
      const sealed = await (await cipher).seal('answer/' + id, answer)
      if (finished || connection !== ws || connection.readyState !== 1 || !pending.has(peer))
        return peer.stop()
      connection.send('+' + id + sealed)
    }
    try {
      const offer = await (await cipher).open('offer/' + id, packet.slice(24))
      if (finished || connection !== ws) return
      if (offer !== 'relay' && offer !== 'check.x') return reject()
      // Only authenticated invites can learn that the room is full. Reserve
      // synchronously before the next handshake so concurrent joins can't race.
      const full = seats.size >= phoneLimit
      if (offer === 'check.x' || full) {
        const sealed = await (await cipher).seal('answer/' + id, full ? 'full' : 'available')
        if (!finished && connection === ws && ws.readyState === 1) ws.send(id + sealed)
        return
      }
      const key = random(32)
      const up = socket(room, 'up-' + id)
      peer = relay(up, key, true, callbacks)
      seats.add(peer)
      pending.add(peer)
      up.onopen = () => reply(key).catch(peer.stop)
    } catch {
      peer?.stop()
      reject()
    }
  }
  const events = new AbortController()
  const options = { signal: events.signal }
  function resetSocket() {
    clearTimeout(timer)
    clearTimeout(deadline)
    clearTimeout(heartbeat)
    deadline = undefined
    const old = ws
    ws = undefined
    for (const peer of pending) peer.stop()
    return old
  }
  // Low-frequency keepalive refreshes live occupancy metrics and detects silent drops
  // without touching the 1h inactivity room lease.
  function scheduleHeartbeat() {
    clearTimeout(heartbeat)
    heartbeat = setTimeout(
      () => {
        if (finished || !ws || ws.readyState !== 1) return
        if (deadline === undefined) {
          deadline = setTimeout(failed, 6000)
          try {
            ws.send('ping')
          } catch {
            return failed()
          }
        }
        scheduleHeartbeat()
      },
      10 * 60 * 1000
    )
  }
  function failed() {
    if (finished) return
    resetSocket()?.close()
    const offline = navigator.onLine === false
    status(null, offline ? 'offline' : 'retry')
    if (offline) return
    attempts++
    timer = setTimeout(start, delay)
    delay = Math.min(60000, delay * 2)
  }
  async function start() {
    if (finished || ws || renewing || authDenied) return
    clearTimeout(timer)
    if (navigator.onLine === false) return failed()
    const renewal = renewHost(room, attempts >= 3)
    if (renewal) {
      renewing = true
      const outcome = await renewal
      renewing = false
      if (finished) return
      if (outcome === 'denied') {
        authDenied = true
        status(null, 'auth')
        return
      }
      if (outcome !== 'allowed') return failed()
    }
    try {
      ws = socket(room, 'host')
    } catch {
      return failed()
    }
    const current = ws
    deadline = setTimeout(failed, 8000)
    current.onopen = () => {
      if (current !== ws) return current.close()
      clearTimeout(deadline)
      deadline = undefined
      attempts = 0
      authDenied = false
      delay = 500
      scheduleHeartbeat()
      status(url)
    }
    current.onmessage = (e) => {
      if (current !== ws) return
      if (e.data === 'pong') {
        clearTimeout(deadline)
        deadline = undefined
      } else if (e.data === 'probe') {
        try {
          current.send('alive')
        } catch {
          failed()
        }
      } else respond(e.data, current)
    }
    current.onclose = () => {
      if (current === ws) failed()
    }
  }
  function wake() {
    if (finished || authDenied || globalThis.document?.hidden) return
    if (!ws) return start()
    // A socket can still look open after sleep or switching networks.
    if (ws.readyState !== 1 || deadline !== undefined) return
    deadline = setTimeout(failed, 6000)
    try {
      ws.send('ping')
    } catch {
      failed()
    }
  }
  globalThis.addEventListener?.('offline', failed, options)
  globalThis.addEventListener?.('online', wake, options)
  globalThis.addEventListener?.('focus', wake, options)
  globalThis.document?.addEventListener('visibilitychange', wake, options)
  navigator.connection?.addEventListener('change', wake, options)
  start()
  return {
    retry() {
      authDenied = false
      attempts = 0
      delay = 500
      start()
    },
    stop(waitForClose = false) {
      finished = true
      events.abort()
      const old = resetSocket()
      if (!waitForClose || old?.readyState !== 1) return old?.close()
      // Give the server time to release the host slot before the next document opens it.
      return new Promise((resolve) => {
        const timeout = setTimeout(resolve, 1200)
        old.onclose = () => {
          clearTimeout(timeout)
          resolve()
        }
        old.close()
      })
    },
  }
}

// Use the same encrypted socket transport for first joins and reconnects.
export function quickJoin(token, client, failed) {
  if (!validInvitation(token)) return failed('invalid')
  const id = random(12)
  const cipher = box(token.slice(32, 96))
  let ws,
    peer,
    connected = false,
    ended = false,
    received = false
  const timer = setTimeout(stop, 14000)
  function stop(reason) {
    if (ended) return
    ended = true
    clearTimeout(timer)
    ws?.close()
    peer?.stop()
    if (connected) client.leave()
    else failed(reason)
  }
  try {
    ws = socket(token.slice(0, 32), id)
    ws.onopen = async () => {
      try {
        const packet = await (await cipher).seal('offer/' + id, 'relay')
        if (!ended) ws.send(packet)
      } catch {
        stop()
      }
    }
    ws.onmessage = async ({ data }) => {
      if (ended || received) return
      received = true
      try {
        const key = await (await cipher).open('answer/' + id, data)
        if (ended) return
        if (key === 'full') return stop('full')
        if (ws.readyState !== 1 || !/^[a-f0-9]{64}$/.test(key)) return stop()
        peer = relay(ws, key, false, {
          opened() {
            if (ended) return
            connected = true
            clearTimeout(timer)
            client.open(peer)
          },
          received: (msg) => {
            if (!ended) client.message(msg)
          },
          closed: stop,
        })
      } catch {
        stop()
      }
    }
    ws.onclose = (event) => {
      // The one-shot encrypted answer may still be opening when the socket closes.
      if (received) return
      stop(event.code === 4429 ? 'limited' : event.code === 4404 ? 'missing' : undefined)
    }
  } catch {
    stop()
  }
}

// An encrypted challenge checks the current invitation without joining the
// room, announcing a new member, sending credentials or extending the lease.
export async function checkRoom(token) {
  if (!validInvitation(token)) return 'invalid'
  if (!navigator.onLine) return 'unknown'
  const id = random(12)
  const cipher = await box(token.slice(32, 96))
  const packet = await cipher.seal('offer/' + id, 'check.x')
  return new Promise((resolve) => {
    const ws = socket(token.slice(0, 32), id)
    const timer = setTimeout(() => finish('unknown'), 5000)
    function finish(result) {
      clearTimeout(timer)
      ws.close()
      resolve(result)
    }
    ws.onopen = () => ws.send(packet)
    ws.onclose = (e) =>
      finish(e.code === 4429 ? 'limited' : e.code === 4404 ? 'missing' : 'unknown')
    ws.onmessage = async (e) => {
      ws.onclose = null
      if (!e.data) return finish('invalid')
      try {
        const reply = await cipher.open('answer/' + id, e.data)
        finish(reply === 'available' || reply === 'full' ? reply : 'unknown')
      } catch {
        finish('unknown')
      }
    }
  })
}
