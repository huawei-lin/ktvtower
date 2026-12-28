import { routes } from './routes.js'
import { home } from './home/home.js'
import { homeCopy, pageLang } from './home/copy.js'
import { remembered, forget } from './session.js'
import { updates } from './updates.js'
import { $ } from './ui.js'

const t = () => homeCopy[pageLang()]
const invitation = () => location.hash.startsWith('#r=')
// A phone restores the selected tab, not a document offset from the old list.
if (invitation()) history.scrollRestoration = 'manual'
// Feature and UA checks keep narrow desktop windows usable and exclude
// phones even in landscape. This UI distinction is not an identity boundary.
const mobile =
  navigator.userAgentData?.mobile ||
  /Android|iPhone|iPad|iPod|Mobile|Windows Phone|Tablet/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
if (mobile) {
  $('createRoom').setAttribute('aria-describedby', 'homeHint')
  $('homeHint').setAttribute('role', 'status')
  $('homeHint').textContent = t().mobileHint
  $('homeHint').classList.add('phoneHint')
}
let room,
  loading = false
async function enter() {
  if (loading || room) return
  if (mobile && !invitation()) {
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
if (invitation() || (!mobile && navigator.locks && remembered())) {
  $('home').hidden = true
  enter()
} else {
  const path = location.pathname === routes.english + '/' ? routes.english : t().path
  if (location.pathname !== path) history.replaceState(null, '', path)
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
