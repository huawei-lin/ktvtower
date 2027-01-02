import { artwork } from '../../shared/media.js'
import { $, icon } from '../ui.js'
import { landscape } from '../landscape.js'
import { homeCopy, pageLang, applyHomeLang } from './copy.js'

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

let activePreview = 0
let refreshPreview = () => {}

export function home(create, options = {}) {
  $('siteHost').textContent = location.host
  $('createRoom').onclick = create
  if (location.hash === '#privacy') $('privacy').open = true
  document.querySelector('.privacyLink').onclick = () => {
    $('privacy').open = true
  }
  const switcher = $('langSwitch')
  if (switcher) {
    switcher.onclick = options.onLanguage
      ? (e) => {
          e.preventDefault()
          const next = pageLang() === 'en' ? 'zh' : 'en'
          applyHomeLang(next)
          refreshPreview()
          options.onLanguage(next)
        }
      : null
  }
  if ($('demoSongs').childElementCount) {
    refreshPreview()
    return
  }
  // The built-in YouTube catalog works even without a server search key.
  fetch('/api/sources', {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(5000),
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((sources) => {
      $('homeApple').hidden = sources?.apple !== true
    })
    .catch(() => {})
  drawWave()
  landscape($('view'))
  // Silent preview. No external player is created.
  const currentSamples = () => PREVIEW_SONGS[pageLang()] || PREVIEW_SONGS.zh
  const buttons = currentSamples().map((_, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.innerHTML =
      '<span class="art"></span><span class="demoSongMeta"><b></b><small></small></span><span class="pickIcon"></span>'
    b.onclick = () => preview(i)
    $('demoSongs').append(b)
    return b
  })
  function populate() {
    const samples = currentSamples()
    const t = homeCopy[pageLang()]
    buttons.forEach((b, n) => {
      const { title, artist, id } = samples[n]
      b.querySelector('b').textContent = title
      const small = b.querySelector('small')
      const orig = document.createElement('span')
      orig.className = 'edTag original'
      orig.textContent = t.demoEditionOriginal
      const mv = document.createElement('span')
      mv.className = 'edTag mv'
      mv.textContent = 'MV'
      small.replaceChildren(orig, ' · ' + artist + ' · ', mv)
      const art = b.querySelector('.art')
      if (art.dataset.track !== id) {
        art.dataset.track = id
        const img = new Image()
        img.referrerPolicy = 'no-referrer'
        img.alt = ''
        img.onerror = () => img.remove()
        img.src = artwork(id)
        art.replaceChildren(img)
      }
      b.setAttribute('aria-label', t.previewSong(title))
      b.setAttribute('aria-pressed', n === activePreview)
      icon(
        b.lastChild,
        n === activePreview ? 'AudioLines' : 'Plus',
        n === activePreview ? t.previewing : t.preview
      )
    })
  }
  function preview(i) {
    activePreview = i
    const samples = currentSamples()
    const { title, artist, id } = samples[i]
    const next = samples[(i + 1) % samples.length]
    const image = $('demoMV')
    image.hidden = true
    const showText = () => {
      document.querySelector('.demoWords').hidden = false
    }
    showText()
    image.onload = () => {
      if (image.dataset.track !== id) return
      image.hidden = false
      document.querySelector('.demoWords').hidden = true
    }
    image.onerror = showText
    image.src = artwork(id).replace('mqdefault', 'hqdefault')
    image.dataset.track = id
    $('demoTitle').textContent = title
    $('demoNext').textContent = next.title
    document
      .querySelectorAll('.demoWords > *')
      .forEach((el, n) => (el.textContent = [artist, title, 'MV'][n]))
    populate()
  }
  refreshPreview = () => preview(activePreview)
  preview(0)
}
