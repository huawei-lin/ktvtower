import { home } from './home/home.js'
import { homeCopy, pageLang } from './home/copy.js'
import { remembered, forget } from './session.js'
import { updates } from './updates.js'
import { $ } from './ui.js'

const t = () => homeCopy[pageLang()]
const invitation = () => /^#r=/.test(location.hash)
// Feature and UA checks keep narrow desktop windows usable and exclude
// phones even in landscape. This UI distinction is not an identity boundary.
const mobile =
  navigator.userAgentData?.mobile ||
  /Android|iPhone|iPad|iPod|Mobile|Windows Phone|Tablet/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
if (mobile) {
  $('createRoom').hidden = true
  $('createRoom').disabled = true
  $('homeHint').textContent = t().mobileHint
  $('homeHint').classList.add('phoneHint')
}
let room,
  loading = false
async function enter() {
  if (loading || room || (mobile && !invitation())) return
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
    $('createRoom').disabled = !!mobile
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
  if (location.pathname === '/en/') history.replaceState(null, '', '/en')
  else if (location.pathname !== '/' && location.pathname !== '/en')
    history.replaceState(null, '', '/')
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
  () => !loading && (!room || room.canAutoUpdate())
)
