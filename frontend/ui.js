import { bindTemplate, label as setLabel, notice, tr } from './room/language.js'
import {
  createElement,
  createIcons,
  Search,
  ArrowRight,
  ArrowUpRight,
  Monitor,
  Smartphone,
  UsersRound,
  MessageSquareText,
  Maximize,
  Minimize,
  MicVocal,
  LockKeyhole,
  Wifi,
  BatteryFull,
  MousePointerClick,
  AudioLines,
  Sparkles,
  ListMusic,
  QrCode,
  Share2,
  LogOut,
  RotateCcw,
  Play,
  Pause,
  SkipForward,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  X,
  Plus,
  Pencil,
  ArrowUpToLine,
  ArrowUp,
  Trash2,
  Check,
  Copy,
} from 'lucide'

const icons = {
  Search,
  ArrowRight,
  ArrowUpRight,
  Monitor,
  Smartphone,
  UsersRound,
  MessageSquareText,
  Maximize,
  Minimize,
  MicVocal,
  LockKeyhole,
  Wifi,
  BatteryFull,
  MousePointerClick,
  AudioLines,
  Sparkles,
  ListMusic,
  QrCode,
  Share2,
  LogOut,
  RotateCcw,
  Play,
  Pause,
  SkipForward,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  X,
  Plus,
  Pencil,
  ArrowUpToLine,
  ArrowUp,
  Trash2,
  Check,
  Copy,
}
createIcons({ icons })
export const $ = (id) => document.getElementById(id)
export function icon(button, key, label) {
  label = tr(label)
  if (button.title === label && button.dataset.key === key) return
  button.title = label
  button.setAttribute('aria-label', label)
  button.replaceChildren(createElement(icons[key]))
  button.dataset.key = key
}

let timer, cleanup
export function toast(message) {
  clearTimeout(timer)
  const t = $('toast')
  ;($('panel').open ? $('panel') : document.body).append(t)
  t.textContent = notice(message)
  t.hidden = false
  timer = setTimeout(() => (t.hidden = true), 2600)
}
export function close() {
  cleanup?.()
  cleanup = null
  if ($('pin').parentElement === $('panel')) document.body.append($('pin'))
  $('panel').close()
  document.body.append($('toast'))
}
export function modal(title, html, dispose) {
  close()
  cleanup = dispose
  setLabel($('heading'), title)
  $('body').innerHTML = html
  bindTemplate($('body'))
  const allowQR = document.body.classList.contains('hosting') && !$('roomLink')
  $('dialogQR').hidden = !allowQR
  if (allowQR) $('panel').append($('pin'))
  $('panel').showModal()
  $('panel').scrollTop = 0
}
$('panel').oncancel = (e) => {
  e.preventDefault()
  close()
}
$('close').onclick = close
$('panel').onclick = (e) => {
  // A click can resize a dialog (e.g. when replacing the invitation).
  // Only a click on the backdrop itself may dismiss it.
  if (e.target !== e.currentTarget) return
  const r = e.currentTarget.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    close()
}
