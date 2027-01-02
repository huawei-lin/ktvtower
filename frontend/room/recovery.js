import { displayName } from '../../shared/name.js'
import { lifetime } from '../session.js'

// Only a display preference crosses tabs and rooms. It never proves membership.
const nicknameKey = 'ktvtower.nickname.v1'

// One entry per tab, scoped to the latest invitation. Neither the guest link
// nor any administrator permission is stored. Storage can be unavailable.
export function phoneMemory(token) {
  const key = 'ktvtower.guest.v1'
  let scope = token.slice(0, 32),
    entry
  try {
    const saved = JSON.parse(sessionStorage.getItem(key))
    if (saved?.scope === scope && saved.until > Date.now() && displayName(saved.name)) entry = saved
  } catch {}
  let page = ['library', 'recommend', 'queue', 'history', 'lyrics'].includes(entry?.page)
    ? entry.page
    : 'library'
  let filter = ['all', 'original', 'karaoke', 'mv', 'lyrics'].includes(entry?.filter)
    ? entry.filter
    : 'all'
  let collection = typeof entry?.collection === 'string' ? entry.collection : ''
  let collectionPage =
    Number.isSafeInteger(entry?.collectionPage) && entry.collectionPage > 0
      ? entry.collectionPage
      : 0
  function save() {
    try {
      if (entry)
        sessionStorage.setItem(
          key,
          JSON.stringify({ ...entry, page, filter, collection, collectionPage })
        )
      else sessionStorage.removeItem(key)
    } catch {}
  }
  return {
    get page() {
      return page
    },
    get filter() {
      return filter
    },
    get collection() {
      return collection
    },
    get collectionPage() {
      return collectionPage
    },
    set collectionPage(value) {
      if (collectionPage === value) return
      collectionPage = value
      if (entry) save()
    },
    set collection(value) {
      if (collection === value) return
      collection = value
      collectionPage = 0
      if (entry) save()
    },
    visit(next, mode = 'all') {
      page = next
      filter = mode
      if (entry) save()
    },
    get previous() {
      return entry
    },
    get preferredName() {
      try {
        return displayName(localStorage.getItem(nicknameKey))
      } catch {
        return ''
      }
    },
    remember(name, ticket, restoring = false) {
      const accepted = displayName(name)
      if (!accepted) return
      entry = { scope, name: accepted, ticket, until: Date.now() + lifetime }
      save()
      try {
        // Reconnecting an old tab must not overwrite a newer deliberate rename.
        if (!restoring || !this.preferredName) localStorage.setItem(nicknameKey, accepted)
      } catch {}
    },
    restore(handoff) {
      const accepted = displayName(handoff?.name)
      if (!accepted || typeof handoff?.ticket !== 'string' || !handoff.ticket) return false
      if (['library', 'recommend', 'queue', 'history', 'lyrics'].includes(handoff.page))
        page = handoff.page
      if (['all', 'original', 'karaoke', 'mv', 'lyrics'].includes(handoff.filter))
        filter = handoff.filter
      collection = typeof handoff.collection === 'string' ? handoff.collection : ''
      collectionPage =
        Number.isSafeInteger(handoff.collectionPage) && handoff.collectionPage > 0
          ? handoff.collectionPage
          : 0
      entry = { scope, name: accepted, ticket: handoff.ticket, until: Date.now() + lifetime }
      save()
      return true
    },
    rotate(token) {
      scope = token.slice(0, 32)
      if (entry) {
        entry.scope = scope
        save()
      }
    },
    clear() {
      entry = null
      save()
    },
  }
}

// On resume, give a suspended transport time to respond before replacing it.
// Heartbeats never go to the queue worker and never extend the room lifetime.
export function monitorConnection(current, recover, expectingProgress = () => true) {
  let deadline,
    lastSeen = 0
  function alive() {
    clearTimeout(deadline)
    deadline = undefined
    lastSeen = Date.now()
  }
  function probe() {
    const peer = current()
    if (!peer || document.hidden || !navigator.onLine || deadline) return
    deadline = setTimeout(() => {
      deadline = undefined
      if (peer === current() && !document.hidden) peer.stop()
    }, 10000)
    if (!peer.send({ op: 'ping' })) peer.stop()
  }
  function wake() {
    if (document.hidden) return
    alive()
    if (current()) probe()
    else recover()
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? alive() : wake()))
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) wake()
  })
  window.addEventListener('online', wake)
  navigator.connection?.addEventListener('change', wake)
  // An idle socket needs no traffic. Recheck on the next interaction or
  // when a stream that should be advancing has gone silent.
  function checkSilence() {
    if (Date.now() - lastSeen >= 15000) probe()
  }
  document.addEventListener('click', checkSilence, true)
  document.addEventListener('keydown', checkSilence, true)
  setInterval(() => {
    if (expectingProgress()) checkSilence()
  }, 5000)
  return alive
}
