import { random } from '../shared/sealed.js'

const storageKey = 'ktvtower.host.v1'
const phoneInviteKey = 'ktvtower.phone-invite.v1'
export const lifetime = 60 * 60 * 1000
const validPhoneToken = (token) => typeof token === 'string' && /^[a-f0-9]{96}\.x$/.test(token)

export function clearPhoneInvite() {
  try {
    sessionStorage.removeItem(phoneInviteKey)
  } catch {
    // Storage may be disabled by the browser.
  }
}

export function rememberPhoneInvite(token, roomNumber = '') {
  if (!validPhoneToken(token)) return
  const number = /^[1-9]\d{5}$/.test(roomNumber) ? roomNumber : ''
  try {
    sessionStorage.setItem(
      phoneInviteKey,
      JSON.stringify({ token, number, until: Date.now() + lifetime })
    )
  } catch {
    // Storage may be disabled by the browser.
  }
}

export function savedPhoneInvite() {
  try {
    const raw = sessionStorage.getItem(phoneInviteKey)
    if (!raw) return null
    const saved = JSON.parse(raw)
    if (
      validPhoneToken(saved?.token) &&
      Number.isFinite(saved.until) &&
      saved.until > Date.now() &&
      saved.until <= Date.now() + lifetime
    )
      return {
        token: saved.token,
        number: /^[1-9]\d{5}$/.test(saved.number) ? saved.number : '',
      }
  } catch {
    // Failed reads and invalid snapshots must not prevent opening the site.
  }
  clearPhoneInvite()
  return null
}

export function forget() {
  try {
    localStorage.removeItem(storageKey)
  } catch {
    // Storage may be disabled by the browser.
  }
}

export function remembered() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey))
    if (!saved) return null
    if (
      /^[1-9]\d{5}$/.test(saved.number) &&
      /^[a-f0-9]{96}$/.test(saved.token) &&
      Number.isFinite(saved.expires) &&
      saved.expires > Date.now() &&
      saved.expires <= Date.now() + lifetime
    )
      return saved
  } catch {
    // Failed reads and invalid snapshots must not prevent opening the site.
  }
  forget()
  return null
}

export function hostSession(saved, token = random(48)) {
  const data = saved || {
    number: String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000)),
    token,
    expires: Date.now() + lifetime,
  }
  // Never silently broaden access for an invitation previously restricted to LAN.
  if (data.localOnly) data.token = token
  delete data.localOnly
  delete data.offline
  let enabled = !!navigator.locks
  function save() {
    if (!enabled) return
    if (Date.now() >= data.expires) {
      enabled = false
      forget()
      return
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(data))
    } catch {
      enabled = false
      forget()
    }
  }
  save()
  return {
    data,
    save,
    // Only a real user action can extend the lease. A stale tab cannot revive it.
    touch() {
      const now = Date.now()
      if (now >= data.expires) return false
      data.expires = now + lifetime
      save()
      return true
    },
    end() {
      enabled = false
      forget()
    },
    rotate(next = random(48)) {
      data.token = next
      save()
    },
    capture({ current, queue, history, sharedControls, tracks }, position) {
      // Never restore guest permissions or old data channel identities.
      const entry = ({ id, name }) => ({ id, name })
      data.playlist = {
        media: tracks.filter((track) => track.provider).map(({ id, title }) => ({ id, title })),
        current: current ? entry(current) : null,
        queue: queue.map(entry),
        history: history.map(entry),
        sharedControls,
        position,
      }
      save()
    },
  }
}

// A page that didn't win the lock cannot open a second host socket or save over the room.
export function claimHost(onReady, onBusy) {
  if (!navigator.locks) return onReady()
  return navigator.locks.request('ktvtower-host', { ifAvailable: true }, async (lock) => {
    if (!lock) return onBusy()
    if ((await onReady()) === false) return
    return new Promise((resolve) => window.addEventListener('pagehide', resolve, { once: true }))
  })
}
