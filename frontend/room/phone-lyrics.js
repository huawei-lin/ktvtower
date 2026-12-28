import { $ } from '../ui.js'

export function phoneLyrics(area) {
  area.innerHTML = `
    <div id="phoneLyrics" role="region" aria-label="同步歌词" tabindex="0"></div>
`
  const list = $('phoneLyrics')
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let active,
    sheet,
    selected,
    frame,
    resume,
    holding = false
  function center(instant = false) {
    cancelAnimationFrame(frame)
    if (!active || holding || resume) return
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
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) browse()
  }
  list.onpointerdown = () => {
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

  function render(text, playback, fallback) {
    const changed = sheet !== text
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
    const current = document.createElement('strong')
    current.textContent = text[index] || fallback[1]
    active.replaceChildren(current)
    center(jump)
  }
  return {
    render,
    dispose() {
      clearTimeout(resume)
      cancelAnimationFrame(frame)
      observer.disconnect()
    },
  }
}
