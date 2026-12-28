import { link } from '../../shared/rtc.js'
import { box, random } from '../../shared/sealed.js'
import { relay } from './relay.js'

export const validInvitation = (value) => /^[a-f0-9]{96}(?:\.x)?$/.test(value)
function socket(room, id) {
  const url = new URL('/pair/' + room + '/' + id, location.origin)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return new WebSocket(url)
}

export function listen(register, token, internet, status) {
  const room = token.slice(0, 32)
  const url = location.href.split('#')[0] + '#r=' + token + (internet ? '.x' : '')
  const cipher = box(token.slice(32))
  const pending = new Set()
  let ws,
    timer,
    finished = false,
    delay = 1000
  async function respond(packet, connection) {
    if (pending.size >= 24 || typeof packet !== 'string') return
    const id = packet.slice(0, 24)
    // A generic empty reply closes only this request, without identifying the reason.
    function reject() {
      if (!finished && connection === ws && connection.readyState === 1) connection.send(id)
    }
    let handle, peer, deadline
    const callbacks = {
      opened() {
        pending.delete(peer)
        clearTimeout(deadline)
        if (finished) return peer.stop()
        handle = register(random(8), peer)
      },
      received: (msg) => handle?.message(msg),
      closed() {
        pending.delete(peer)
        clearTimeout(deadline)
        handle?.leave()
      },
    }
    const reply = async (answer, fallback) => {
      const sealed = await (await cipher).seal('answer/' + id, answer)
      if (finished || connection !== ws || connection.readyState !== 1 || !pending.has(peer))
        return peer.stop()
      connection.send((fallback ? '+' : '') + id + sealed)
    }
    try {
      const offer = await (await cipher).open('offer/' + id, packet.slice(24))
      if (finished || connection !== ws || pending.size >= 24) return
      if (offer === 'check' || offer === 'check.x') {
        if (internet !== offer.endsWith('.x')) return reject()
        const sealed = await (await cipher).seal('answer/' + id, 'available')
        if (!finished && connection === ws && ws.readyState === 1) ws.send(id + sealed)
        return
      }
      if (offer === 'relay') {
        if (!internet) return reject()
        const key = random(32)
        const up = socket(room, 'up-' + id)
        peer = relay(up, key, true, callbacks)
        pending.add(peer)
        up.onopen = () => reply(key, true).catch(peer.stop)
        return
      }
      const remote = offer.startsWith('net:')
      if (remote && !internet) return reject()
      peer = link(callbacks, remote)
      pending.add(peer)
      deadline = setTimeout(peer.stop, remote ? 10000 : 22000)
      await reply(await peer.join(remote ? offer.slice(4) : offer), false)
    } catch {
      peer?.stop()
      reject()
    }
  }
  function start() {
    if (finished) return
    const current = (ws = socket(room, 'host'))
    current.onopen = () => {
      if (finished) return
      delay = 1000
      status(url)
    }
    current.onmessage = (e) => respond(e.data, current)
    current.onclose = () => {
      if (finished) return
      status(null)
      timer = setTimeout(start, delay)
      delay = Math.min(30000, delay * 2)
    }
  }
  start()
  return () => {
    finished = true
    clearTimeout(timer)
    ws?.close()
    for (const p of pending) p.stop()
  }
}

// Try a peer-to-peer channel first. Retry with an independent encrypted
// connection only for cross-network invitations. Never fall back after joining.
export function quickJoin(token, client, failed, progress, preferRelay = false) {
  if (!validInvitation(token)) return failed(false)
  const internet = token.endsWith('.x')
  const room = token.slice(0, 32)
  const cipher = box(token.slice(32, 96))
  let answered = false
  function attempt(fallback) {
    const id = random(12)
    let ws,
      peer,
      connected = false,
      ended = false
    const timer = setTimeout(stop, fallback ? 14000 : internet ? 6000 : 20000)
    function stop() {
      if (ended) return
      ended = true
      clearTimeout(timer)
      ws?.close()
      peer?.stop()
      if (connected) client.leave()
      else if (internet && !fallback) {
        progress()
        attempt(true)
      } else failed(answered)
    }
    const callbacks = {
      opened() {
        if (ended) return
        connected = true
        clearTimeout(timer)
        if (!fallback) ws.close()
        client.open(peer)
      },
      received: (msg) => {
        if (!ended) client.message(msg)
      },
      closed: stop,
    }
    try {
      if (!fallback) peer = link(callbacks, internet)
      ws = socket(room, id)
      ws.onopen = async () => {
        try {
          const offer = fallback
            ? 'relay'
            : (internet ? 'net:' : '') + (await peer.invite(id.slice(0, 12)))
          const packet = await (await cipher).seal('offer/' + id, offer)
          if (!ended) ws.send(packet)
        } catch {
          stop()
        }
      }
      let received = false
      ws.onmessage = async (e) => {
        if (ended || received) return
        received = true
        try {
          const answer = await (await cipher).open('answer/' + id, e.data)
          if (ended) return
          answered = true
          if (fallback) {
            if (!/^[a-f0-9]{64}$/.test(answer)) return stop()
            peer = relay(ws, answer, false, callbacks)
          } else await peer.accept(id.slice(0, 12), answer)
        } catch {
          stop()
        }
      }
      ws.onclose = (event) => {
        if (!received && !ended && event.code === 4404) {
          ended = true
          clearTimeout(timer)
          peer?.stop()
          return failed(false, 'missing')
        }
        if (!received || fallback) stop()
      }
    } catch {
      stop()
    }
  }
  attempt(internet && preferRelay)
}

// An encrypted challenge checks the current invitation without joining the
// room, announcing a new member, sending credentials or extending the lease.
export async function checkRoom(token) {
  if (!validInvitation(token)) return 'invalid'
  if (!navigator.onLine) return 'unknown'
  const id = random(12)
  const cipher = await box(token.slice(32, 96))
  const packet = await cipher.seal('offer/' + id, token.endsWith('.x') ? 'check.x' : 'check')
  return new Promise((resolve) => {
    const ws = socket(token.slice(0, 32), id)
    const timer = setTimeout(() => finish('unknown'), 5000)
    function finish(result) {
      clearTimeout(timer)
      ws.close()
      resolve(result)
    }
    ws.onopen = () => ws.send(packet)
    ws.onclose = (e) => finish(e.code === 4404 ? 'missing' : 'unknown')
    ws.onmessage = async (e) => {
      ws.onclose = null
      if (!e.data) return finish('invalid')
      try {
        const reply = await cipher.open('answer/' + id, e.data)
        finish(reply === 'available' ? 'available' : 'unknown')
      } catch {
        finish('unknown')
      }
    }
  })
}
