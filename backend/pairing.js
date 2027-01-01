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

const HEARTBEAT_REPORT_MS = 60 * 1000

// Closing sockets may still be returned by the Durable Object during a reload.
const open = (socket) => socket.readyState === 1
const findOpen = (ctx, tag) => ctx.getWebSockets(tag).find(open)
const active = (socket) => socket?.deserializeAttachment()?.paired === true
const close = (socket, code = 1000) => {
  if (socket?.readyState === 1) socket.close(code)
}
const readMeta = (socket) => {
  const value = socket?.deserializeAttachment?.()
  return value && typeof value === 'object' ? value : null
}

export function attachHost(socket, now = Date.now()) {
  socket.serializeAttachment({ openedAt: now, peakPhones: 0, totalPhones: 0, messages: 0 })
}

export function admit(ctx, role, now = Date.now()) {
  const socket = (tag) => findOpen(ctx, tag)
  if (role !== 'host' && !socket('host')) return 404
  if (role.startsWith('up-') && socket(role.slice(3))?.deserializeAttachment() !== true) return 404
  // Allow a few one-shot handshakes to receive an invitation check or
  // encrypted full-room response even when all data paths are in use.
  const sockets = ctx.getWebSockets().filter(open)
  const existing = socket(role)
  if (existing) {
    if (role !== 'host') return 409
    const meta = readMeta(existing)
    if (!meta) return 409
    const evictZombie = () => {
      close(existing, 1001)
      // Release unpaired pending guests that were waiting on the dead host.
      for (const other of ctx.getWebSockets())
        if (other !== existing && open(other) && !active(other)) close(other)
    }
    if (meta.probeAt && now - meta.probeAt >= 2000) {
      evictZombie()
    } else if (!meta.probeAt && (!meta.aliveAt || now - meta.aliveAt >= 3000)) {
      try {
        existing.send('probe')
        meta.probeAt = now
        existing.serializeAttachment(meta)
        return 409
      } catch {
        evictZombie()
      }
    } else {
      return 409
    }
  }
  if (role.startsWith('up-')) {
    if (sockets.filter((s) => ctx.getTags(s)[0].startsWith('up-')).length >= phoneLimit) return 409
  } else if (role !== 'host') {
    const guests = sockets.filter((s) => /^[a-f0-9]{24}$/.test(ctx.getTags(s)[0]))
    if (guests.length >= phoneLimit + 8) return 409
  }
  return 0
}

