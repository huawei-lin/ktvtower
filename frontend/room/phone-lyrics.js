import { annotate, loadReadings } from './lyric-readings.js'
import { bindTemplate, tr } from './language.js'
import { $, icon, toast } from '../ui.js'

export function phoneLyrics(area, align) {
  area.innerHTML = `
    <section id="timingTools" hidden aria-label="本曲歌词校准">
      <div class="timingButtons">
        <button id="delayLine">延后 0.5 秒</button>
        <button id="advanceLine">提前 0.5 秒</button>
      </div>
      <div id="timingHint" role="status"></div>
    </section>
    <div class="lyricPane">
      <div id="phoneLyrics" role="region" aria-label="同步歌词" tabindex="0"></div>
      <div id="lineMarker" hidden>
        <button id="alignLine" aria-describedby="lineTime"></button>
        <span id="lineTime"></span>
      </div>
    </div>
`
  bindTemplate(area)
  const list = $('phoneLyrics')
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const tools = $('timingTools'),
    marker = $('lineMarker'),
    confirmLine = $('alignLine'),
    hint = $('timingHint')

  let current, times, candidate, rows, settle
  icon(confirmLine, 'Check', '将歌词校准到这句')
  function updateHint() {
    confirmLine.setAttribute('aria-label', tr('将歌词校准到这句'))
    const value = current?.offset || 0
    hint.textContent = candidate
      ? tr('点左侧 ✓ 校准到这句，所有手机同步')
      : (value ? tr(value > 0 ? '已提前 {0} 秒 · ' : '已延后 {0} 秒 · ', Math.abs(value)) : '') +
        tr('拖动歌词可校准本曲')
  }
  function mark(row) {
    if (row === candidate) return
    candidate?.removeAttribute('data-target')
    candidate = row
    marker.hidden = !row
    if (row) {
      row.setAttribute('data-target', '')
      const at = times[row.dataset.line]
      $('lineTime').textContent =
        Math.floor(at / 60) + ':' + String(Math.floor(at % 60)).padStart(2, '0')
    }
    updateHint()
  }
  function adjust(value) {
    if (tools.hidden) return
    follow()
    align(current.sheet, value)
  }
  $('delayLine').onclick = () => adjust(-0.5)
  $('advanceLine').onclick = () => adjust(0.5)
  confirmLine.onclick = () => {
    if (!candidate || tools.hidden) return
    const at = times[candidate.dataset.line]
    const age = current.paused ? 0 : (performance.now() - current.receivedAt) / 1000
    // Do not extrapolate through a long line or a buffering player.
    const position = current.position + Math.min(age, 1)
    adjust({ at, position, previous: current.offset, usePlayer: age > 1 })
  }
  let active,
    sheet,
    selected,
    frame,
    resume,
    browsing = false,
    holding = false
  function center(instant = false) {
    cancelAnimationFrame(frame)
    if (!active || holding || browsing) return
    const start = list.scrollTop
    const distance = active.offsetTop + (active.offsetHeight - list.clientHeight) / 2 - start
    if (instant || motion.matches || Math.abs(distance) > list.clientHeight) {
      list.scrollTop = start + distance
      return
    }
    if (Math.abs(distance) < 1) return
    // A quick response keeps short lines in sync. Give wrapped lines more travel time.
    const duration = Math.min(560, 300 + Math.abs(distance) * 1.6)
    const begin = performance.now()
    function step(now) {
      const t = Math.min(1, Math.max(0, (now - begin) / duration))
      list.scrollTop = start + distance * (1 - (1 - t) ** 3)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  }
  function clearPreview() {
    clearTimeout(resume)
    clearTimeout(settle)
    browsing = holding = false
    mark()
  }
  let pendingReadings
  function applyReadings() {
    if (!pendingReadings || browsing || holding) return
    for (const row of rows) annotate(row.querySelector('strong') || row, pendingReadings)
    pendingReadings = undefined
    center(true)
  }
  function follow() {
    clearPreview()
    applyReadings()
    center()
  }
  // Real row heights vary with line wrapping. Ignore blank time markers and
  // the intro placeholder when locating the lyric closest to the guide.
  function nearest() {
    const middle = list.scrollTop + list.clientHeight / 2
    const y = (i) => rows[i].offsetTop + rows[i].offsetHeight / 2
    let lo = 0,
      hi = rows.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if ((y(mid) + y(mid + 1)) / 2 < middle) lo = mid + 1
      else hi = mid
    }
    return rows[lo]
  }
  function browse() {
    cancelAnimationFrame(frame)
    browsing = true
    clearTimeout(resume)
    clearTimeout(settle)
    if (!holding) resume = setTimeout(follow, 4000)
  }
  function preview() {
    if (!browsing || tools.hidden || !rows?.length) return
    mark(nearest())
    if (holding) return
    // Wait for native momentum to stop before snapping to the line.
    settle = setTimeout(() => {
      if (!candidate) return
      const target = candidate.offsetTop + (candidate.offsetHeight - list.clientHeight) / 2
      if (Math.abs(target - list.scrollTop) > 1)
        list.scrollTo({ top: target, behavior: motion.matches ? 'instant' : 'smooth' })
    }, 110)
  }
  list.onwheel = (event) => {
    if (event.deltaY && !event.ctrlKey) browse()
  }
  list.onkeydown = (e) => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) browse()
  }
  // Touch scrolling cancels pointer events before the finger is lifted.
  list.addEventListener(
    'touchstart',
    () => {
      holding = true
      browse()
    },
    { passive: true }
  )
  function release(e) {
    if (!holding || e.touches.length) return
    holding = false
    if (!candidate && !tools.hidden) return follow()
    browse()
    preview()
  }
  list.addEventListener('touchend', release)
  list.addEventListener('touchcancel', release)
  list.onscroll = () => {
    if (!browsing) return
    browse()
    preview()
  }
  const observer = new ResizeObserver(() => {
    if (candidate) {
      clearTimeout(settle)
      preview()
    } else center(true)
  })
  observer.observe(list)

  function render(text, playback, fallback, stamps, canControl, language) {
    const changed = sheet !== text
    const superseded = candidate && !changed && current.timingVersion !== playback.timingVersion
    times = stamps
    current = playback
    tools.hidden = !text || !times || !canControl || !Number.isFinite(playback.position)
    if (superseded) {
      follow()
      toast('其他成员已校准歌词，请重新选句')
    }
    if (changed || (candidate && tools.hidden)) {
      clearPreview()
      pendingReadings = undefined
      cancelAnimationFrame(frame)
    }
    updateHint()
    if (!text) {
      if (sheet || !list.childElementCount) {
        list.innerHTML = '<span></span><strong></strong><span></span>'
        list.classList.remove('full')
        sheet = rows = active = selected = undefined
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
      rows = list.querySelectorAll('[data-line]')
      // A pathological sheet can contain 300,000 characters. Keep scrolling
      // and timing usable instead of allocating a million ruby/text nodes.
      if (language && text.reduce((n, line) => n + line.length, 0) <= 16000)
        loadReadings(language).then((read) => {
          if (sheet !== text || !list.isConnected) return
          pendingReadings = read
          applyReadings()
        })
    }
    const index = playback.lineIndex
    if (index === selected) {
      if (active && !text[index]) active.firstChild.textContent = fallback[1]
      return
    }
    if (active) {
      active.removeAttribute('aria-current')
      if (text[selected]) active.replaceChildren(...active.firstChild.childNodes)
      else active.textContent = ''
      active.hidden = !text[selected]
    }
    const jump = changed || Math.abs(index - selected) > 2
    selected = index
    active = list.children[index + 1]
    if (!active) return
    active.hidden = false
    active.setAttribute('aria-current', 'true')
    const highlight = document.createElement('strong')
    if (text[index]) highlight.append(...active.childNodes)
    else highlight.textContent = fallback[1]
    active.replaceChildren(highlight)
    center(jump)
  }
  return {
    render,
    dispose() {
      sheet = pendingReadings = undefined
      clearTimeout(settle)
      clearTimeout(resume)
      cancelAnimationFrame(frame)
      observer.disconnect()
    },
  }
}
