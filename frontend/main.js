import { home } from './home/home.js'
import { remembered, forget } from './session.js'
import { updates } from './updates.js'
import { $ } from './ui.js'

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
  $('homeHint').textContent = '请在电脑上创建房间。手机扫码或打开邀请链接加入。'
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
    $('createRoom').textContent = '重新加载'
    $('homeHint').textContent = '点歌台加载失败，请检查网络后重试。'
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
  if (location.pathname !== '/') history.replaceState(null, '', '/')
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
