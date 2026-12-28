import { $, icon } from './ui.js'
import { landscape } from './landscape.js'

function drawWave() {
  const canvas = $('wave')
  const w = (canvas.width = 2800)
  const h = (canvas.height = 650)
  const ctx = canvas.getContext('2d')
  const ink = ctx.createLinearGradient(0, 0, w, 0)
  ink.addColorStop(0, '#8177ee65')
  ink.addColorStop(0.31, '#ac94ff00')
  ink.addColorStop(0.69, '#ae90fa00')
  ink.addColorStop(1, '#9765e65c')
  ctx.strokeStyle = ink
  ctx.lineWidth = 1.45
  for (let i = 0; i < 34; i++) {
    ctx.beginPath()
    for (let x = 0; x <= w; x += 5) {
      const phase = (x / w) * Math.PI * 6.4
      ctx.lineTo(
        x,
        h / 2 + Math.sin(phase + i * 0.048) * 125 + Math.cos(phase * 0.54) * 52 + (i - 17) * 7
      )
    }
    ctx.stroke()
  }
}

export function home(create, join) {
  $('createRoom').onclick = create
  $('joinRoom').onclick = join
  if (location.hash === '#offline')
    $('homeHint').textContent = '双向扫码模式 · 每台手机单独配对，无需在线配对服务'
  document.querySelector('.privacyLink').onclick = () => {
    $('privacy').open = true
  }
  if ($('demoSongs').childElementCount) return
  drawWave()
  landscape($('view'))
  // The preview uses three short excerpts embedded at build time. No room or audio.
  const samples = PREVIEW_SONGS
  const buttons = samples.map(({ title, genre }, i) => {
    const b = document.createElement('button')
    b.innerHTML =
      '<span class="art"></span><span><b></b><small></small></span><span class="pickIcon"></span>'
    b.querySelector('b').textContent = title
    b.querySelector('small').textContent = genre
    b.setAttribute('aria-label', '预览 ' + title)
    b.onclick = () => preview(i)
    $('demoSongs').append(b)
    return b
  })
  function preview(i) {
    const { title, words } = samples[i]
    $('demoTitle').textContent = document.querySelector('.demoTrack strong').textContent = title
    $('demoLine').textContent = words[1]
    document.querySelectorAll('.demoWords > *').forEach((el, n) => (el.textContent = words[n]))
    buttons.forEach((b, n) => {
      b.setAttribute('aria-pressed', n === i)
      icon(b.lastChild, n === i ? 'AudioLines' : 'Plus', n === i ? '预览中' : '预览')
    })
  }
  preview(0)
}
