import { feedback } from './services/feedback.js'
import { mediaRequest } from './services/media.js'
import { DurableObject } from 'cloudflare:workers'
import { route, admit, forward, disconnected } from './pairing.js'

// No database or message history. Only routing labels and socket state are needed.
export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path === '/api/feedback') return feedback(request, env)
    if (path.startsWith('/api/')) return mediaRequest(request, env)
    const match = route(request)
    if (!match) return new Response(null, { status: 404 })
    return env.PAIRING.get(env.PAIRING.idFromName(match[1])).fetch(request)
  },
}

export class Pairing extends DurableObject {
  fetch(request) {
    const match = route(request)
    if (!match) return new Response(null, { status: 404 })
    const status = admit(this.ctx, match[2])
    // Browsers hide failed upgrade status codes. Distinguish a missing host
    // from a network error without exposing a room-number lookup endpoint.
    if (status === 404 && !match[2].startsWith('up-')) {
      const [client, server] = Object.values(new WebSocketPair())
      server.accept()
      server.close(4404)
      return new Response(null, { status: 101, webSocket: client })
    }
    if (status) return new Response(null, { status })
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server, [match[2]])
    return new Response(null, { status: 101, webSocket: client })
  }
  webSocketMessage(socket, message) {
    forward(this.ctx, socket, message)
  }
  webSocketClose(socket) {
    // Complete the peer's handshake before the next page reconnects.
    socket.close(1000)
    disconnected(this.ctx, socket)
  }
  webSocketError(socket) {
    if (socket.readyState === 1) socket.close(1011)
    disconnected(this.ctx, socket)
  }
}
