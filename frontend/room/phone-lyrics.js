import { $ } from '../ui.js'

export function phoneLyrics(area, align) {
  area.innerHTML = `
    <section id="timingTools" hidden aria-label="本曲歌词校准">
      <div class="timingButtons">
        <button id="pickLine" aria-pressed="false">校准</button>
        <button id="delayLine">延后 0.5 秒</button>
        <button id="advanceLine">提前 0.5 秒</button>
        <button id="resetLine" hidden>重置</button>
      </div>
      <div id="timingHint"></div>
    </section>
    <div id="phoneLyrics" role="region" aria-label="同步歌词" tabindex="0"></div>
`
  const list = $('phoneLyrics')
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const tools = $('timingTools'),
    pick = $('pickLine'),
    hint = $('timingHint')
  let current,
    times,
    selecting = false,
    timeout,
    touch
  function updateHint() {
    const value = current?.offset || 0
    $('resetLine').hidden = !value
    hint.textContent = selecting
      ? '点正在唱的那一句，同步到所有手机'
      : (value ? (value > 0 ? '已提前 ' : '已延后 ') + Math.abs(value) + ' 秒 · ' : '') +
        '仅本曲，所有手机同步'
  }
  function toggle(on) {
    clearTimeout(timeout)
    selecting = on
    touch = null
    pick.setAttribute('aria-pressed', String(on))
    pick.textContent = on ? '取消' : '校准'
    list.classList.toggle('selecting', on)
    for (const row of list.querySelectorAll('[data-line]')) {
      if (on) {
        row.setAttribute('role', 'button')
        row.tabIndex = 0
      } else {
        row.removeAttribute('role')
        row.removeAttribute('tabindex')
      }
    }
    updateHint()
    if (on) {
      cancelAnimationFrame(frame)
      timeout = setTimeout(() => toggle(false), 15000)
    } else follow()
  }
  function adjust(value) {
    if (tools.hidden) return
    if (selecting) toggle(false)
    align(current.sheet, value)
  }
  pick.onclick = () => toggle(!selecting)
  $('delayLine').onclick = () => adjust(-0.5)
  $('advanceLine').onclick = () => adjust(0.5)
  $('resetLine').onclick = () => adjust('reset')
  function clock() {
    return (
      current.position +
      (current.paused ? 0 : Math.min(1, (performance.now() - current.receivedAt) / 1000))
    )
  }
  function choose(row) {
    if (!selecting || !row || tools.hidden) return
    const at = times[Number(row.dataset.line)]
    const position =
      touch?.row === row && performance.now() - touch.time < 1500 ? touch.position : clock()
    toggle(false)
    const previous = current.offset
    const delta = at - position - previous
    if (
      Math.abs(delta) > 10 &&
      !window.confirm(
        '本曲在所有手机上的歌词将' +
          (delta > 0 ? '提前' : '延后') +
          Math.abs(delta).toFixed(1) +
          ' 秒。确认这是正在唱的那一句吗？'
      )
    )
      return
    adjust({ at, position, previous })
  }
  list.onclick = (e) => choose(e.target.closest('[data-line]'))
  let active,
    sheet,
    selected,
    frame,
    resume,
    holding = false
  function center(instant = false) {
    cancelAnimationFrame(frame)
    if (!active || holding || resume || selecting) return
    const start = list.scrollTop
    const distance = active.offsetTop + (active.offsetHeight - list.clientHeight) / 2 - start
    if (instant || motion.matches || Math.abs(distance) > list.clientHeight) {
      list.scrollTop = start + distance
      return
    }
    const begin = performance.now()
    function step(now) {
      const t = Math.min(1, Math.max(0, (now - begin) / 720))
      list.scrollTop = start + distance * t * t * (3 - 2 * t)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  }
  function follow() {
    clearTimeout(resume)
    resume = undefined
    holding = false
    center()
  }
  function browse() {
    cancelAnimationFrame(frame)
    clearTimeout(resume)
    resume = setTimeout(follow, 4000)
  }
  list.onwheel = browse
  list.onkeydown = (e) => {
    if (selecting && ['Enter', ' '].includes(e.key)) {
      e.preventDefault()
      choose(e.target.closest('[data-line]'))
    }
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) browse()
  }
  list.onpointerdown = (e) => {
    if (selecting)
      touch = { row: e.target.closest('[data-line]'), position: clock(), time: performance.now() }
    browse()
    holding = true
  }
  list.onpointercancel = list.onpointerup = () => {
    holding = false
    browse()
  }
  list.onscroll = () => {
    if (resume && !holding) browse()
  }
  const observer = new ResizeObserver(() => center(true))
  observer.observe(list)

  function render(text, playback, fallback, stamps, canControl) {
    const changed = sheet !== text
    times = stamps
    current = playback
    tools.hidden = !text || !times || !canControl || !Number.isFinite(playback.position)
    if (selecting && (tools.hidden || changed)) toggle(false)
    updateHint()
    if (selecting) return
    if (changed) follow()
    if (!text) {
      if (sheet || !list.childElementCount) {
        list.innerHTML = '<span></span><strong></strong><span></span>'
        list.classList.remove('full')
        sheet = active = selected = undefined
      }
      for (const [i, node] of [...list.children].entries()) node.textContent = fallback[i]
      return
    }
    if (changed) {
      sheet = text
      selected = active = undefined
      list.classList.add('full')
      list.replaceChildren(
        ...['', ...text].map((value, i) => {
          const row = document.createElement('div')
          row.textContent = value
          if (value) row.dataset.line = String(i - 1)
          else row.hidden = true
          return row
        })
      )
    }
    const index = playback.lineIndex
    if (index === selected) {
      if (active && !text[index]) active.firstChild.textContent = fallback[1]
      return
    }
    if (active) {
      active.removeAttribute('aria-current')
      active.textContent = text[selected] || ''
      active.hidden = !text[selected]
    }
    const jump = changed || Math.abs(index - selected) > 2
    selected = index
    active = list.children[index + 1]
    if (!active) return
    active.hidden = false
    active.setAttribute('aria-current', 'true')
    const highlight = document.createElement('strong')
    highlight.textContent = text[index] || fallback[1]
    active.replaceChildren(highlight)
    center(jump)
  }
  return {
    render,
    dispose() {
      clearTimeout(timeout)
      clearTimeout(resume)
      cancelAnimationFrame(frame)
      observer.disconnect()
    },
  }
}
