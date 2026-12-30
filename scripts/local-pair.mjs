// Local preview and self-hosted Node server pairing using production room rules.
import { WebSocketServer } from 'ws'
import { route, admit, forward, disconnected } from '../backend/pairing.js'

function parseOrigin(raw) {
  if (!raw || typeof raw !== 'string') return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.origin
  } catch {
    return null
  }
}

export function localPair(server, options = {}) {
  const rooms = new Map()
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 65536 })
  const resolvePublicOrigin = () =>
    parseOrigin(
      typeof options.getPublicOrigin === 'function'
        ? options.getPublicOrigin()
        : options.publicOrigin
    )
  server.on('upgrade', (req, socket, head) => {
    const localOrigin = 'http://' + req.headers.host
    const publicOrigin = resolvePublicOrigin()
    const requestOrigin = req.headers.origin
    const origin =
      requestOrigin === localOrigin
        ? localOrigin
        : publicOrigin && requestOrigin === publicOrigin
          ? publicOrigin
          : null
    if (!origin) return socket.destroy()
    const match = route(new Request(new URL(req.url, origin), { headers: req.headers }))
    if (!match) return socket.destroy()
    const [, room, role] = match
    const peers = rooms.get(room) || new Map()
    const ctx = {
      getWebSockets: (tag) => (tag ? [peers.get(tag)].filter(Boolean) : [...peers.values()]),
      getTags: (peer) => [peer.role],
    }
    const status = admit(ctx, role)
    if (status === 404) return sockets.handleUpgrade(req, socket, head, (ws) => ws.close(4404))
    if (status) return socket.destroy()
    sockets.handleUpgrade(req, socket, head, (ws) => {
      rooms.set(room, peers)
      peers.set(role, ws)
      ws.role = role
      let data
      ws.serializeAttachment = (value) => {
        data = value
      }
      ws.deserializeAttachment = () => data
      ws.on('message', (msg, binary) => forward(ctx, ws, binary ? null : msg.toString()))
      ws.on('error', () => ws.terminate())
      ws.on('close', () => {
        if (peers.get(role) === ws) peers.delete(role)
        disconnected(ctx, ws)
        if (!peers.size) rooms.delete(room)
      })
    })
  })
  return server
}