export function forward(ctx, socket, message, now = Date.now()) {
  const [role] = ctx.getTags(socket)
  if (!open(socket)) return
  const find = (tag) => findOpen(ctx, tag)
  if (typeof message !== 'string' || !message.length) return close(socket, 1008)
  // Each encrypted connection has its own two sockets. They outlive invite rotation.
  if (active(socket)) {
    const up = role.startsWith('up-')
    if (message.length > (up ? screenPacketChars : phonePacketChars)) return close(socket, 1009)
    const meta = socket.deserializeAttachment()
    const second = Math.floor(now / 1000)
    if (second !== meta.second) Object.assign(meta, { second, count: 0 })
    if (++meta.count > (up ? screenMessagesPerSecond : phoneMessagesPerSecond))
      return close(socket, 1008)
    meta.total = (meta.total || 0) + 1
    socket.serializeAttachment(meta)
    const target = find(up ? role.slice(3) : 'up-' + role)
    if (!active(target) || target.readyState !== 1) return close(socket)
    target.send(message)
    return
  }
  if (message.length > phonePacketChars) return close(socket, 1009)
  if (role === 'host') {
    if (message === 'ping') {
      socket.send('pong')
      const meta = readMeta(socket)
      if (meta && (!meta.heartbeatAt || now - meta.heartbeatAt >= HEARTBEAT_REPORT_MS)) {
        meta.heartbeatAt = now
        socket.serializeAttachment(meta)
        return 'heartbeat'
      }
      return
    }
    // Both new ('alive') and pre-rollout ('probe' echo) live hosts prove liveness.
    if (message === 'alive' || message === 'probe') {
      const meta = readMeta(socket)
      if (meta) {
        delete meta.probeAt
        meta.aliveAt = now
        socket.serializeAttachment(meta)
      }
      return
    }
    const relay = message.startsWith('+')
    const packet = relay ? message.slice(1) : message
    const id = packet.slice(0, 24)
    if (!/^[a-f0-9]{24}$/.test(id)) return close(socket, 1008)
    const guest = find(id)
    if (guest?.deserializeAttachment() !== true || guest.readyState !== 1) {
      if (relay) {
        const up = find('up-' + id)
        if (up && !active(up)) close(up)
      }
      return
    }
    if (relay) {
      // Only a host response can promote a one-shot invitation to a data path.
      const up = find('up-' + id)
      if (!up || up.readyState !== 1 || active(up)) return close(guest)
      for (const side of [up, guest])
        side.serializeAttachment({ paired: true, count: 0, openedAt: now, total: 0 })
      const hostMeta = readMeta(socket)
      if (hostMeta && Number.isFinite(hostMeta.openedAt)) {
        const phones = occupancy(ctx).phones
        hostMeta.totalPhones = (hostMeta.totalPhones || 0) + 1
        hostMeta.peakPhones = Math.max(hostMeta.peakPhones || 0, phones)
        socket.serializeAttachment(hostMeta)
      }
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

export function occupancy(ctx, now = Date.now()) {
  const sockets = ctx.getWebSockets().filter(open)
  const host = sockets.find((s) => ctx.getTags(s)[0] === 'host')
  const screens = host ? 1 : 0
  const phones = sockets.filter((s) => ctx.getTags(s)[0].startsWith('up-') && active(s)).length
  const meta = readMeta(host)
  const durationMs =
    meta && Number.isFinite(meta.openedAt) ? Math.max(0, Math.round(now - meta.openedAt)) : 0
  let messages = meta?.messages || 0
  for (const other of sockets) {
    if (other === host || !active(other)) continue
    const peer = readMeta(other)
    if (peer && !peer.counted) messages += peer.total || 0
  }
  const peakPhones = Math.max(meta?.peakPhones || 0, phones)
  const totalPhones = Math.max(meta?.totalPhones || 0, phones)
  return { screens, phones, durationMs, peakPhones, totalPhones, messages }
}

export function sessionSummary(ctx, socket, now = Date.now()) {
  const [role] = ctx.getTags(socket)
  const meta = readMeta(socket)
  const durationMs =
    meta && Number.isFinite(meta.openedAt) ? Math.max(0, Math.round(now - meta.openedAt)) : 0
  if (!role || !meta || !Number.isFinite(meta.openedAt)) return { durationMs, session: null }
  if (role === 'host') {
    if (ctx.getWebSockets('host').some((s) => s !== socket && open(s)))
      return { durationMs, session: null }
    let messages = meta.messages || 0
    for (const other of ctx.getWebSockets()) {
      if (other === socket || !open(other) || !active(other)) continue
      const peer = readMeta(other)
      if (peer && !peer.counted) messages += peer.total || 0
    }
    return {
      durationMs,
      session: {
        role: 'host',
        durationMs,
        peakPhones: meta.peakPhones || 0,
        totalPhones: meta.totalPhones || 0,
        messages,
      },
    }
  }
  if (!active(socket)) return { durationMs, session: null }
  const host = findOpen(ctx, 'host')
  const hostMeta = readMeta(host)
  const addToHost = (delta) => {
    if (delta > 0 && host && hostMeta && Number.isFinite(hostMeta.openedAt)) {
      hostMeta.messages = (hostMeta.messages || 0) + delta
      host.serializeAttachment(hostMeta)
    }
  }
  const own = meta.counted ? 0 : meta.total || 0
  if (!role.startsWith('up-')) {
    addToHost(own)
    const relay = findOpen(ctx, 'up-' + role)
    const relayMeta = readMeta(relay)
    if (relay && relayMeta && relayMeta.paired === true) {
      relayMeta.partnerTotal = (relayMeta.partnerTotal || 0) + (meta.total || 0)
      relay.serializeAttachment(relayMeta)
    }
    return { durationMs, session: null }
  }
  const guest = findOpen(ctx, role.slice(3))
  const guestMeta = readMeta(guest)
  let partner = meta.partnerTotal || 0
  if (guest && guestMeta && guestMeta.paired === true && !guestMeta.counted) {
    partner += guestMeta.total || 0
    guestMeta.counted = true
    guest.serializeAttachment(guestMeta)
    addToHost(guestMeta.total || 0)
  }
  addToHost(own)
  return {
    durationMs,
    session: {
      role: 'phone',
      durationMs,
      peakPhones: 1,
      totalPhones: 1,
      messages: (meta.total || 0) + partner,
    },
  }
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
  } else if (!role.startsWith('up-')) {
    // Release an unpaired relay socket immediately if the guest dropped mid-handshake.
    for (const other of ctx.getWebSockets('up-' + role)) if (!active(other)) close(other)
  }
}
