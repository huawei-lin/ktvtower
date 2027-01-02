import { routes, invitationUrl } from './routes.js'
import { home } from './home/home.js'
import { homeCopy, pageLang } from './home/copy.js'
import { remembered, forget, savedPhoneInvite } from './session.js'
import { watchActivePhoneRoom } from './room/cross-tab.js'
import { updates } from './updates.js'
import { $ } from './ui.js'

const t = () => homeCopy[pageLang()]
const invitation = () => location.hash.startsWith('#r=')
// A phone restores the selected tab, not a document offset from the old list.
if (invitation()) history.scrollRestoration = 'manual'
// Feature and UA checks keep narrow desktop windows usable, allow tablets
// (e.g. iPad mini) and unfolded foldables (>= 600px short edge), and exclude
// small phone screens even in landscape. This UI distinction is not an identity boundary.
const touchDevice =
  navigator.userAgentData?.mobile ||
  /Android|iPhone|iPad|iPod|Mobile|Windows Phone|Tablet/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const smallPhone = () => touchDevice && Math.min(window.innerWidth, window.innerHeight) < 600
function syncCreateHint() {
  if (room) return
  const hint = $('homeHint')
  if (smallPhone()) {
    $('createRoom').setAttribute('aria-describedby', 'homeHint')
    hint.setAttribute('role', 'status')
    hint.textContent = t().mobileHint
    hint.classList.add('phoneHint')
  } else if (hint.classList.contains('phoneHint')) {
    $('createRoom').removeAttribute('aria-describedby')
    hint.removeAttribute('role')
    hint.classList.remove('phoneHint')
    hint.textContent = t().homeHint
  }
}
let room,
  loading = false,
  phoneWatcher
syncCreateHint()
window.addEventListener('resize', syncCreateHint)
async function enter() {
  if (loading || room) return
  if (smallPhone() && !invitation()) {
    const hint = $('homeHint')
    const title = document.createElement('strong')
    title.textContent = t().mobileCreateHint
    hint.replaceChildren(title, t().mobileHint)
    hint.scrollIntoView({ block: 'nearest' })
    return
  }
  loading = true
  $('createRoom').disabled = true
  try {
    room = await import('./room/app.js')
  } catch {
    $('home').hidden = false
    home(() => location.reload())
    $('createRoom').textContent = t().loadErrorButton
    $('homeHint').textContent = t().loadErrorHint
    return
  } finally {
    loading = false
    $('createRoom').disabled = false
  }
  phoneWatcher?.close()
  phoneWatcher = null
  room.launch()
}

if (history.state?.ended && !invitation()) {
  history.replaceState(null, '', location.href)
  forget()
}
if (invitation() || (!smallPhone() && navigator.locks && remembered())) {
  $('home').hidden = true
  enter()
} else {
  const path = location.pathname === routes.english + '/' ? routes.english : t().path
  if (location.pathname !== path) history.replaceState(null, '', path)
  const resumeBtn = $('resumePhoneRoom')
  const numEl = $('resumeRoomNumber')
  const localPhone = savedPhoneInvite()
  let shownPhone = localPhone
    ? { ...localPhone, scope: localPhone.token.slice(0, 32), crossTab: false }
    : null
  function renderResumePhone(info) {
    if (!resumeBtn) return
    resumeBtn.hidden = !info
    resumeBtn.parentElement?.classList.toggle('hasResume', !!info)
    if (numEl) {
      numEl.textContent = info?.number ? ' · ' + info.number : ''
      numEl.hidden = !info?.number
    }
    resumeBtn.onclick = info
      ? () => {
          location.href = invitationUrl(info.token)
        }
      : null
  }
  renderResumePhone(shownPhone)
  phoneWatcher = watchActivePhoneRoom({
    onActive(active) {
      if (room) return
      shownPhone = { ...active, crossTab: true }
      renderResumePhone(shownPhone)
    },
    onClosed(scope) {
      if (room || !shownPhone || shownPhone.scope !== scope) return
      const local = savedPhoneInvite()
      shownPhone =
        local && local.token.slice(0, 32) !== scope
          ? { ...local, scope: local.token.slice(0, 32), crossTab: false }
          : null
      renderResumePhone(shownPhone)
    },
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !room) phoneWatcher?.query()
  })
  home(enter)
}
window.addEventListener('hashchange', () => {
  if (invitation()) location.reload()
})
updates(
  (next) => {
    if (loading) return false
    if (room) room.upgrade(next)
    else location.reload()
    return true
  },
  (reload) => !loading && (!room || room.canAutoUpdate(reload)),
  (automatic) => !loading && (!room || room.prepareReload(automatic))
)
