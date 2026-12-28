import { phonePacketChars, screenPacketChars } from '../../shared/limits.js'
import { box } from '../../shared/sealed.js'

// One fresh key per connection, delivered in the encrypted invitation response.
// Serialize async crypto so commands stay ordered, including simultaneous taps.
export function relay(ws, key, host, callbacks) {
  const cipher = box(key)
  const outbound = host ? 'screen' : 'phone'
  const inbound = host ? 'phone' : 'screen'
  let sent = 0,
    received = 0,
    waiting = 0,
    writing = 0
  let ready = false,
    ended = false
  let read = Promise.resolve(),
    write = Promise.resolve()
  const deadline = setTimeout(stop, 12000)
  function stop() {
    if (ended) return
    ended = true
    clearTimeout(deadline)
    ws.close()
    callbacks.closed()
  }
  function send(msg) {
    if (ended || ws.readyState !== 1) return false
    if (++writing > 96 || ws.bufferedAmount > 512000) {
      stop()
      return false
    }
    const payload = JSON.stringify(msg)
    const label = outbound + '/' + sent++
    write = write
      .then(async () => {
        if (ended) return
        const packet = await (await cipher).seal(label, payload)
        if (!ended) ws.send(packet)
        writing--
      })
      .catch(stop)
    return true
  }
  ws.onmessage = ({ data }) => {
    if (
      ended ||
      ++waiting > 96 ||
      typeof data !== 'string' ||
      data.length > (host ? phonePacketChars : screenPacketChars)
    )
      return stop()
    const label = inbound + '/' + received++
    read = read
      .then(async () => {
        const msg = JSON.parse(await (await cipher).open(label, data))
        waiting--
        if (ended) return
        if (!ready) {
          if (msg !== 'ready') return stop()
          ready = true
          clearTimeout(deadline)
          if (host) send('ready')
          callbacks.opened()
        } else if (msg && typeof msg === 'object') callbacks.received(msg)
      })
      .catch(stop)
  }
  ws.onclose = ws.onerror = stop
  if (!host) send('ready')
  return { send, stop }
}
