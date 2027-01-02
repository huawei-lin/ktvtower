// Pure-memory cross-tab coordination between phone tabs and homepage tabs in the
// same browser via BroadcastChannel. Never reads or writes localStorage.
export const phoneChannelName = 'ktvtower.phone.v1'

const validPhoneToken = (token) => typeof token === 'string' && /^[a-f0-9]{96}\.x$/.test(token)
const validRoomNumber = (value) => typeof value === 'string' && /^[1-9]\d{5}$/.test(value)

function makeId() {
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID()
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

function openChannel() {
  if (typeof BroadcastChannel !== 'function') return null
  try {
    return new BroadcastChannel(phoneChannelName)
  } catch {
    return null
  }
}

function safeClose(channel) {
  try {
    channel?.close()
  } catch {
    // Ignore close errors on already-closed channels.
  }
}

// Before opening a fresh phone connection for an invite in a new tab, ask any
// live tab in the same browser to hand off its reconnect receipt and UI state.
export function claimPhoneSession(token, timeoutMs = 120) {
  if (!validPhoneToken(token)) return Promise.resolve(null)
  const channel = openChannel()
  if (!channel) return Promise.resolve(null)
  const id = makeId()
  const scope = token.slice(0, 32)
  return new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      safeClose(channel)
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    channel.onmessage = ({ data }) => {
      if (
        data?.type !== 'handoff' ||
        data.id !== id ||
        data.scope !== scope ||
        typeof data.name !== 'string' ||
        !data.name.trim() ||
        typeof data.ticket !== 'string' ||
        !data.ticket
      )
        return
      finish({
        name: data.name,
        ticket: data.ticket,
        page: data.page,
        filter: data.filter,
        collection: data.collection,
        collectionPage: data.collectionPage,
      })
    }
    try {
      channel.postMessage({ type: 'claim', id, scope })
    } catch {
      finish(null)
    }
  })
}

// Connects a live phone tab to the cross-tab channel so it can hand off to a
// newer tab for the same room and report its active room to open homepage tabs.
export function createPhoneTabBridge({ getState, onTakenOver }) {
  const channel = openChannel()
  let closed = false

  function post(message) {
    if (closed || !channel) return
    try {
      channel.postMessage(message)
    } catch {
      // Ignore post errors if the channel closed during teardown.
    }
  }

  function activePayload(id) {
    const s = getState()
    if (!s?.connected || !validPhoneToken(s.token)) return null
    return {
      type: 'activeRoom',
      ...(id ? { id } : {}),
      token: s.token,
      number: validRoomNumber(s.roomNumber) ? s.roomNumber : '',
    }
  }

  if (channel) {
    channel.onmessage = ({ data }) => {
      if (closed || !data || typeof data !== 'object') return
      if (data.type === 'claim' && typeof data.id === 'string' && typeof data.scope === 'string') {
        const s = getState()
        if (!s?.connected || !s.scope || data.scope !== s.scope || !s.ticket || !s.name) return
        post({
          type: 'handoff',
          id: data.id,
          scope: s.scope,
          name: s.name,
          ticket: s.ticket,
          page: s.page,
          filter: s.filter,
          collection: s.collection,
          collectionPage: s.collectionPage,
        })
        onTakenOver?.()
        return
      }
      if (data.type === 'queryRoom' && typeof data.id === 'string') {
        const reply = activePayload(data.id)
        if (reply) post(reply)
      }
    }
  }

  return {
    announceActive() {
      const payload = activePayload()
      if (payload) post(payload)
    },
    announceClosed(scope) {
      if (typeof scope === 'string' && scope) post({ type: 'roomClosed', scope })
    },
    close() {
      if (closed) return
      closed = true
      safeClose(channel)
    },
  }
}

// Homepage watcher: discovers live phone rooms open in sibling tabs and hides
// the resume CTA when that room closes.
export function watchActivePhoneRoom({ onActive, onClosed }) {
  const channel = openChannel()
  let closed = false
  let lastQueryId = ''

  function query() {
    if (closed || !channel) return
    lastQueryId = makeId()
    try {
      channel.postMessage({ type: 'queryRoom', id: lastQueryId })
    } catch {
      // Ignore post errors if the channel is unavailable.
    }
  }

  if (channel) {
    channel.onmessage = ({ data }) => {
      if (closed || !data || typeof data !== 'object') return
      if (data.type === 'activeRoom') {
        if (data.id && data.id !== lastQueryId) return
        if (!validPhoneToken(data.token)) return
        onActive?.({
          token: data.token,
          number: validRoomNumber(data.number) ? data.number : '',
          scope: data.token.slice(0, 32),
        })
        return
      }
      if (data.type === 'roomClosed' && typeof data.scope === 'string' && data.scope) {
        onClosed?.(data.scope)
      }
    }
    query()
  }

  return {
    query,
    close() {
      if (closed) return
      closed = true
      safeClose(channel)
    },
  }
}
