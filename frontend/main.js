import { routes, invitationUrl } from './routes.js'
import { home } from './home/home.js'
import { homeCopy, pageLang } from './home/copy.js'
import { remembered, forget, savedPhoneInvite } from './session.js'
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
  loading = false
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
  const savedPhone = savedPhoneInvite()
  const resumeBtn = $('resumePhoneRoom')
  if (resumeBtn) {
    resumeBtn.hidden = !savedPhone
    resumeBtn.parentElement?.classList.toggle('hasResume', !!savedPhone)
    const numEl = $('resumeRoomNumber')
    if (numEl) {
      numEl.textContent = savedPhone?.number ? ' · ' + savedPhone.number : ''
      numEl.hidden = !savedPhone?.number
    }
    resumeBtn.onclick = savedPhone
      ? () => {
          location.href = invitationUrl(savedPhone.token)
        }
      : null
  }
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
