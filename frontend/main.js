import { home } from './home/home.js'
import { remembered, forget } from './session.js'
import { updates } from './updates.js'
import { $ } from './ui.js'

const invitation = () => /^#(?:r|join)=.+/.test(location.hash)
let room,
  loading = false
async function enter() {
  if (loading || room) return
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
    $('createRoom').disabled = false
  }
  room.launch()
}

if (history.state?.ended && !invitation()) {
  history.replaceState(null, '', location.href)
  forget()
}
if (invitation() || (navigator.locks && remembered())) {
  $('home').hidden = true
  enter()
} else home(enter)
window.addEventListener('hashchange', () => {
  if (invitation()) location.reload()
})
if (!invitation()) updates(() => (room ? room.upgrade() : location.reload()))
