import {
  phoneLimit,
  phonePacketChars,
  screenPacketChars,
  phoneMessagesPerSecond,
  screenMessagesPerSecond,
} from '../shared/limits.js'

// A room's public route is a 128-bit random value, unrelated to its display number.
export function route(request) {
  const url = new URL(request.url)
  if (
    request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
    request.headers.get('Origin') !== url.origin
  )
    return null
  return /^\/pair\/([a-f0-9]{32})\/(host|(?:up-)?[a-f0-9]{24})$/.exec(url.pathname)
}

// Closing sockets may still be returned by the Durable Object during a reload.
const open = (socket) => socket.readyState === 1
const findOpen = (ctx, tag) => ctx.getWebSockets(tag).find(open)
const active = (socket) => socket?.deserializeAttachment()?.paired === true
const close = (socket, code = 1000) => {
  if (socket?.readyState === 1) socket.close(code)
}
export function admit(ctx, role) {
  const socket = (tag) => findOpen(ctx, tag)
  if (role !== 'host' && !socket('host')) return 404
  if (role.startsWith('up-') && socket(role.slice(3))?.deserializeAttachment() !== true) return 404
  // Allow a few one-shot handshakes to receive an invitation check or
  // encrypted full-room response even when all data paths are in use.
  const sockets = ctx.getWebSockets().filter(open)
  if (socket(role)) return 409
  if (role.startsWith('up-')) {
    if (sockets.filter((s) => ctx.getTags(s)[0].startsWith('up-')).length >= phoneLimit) return 409
  } else if (role !== 'host') {
    const guests = sockets.filter((s) => /^[a-f0-9]{24}$/.test(ctx.getTags(s)[0]))
    if (guests.length >= phoneLimit + 8) return 409
  }
  return 0
}

export function forward(ctx, socket, message) {
  const [role] = ctx.getTags(socket)
  if (!open(socket)) return
  const find = (tag) => findOpen(ctx, tag)
  if (typeof message !== 'string' || !message.length) return close(socket, 1008)
  // Each encrypted connection has its own two sockets. They outlive invite rotation.
  if (active(socket)) {
    const up = role.startsWith('up-')
    if (message.length > (up ? screenPacketChars : phonePacketChars)) return close(socket, 1009)
    const meta = socket.deserializeAttachment()
    const second = Math.floor(Date.now() / 1000)
    if (second !== meta.second) Object.assign(meta, { second, count: 0 })
    if (++meta.count > (up ? screenMessagesPerSecond : phoneMessagesPerSecond))
      return close(socket, 1008)
    socket.serializeAttachment(meta)
    const target = find(up ? role.slice(3) : 'up-' + role)
    if (!active(target) || target.readyState !== 1) return close(socket)
    target.send(message)
    return
  }
  if (message.length > phonePacketChars) return close(socket, 1009)
  if (role === 'host') {
    if (message === 'ping') return socket.send('pong')
    const relay = message.startsWith('+')
    const packet = relay ? message.slice(1) : message
    const id = packet.slice(0, 24)
    if (!/^[a-f0-9]{24}$/.test(id)) return close(socket, 1008)
    const guest = find(id)
    if (guest?.deserializeAttachment() !== true || guest.readyState !== 1) return
    if (relay) {
      // Only a host response can promote a one-shot invitation to a data path.
      const up = find('up-' + id)
      if (!up || up.readyState !== 1 || active(up)) return close(guest)
      for (const side of [up, guest]) side.serializeAttachment({ paired: true, count: 0 })
    }
    guest.send(packet.slice(24))
    if (relay) return 'paired'
    return close(guest)
  }
  if (role.startsWith('up-') || socket.deserializeAttachment()) return close(socket, 1008)
  const host = find('host')
  if (host?.readyState !== 1) return close(socket)
  socket.serializeAttachment(true)
  host.send(role + message)
}

export function occupancy(ctx) {
  const sockets = ctx.getWebSockets().filter(open)
  const screens = sockets.some((s) => ctx.getTags(s)[0] === 'host') ? 1 : 0
  const phones = sockets.filter((s) => ctx.getTags(s)[0].startsWith('up-') && active(s)).length
  return { screens, phones }
}

export function disconnected(ctx, socket) {
  const [role] = ctx.getTags(socket)
  // A delayed close from a previous generation must not affect a new connection.
  if (ctx.getWebSockets(role).some((s) => s !== socket && open(s))) return
  if (role === 'host') {
    for (const other of ctx.getWebSockets()) if (other !== socket && !active(other)) close(other)
  } else if (active(socket)) {
    const target = role.startsWith('up-') ? role.slice(3) : 'up-' + role
    for (const other of ctx.getWebSockets(target)) close(other)
  }
}
