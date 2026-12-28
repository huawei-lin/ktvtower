import { link } from '../shared/rtc.js'
import { box, random } from '../shared/sealed.js'

// A single invitation is shared for the life of the room. Each joining
// browser gets an independent reply path and a fresh peer connection.
function socket(room, id) {
  const url = new URL('/pair/' + room + '/' + id, location.origin)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return new WebSocket(url)
}

export function listen(register, token, status) {
  const room = token.slice(0, 32),
    secret = token.slice(32)
  const url = location.href.split('#')[0] + '#r=' + room + secret
  const cipher = box(secret)
  const pending = new Set()
  let ws,
    timer,
    finished = false,
    delay = 1000
  async function respond(packet, connection) {
    if (pending.size >= 24 || typeof packet !== 'string') return
    const id = packet.slice(0, 24)
    let handle, peer, deadline
    try {
      const c = await cipher
      const offer = await c.open('offer/' + id, packet.slice(24))
      if (finished || connection !== ws) return
      peer = link({
        opened() {
          pending.delete(peer)
          clearTimeout(deadline)
          if (finished) return peer.stop()
          handle = register(random(8), false, peer)
        },
        received: (msg) => handle?.message(msg),
        closed() {
          pending.delete(peer)
          clearTimeout(deadline)
          handle?.leave()
        },
      })
      pending.add(peer)
      deadline = setTimeout(peer.stop, 22000)
      const answer = await peer.join(offer)
      const sealed = await c.seal('answer/' + id, answer)
      if (connection.readyState === WebSocket.OPEN) connection.send(id + sealed)
      else peer.stop()
    } catch {
      peer?.stop()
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

export function quickJoin(token, client, failed) {
  let peer,
    ws,
    timer,
    connected = false,
    answered = false,
    ended = false
  const stop = () => {
    if (ended) return
    ended = true
    clearTimeout(timer)
    ws?.close()
    peer?.stop()
    if (connected) client.leave()
    else failed(answered)
  }
  try {
    if (!/^[a-f0-9]{96}$/.test(token)) throw Error('Invalid room')
    const id = random(12)
    const room = token.slice(0, 32)
    const cipher = box(token.slice(32))
    peer = link({
      opened() {
        connected = true
        clearTimeout(timer)
        ws.close()
        client.open(peer)
      },
      received: client.message,
      closed: stop,
    })
    timer = setTimeout(stop, 20000)
    ws = socket(room, id)
    ws.onopen = async () => {
      try {
        const offer = await peer.invite(id.slice(0, 12))
        ws.send(await (await cipher).seal('offer/' + id, offer))
      } catch {
        stop()
      }
    }
    ws.onmessage = async (e) => {
      answered = true
      try {
        const answer = await (await cipher).open('answer/' + id, e.data)
        await peer.accept(id.slice(0, 12), answer)
      } catch {
        stop()
      }
    }
    ws.onclose = () => {
      if (!answered) stop()
    }
  } catch {
    stop()
  }
}
