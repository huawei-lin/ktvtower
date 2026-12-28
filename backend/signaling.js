import { count, countApi } from './usage.js'
import { allowRequest } from './traffic.js'
import { feedback } from './services/feedback.js'
import { mediaRequest } from './services/media.js'
import { DurableObject } from 'cloudflare:workers'
import { route, admit, forward, disconnected } from './pairing.js'

// Browsers hide the HTTP status when a WebSocket upgrade fails.
function rejectSocket(code) {
  const [client, server] = Object.values(new WebSocketPair())
  server.accept()
  server.close(code)
  return new Response(null, { status: 101, webSocket: client })
}

// No database or message history. Only routing labels and socket state are needed.
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path === '/api/feedback') return countApi(path, await feedback(request, env))
    if (path.startsWith('/api/')) {
      if (!(await allowRequest(request, env, 'api')))
        return countApi(
          path,
          new Response(null, {
            status: 429,
            headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' },
          })
        )
      return countApi(path, await mediaRequest(request, env))
    }
    const match = route(request)
    if (!match) return new Response(null, { status: 404 })
    if (!(await allowRequest(request, env, 'pair'))) {
      count('pair', 429)
      // Only a phone needs a close code for the retry prompt. A successful
      // upgrade would briefly publish a QR code and reset the host backoff.
      if (match[2] === 'host' || match[2].startsWith('up-'))
        return new Response(null, { status: 429, headers: { 'Retry-After': '60' } })
      return rejectSocket(4429)
    }
    return env.PAIRING.get(env.PAIRING.idFromName(match[1])).fetch(request)
  },
}

export class Pairing extends DurableObject {
  fetch(request) {
    const match = route(request)
    if (!match) return new Response(null, { status: 404 })
    const status = admit(this.ctx, match[2])
    if (status) count('pair', status)
    if (status === 404 && !match[2].startsWith('up-')) return rejectSocket(4404)
    if (status) return new Response(null, { status })
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server, [match[2]])
    if (match[2] === 'host') count('screen', 101)
    return new Response(null, { status: 101, webSocket: client })
  }
  webSocketMessage(socket, message) {
    if (forward(this.ctx, socket, message) === 'paired') count('phone', 101)
  }
  webSocketClose(socket) {
    // Complete the peer's handshake before the next page reconnects.
    socket.close(1000)
    disconnected(this.ctx, socket)
  }
  webSocketError(socket) {
    count('socket_error', 1011)
    if (socket.readyState === 1) socket.close(1011)
    disconnected(this.ctx, socket)
  }
}
