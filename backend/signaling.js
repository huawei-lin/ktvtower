import { allowHost, hostAccess, reserveHost } from './host-access.js'
import {
  clientEvent,
  count,
  countApi,
  recordClose,
  recordProvider,
  recordRoom,
  recordSession,
} from './usage.js'
import { allowRequest } from './traffic.js'
import { feedback } from './services/feedback.js'
import { mediaRequest } from './services/media.js'
import { pruneCatalog } from './services/catalog.js'
import { DurableObject } from 'cloudflare:workers'
import {
  attachHost,
  route,
  admit,
  forward,
  disconnected,
  occupancy,
  sessionSummary,
} from './pairing.js'

// Browsers hide the HTTP status when a WebSocket upgrade fails.
function rejectSocket(code) {
  const [client, server] = Object.values(new WebSocketPair())
  server.accept()
  server.close(code)
  return new Response(null, { status: 101, webSocket: client })
}

const roleKind = (role) => (role === 'host' ? 'host' : role.startsWith('up-') ? 'relay' : 'guest')

// No database or message history. Only routing labels and socket state are needed.
export default {
  async scheduled(_controller, env) {
    await pruneCatalog(env, (outcome, items, ms) => recordProvider(env, outcome, items, ms, 'XX'))
  },
  async fetch(request, env, ctx) {
    const started = Date.now()
    const path = new URL(request.url).pathname
    const country = request.cf?.country
    if (path === '/api/feedback')
      return countApi(path, await feedback(request, env), env, country, Date.now() - started)
    if (path.startsWith('/api/')) {
      if (!(await allowRequest(request, env, 'api')))
        return countApi(
          path,
          new Response(null, {
            status: 429,
            headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' },
          }),
          env,
          country,
          Date.now() - started
        )
      if (path === '/api/host-access')
        return countApi(path, await hostAccess(request, env), env, country, Date.now() - started)
      if (path === '/api/event') {
        const response = await clientEvent(request, env)
        if (response.status >= 400) countApi(path, response, env, country, Date.now() - started)
        return response
      }
      return countApi(
        path,
        await mediaRequest(request, env, ctx),
        env,
        country,
        Date.now() - started
      )
    }
    const match = route(request)
    if (!match) return new Response(null, { status: 404 })
    if (!(await allowRequest(request, env, 'pair'))) {
      count('pair', 429, env, country, 'rate_limit', Date.now() - started)
      // Only a phone needs a close code for the retry prompt. A successful
      // upgrade would briefly publish a QR code and reset the host backoff.
      if (match[2] === 'host' || match[2].startsWith('up-'))
        return new Response(null, { status: 429, headers: { 'Retry-After': '60' } })
      return rejectSocket(4429)
    }
    if (match[2] === 'host' && !(await allowHost(request, env, match[1]))) {
      count('pair', 403, env, country, 'host')
      return new Response(null, { status: 403 })
    }
    return env.PAIRING.get(env.PAIRING.idFromName(match[1])).fetch(request)
  },
}

export class Pairing extends DurableObject {
  recordLive() {
    recordRoom(this.env, this.ctx.id.toString(), occupancy(this.ctx), this.country)
  }

  // Only internal RPC on the separate host-limit namespace uses storage.
  reserveHost(hasToken) {
    return reserveHost(this.ctx.storage, hasToken)
  }

  async alarm() {
    await this.ctx.storage.transaction(async (tx) => {
      if (!(await tx.getAlarm())) await tx.delete('starts')
    })
  }

  fetch(request) {
    const match = route(request)
    if (!match) return new Response(null, { status: 404 })
    const country = request.cf?.country
    const role = match[2]
    if (role === 'host' && country) this.country = country
    const status = admit(this.ctx, role)
    if (status) count('pair', status, this.env, country, roleKind(role))
    if (status === 404 && !role.startsWith('up-')) return rejectSocket(4404)
    if (status) return new Response(null, { status })
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server, [role])
    if (role === 'host') {
      attachHost(server)
      count('screen', 101, this.env, country, 'host')
      this.recordLive()
    }
    return new Response(null, { status: 101, webSocket: client })
  }
  webSocketMessage(socket, message) {
    const event = forward(this.ctx, socket, message)
    if (event === 'paired') {
      count('phone', 101, this.env, this.country, 'guest')
      this.recordLive()
    } else if (event === 'heartbeat') {
      this.recordLive()
    }
  }
  webSocketClose(socket, code) {
    const [role] = this.ctx.getTags(socket)
    const summary = sessionSummary(this.ctx, socket)
    recordClose(
      this.env,
      role ? roleKind(role) : 'guest',
      Number.isInteger(code) ? code : 1000,
      this.country,
      summary.durationMs
    )
    if (summary.session)
      recordSession(this.env, summary.session.role, summary.session, this.country)
    // Complete the peer's handshake before the next page reconnects.
    socket.close(1000)
    disconnected(this.ctx, socket)
    this.recordLive()
  }
  webSocketError(socket) {
    const [role] = this.ctx.getTags(socket)
    const summary = sessionSummary(this.ctx, socket)
    count('socket_error', 1011, this.env, this.country, role ? roleKind(role) : '')
    if (summary.session)
      recordSession(this.env, summary.session.role, summary.session, this.country)
    if (socket.readyState === 1) socket.close(1011)
    disconnected(this.ctx, socket)
    this.recordLive()
  }
}
