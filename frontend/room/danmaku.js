import { danmakuChars, danmakuCooldownMs, reactionCooldownMs } from '../../shared/limits.js'
import { reactions, reactionFor, react, clearReaction } from './reactions.js'

// Keep emoji joiners, but never let bidi controls reorder a sender's name.
export function commentText(value) {
  if (typeof value !== 'string') return ''
  const text = value
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/(?!\u200d)\p{Cf}/gu, '')
    .trim()
  if (Array.from(text).length > danmakuChars || !/[^\s\p{M}\p{Cf}]/u.test(text)) return ''
  return text
}

// One pending message per connected phone bounds the queue by the room capacity.
export function createDanmaku(volume) {
  const waiting = new Map()
  const cooldown = new WeakMap()
  const tails = [null, null]
  let layer,
    timer,
    speed,
    nextEffect = 0
  function reset() {
    clearTimeout(timer)
    clearReaction()
    waiting.clear()
    tails.fill(null)
    layer?.remove()
    layer = null
  }
  function show(lane, { name, number, text, reply, effect }) {
    const item = document.createElement('div')
    const author = document.createElement('bdi')
    author.textContent = name
    author.style.color = ['#dbc1ff', '#9aebea', '#ffc5d6'][number % 3]
    const message = document.createElement('bdi')
    message.textContent = text
    item.append(author, message)
    item.dataset.lane = lane
    layer.append(item)
    tails[lane] = item
    const width = item.offsetWidth
    const start = layer.clientWidth
    const motion = item.animate(
      [{ transform: 'translateX(' + start + 'px)' }, { transform: 'translateX(-' + width + 'px)' }],
      { duration: (start + width) / speed, fill: 'both' }
    )
    motion.onfinish = () => {
      item.remove()
      if (layer && !layer.childElementCount && !waiting.size) reset()
    }
    if (effect) {
      item.dataset.effect = effect.kind
      nextEffect = performance.now() + reactionCooldownMs
      react(effect, volume())
    }
    reply?.('shown')
  }
  function pump() {
    clearTimeout(timer)
    if (!waiting.size) return
    if (!layer) {
      layer = document.createElement('div')
      layer.id = 'danmaku'
      document.body.append(layer)
      speed = Math.max(0.12, layer.clientWidth / 7000)
    }
    // Measure the trailing edge, including the name and rendered emoji. Use
    // one speed throughout a burst so that a short line cannot catch a long one.
    const gap = Math.max(32, layer.clientWidth * 0.04)
    let delay = Infinity
    for (const [lane, tail] of tails.entries()) {
      if (!waiting.size) return
      const remaining = () => {
        const last = tails[lane]
        return last?.isConnected
          ? (last.getBoundingClientRect().right + gap - layer.clientWidth) / speed
          : 0
      }
      if (!tail || remaining() <= 0) {
        // Effects share one audio channel. Text can still use either free lane.
        const wait = nextEffect - performance.now()
        const ready = Array.from(waiting).find(([, entry]) => !entry.effect || wait <= 0)
        if (!ready) {
          delay = Math.min(delay, wait)
          break
        }
        waiting.delete(ready[0])
        show(lane, ready[1])
      }
      delay = Math.min(delay, remaining())
    }
    if (waiting.size) timer = setTimeout(pump, Math.max(24, delay))
  }
  function enqueue(member, text, reply) {
    waiting.set(member, {
      name: member.name,
      number: member.number,
      text,
      reply,
      effect: reactionFor(text),
    })
    pump()
    if (waiting.has(member)) reply?.('queued')
    return true
  }
  return {
    reset,
    leave(member) {
      waiting.delete(member)
    },
    reaction(member, kind) {
      if (typeof kind !== 'string' || !Object.hasOwn(reactions, kind)) return
      if (
        performance.now() < nextEffect ||
        waiting.has(member) ||
        Array.from(waiting.values()).some((entry) => entry.effect)
      )
        return false
      return enqueue(member, reactions[kind][0])
    },
    send(member, value, reply) {
      const text = commentText(value)
      const now = performance.now()
      if (!member.name || !text || waiting.has(member) || now < cooldown.get(member)) return false
      cooldown.set(member, now + danmakuCooldownMs)
      return enqueue(member, text, reply)
    },
  }
}
