// Local preview uses the production pairing rules with in-memory sockets.
import { WebSocketServer } from 'ws'
import { route, admit, forward, disconnected } from '../backend/pairing.js'

export function localPair(server) {
  const rooms = new Map()
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 65536 })
  server.on('upgrade', (req, socket, head) => {
    const origin = 'http://' + req.headers.host
    const match = route(new Request(new URL(req.url, origin), { headers: req.headers }))
    if (!match || req.headers.origin !== origin) return socket.destroy()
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
