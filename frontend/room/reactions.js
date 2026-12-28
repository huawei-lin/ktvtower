import { attribute } from './language.js'
import { reactionCooldownMs as cooldown } from '../../shared/limits.js'
export const reactions = {
  clap: ['👏', '鼓掌'],
  cheer: ['🥳', '喝彩'],
  heart: ['💗', '比心'],
  flower: ['🌹', '送花'],
  six: ['🔥', '666'],
  party: ['🎉', '礼炮'],
}

export function reactionButtons(root, submit) {
  for (const [kind, [symbol, label]] of Object.entries(reactions)) {
    const b = document.createElement('button')
    b.dataset.action = kind
    attribute(b, 'aria-label', label)
    b.textContent = symbol
    b.onclick = () => {
      if (!submit(kind)) return
      for (const item of root.children) item.disabled = true
      setTimeout(() => {
        for (const item of root.children) item.disabled = false
      }, cooldown)
    }
    root.append(b)
  }
}

// Only the host renders effects. Never give a guest control of a URL or markup.
let active,
  until = 0
// A fullscreen cross-origin player is above every normal z-index. A manual
// popover can paint over it without moving focus or changing the iframe.
function syncFullscreen() {
  const layer = active?.layer
  if (!layer?.showPopover) return
  if (document.fullscreenElement?.matches('#videoFrame iframe')) {
    layer.popover = 'manual'
    if (!layer.matches(':popover-open')) layer.showPopover()
  } else layer.removeAttribute('popover')
}

export function clearReaction() {
  if (!active) return
  document.removeEventListener('fullscreenchange', syncFullscreen)
  clearTimeout(active.timer)
  active.sound.pause()
  active.layer.remove()
  active = null
}

export function react(kind, name, volume) {
  if (typeof kind !== 'string' || !Object.hasOwn(reactions, kind)) return
  if (performance.now() < until) return false
  until = performance.now() + cooldown
  clearReaction()
  const [symbol] = reactions[kind]
  const layer = document.createElement('div')
  layer.id = 'audience'
  layer.dataset.kind = kind
  const badge = document.createElement('strong')
  badge.textContent = symbol + ' ' + name
  layer.append(badge)
  document.body.append(layer)
  const sound = new Audio('/effects/' + kind + '.wav')
  sound.volume = volume * ({ clap: 0.62, six: 0.21, heart: 0.25 }[kind] ?? 0.38)
  sound.play().catch(() => {}) // Autoplay restrictions must not interrupt the song.
  active = { layer, sound, timer: setTimeout(clearReaction, cooldown) }
  document.addEventListener('fullscreenchange', syncFullscreen)
  syncFullscreen()
  // A requested reaction is the performance itself. Ambient UI motion
  // still follows the system preference independently.
  animateReaction(layer, kind, symbol)
  return true
}

function animateReaction(layer, kind, symbol) {
  const height = layer.clientHeight
  const burst = kind === 'party' || kind === 'cheer'
  const petals = kind === 'flower'
  const shapes = {
    cheer: ['🥳', '✨', '⭐'],
    party: ['🎉', '✨', '🎊'],
    flower: ['🌹', '🌸', '💐'],
  }
  const symbols = shapes[kind] || [symbol]
  for (let i = 0; i < (burst ? 36 : 20); i++) {
    const particle = document.createElement('span')
    particle.textContent = symbols[i % symbols.length]
    const side = i % 2 ? 1 : -1
    const drift = -side * (4 + Math.random() * (burst ? 20 : 7))
    particle.style.left = 50 + side * (burst ? 45 : 30 + 16 * Math.random()) + '%'
    particle.style.top = petals ? '-8%' : '100%'
    layer.append(particle)
    const y = (petals ? 1 : -1) * height * (0.6 + Math.random() * 0.36)
    const frame = (x, y, turn, scale) =>
      'translate(' + x + 'vw,' + y + 'px) rotate(' + turn + 'deg) scale(' + scale + ')'
    particle.animate(
      [
        { transform: frame(0, 0, 0, 0.5), opacity: 0 },
        {
          transform: frame(drift * 0.35, y * (burst ? 0.72 : 0.35), side * 20, 1),
          opacity: 1,
          offset: 0.35,
        },
        {
          transform: frame(drift * 0.7, y * (burst ? 1 : 0.7), -side * 20, 1.2),
          opacity: 1,
          offset: 0.7,
        },
        { transform: frame(drift, burst ? y + height * 0.18 : y, side * 45, 0.7), opacity: 0 },
      ],
      { duration: 1100 + Math.random() * 400, delay: Math.random() * 450, fill: 'both' }
    )
  }
}
