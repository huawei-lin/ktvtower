// This Worker sees random routing IDs and encrypted messages only.
// The Durable Object owns live sockets. No database, timers or message history.
import { DurableObject } from 'cloudflare:workers'

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    const match = /^\/pair\/([a-f0-9]{32})\/(host|[a-f0-9]{24})$/.exec(url.pathname)
    if (!match || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response(null, { status: 404 })
    if (request.headers.get('Origin') !== url.origin) return new Response(null, { status: 403 })
    return env.PAIRING.get(env.PAIRING.idFromName(match[1])).fetch(request)
  },
}

export class Pairing extends DurableObject {
  fetch(request) {
    const role = new URL(request.url).pathname.split('/').pop()
    if (role !== 'host' && !this.ctx.getWebSockets('host').length)
      return new Response(null, { status: 404 })
    if (this.ctx.getWebSockets(role).length || this.ctx.getWebSockets().length >= 25)
      return new Response(null, { status: 409 })
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server, [role])
    return new Response(null, { status: 101, webSocket: client })
  }
  webSocketMessage(socket, message) {
    if (typeof message !== 'string' || message.length > 10000)
      return socket.close(1008, 'Invalid packet')
    const [role] = this.ctx.getTags(socket)
    if (role === 'host') {
      const target = message.slice(0, 24)
      if (!/^[a-f0-9]{24}$/.test(target)) return
      for (const guest of this.ctx.getWebSockets(target)) {
        guest.send(message.slice(24))
        guest.close(1000, 'Complete')
      }
    } else {
      // One encrypted offer per connection. Keep only a boolean until close.
      if (socket.deserializeAttachment()) return socket.close(1008, 'Already sent')
      socket.serializeAttachment(true)
      const [host] = this.ctx.getWebSockets('host')
      if (!host) return socket.close(1000, 'Gone')
      host.send(role + message)
    }
  }
  webSocketClose(socket, code, reason) {
    if (this.ctx.getTags(socket)[0] === 'host') {
      for (const other of this.ctx.getWebSockets()) if (other !== socket) other.close(1000, 'Gone')
    }
    socket.close(1000)
  }
}
