import { annotate, loadReadings } from './lyric-readings.js'
import { tr, label } from './language.js'
import { $, icon } from '../ui.js'

const fmt = (sec) =>
  [Math.floor(sec / 60), Math.floor(sec % 60)].map((n) => String(n).padStart(2, '0')).join(':')
export function renderPhoneTime({ elapsed, duration }) {
  const visible = Number.isFinite(elapsed)
  const total = Number.isFinite(duration) && duration > 0
  $('phoneTime').hidden = !visible
  $('phoneElapsed').textContent = visible ? fmt(elapsed) : ''
  $('phoneDuration').textContent = total ? fmt(duration) : ''
  const bar = $('phoneProgress')
  bar.hidden = !total
  bar.max = total ? duration : 1
  bar.value = visible && total ? Math.min(elapsed, duration) : 0
}
export function range(el, value) {
  el.value = value
  el.style.setProperty('--percent', (100 * el.value) / el.max + '%')
}
let stageSheet, stageIndex
function showNearbyLyrics(rows, sheet, index, language) {
  if (sheet === stageSheet && index === stageIndex) return
  stageSheet = sheet
  stageIndex = index
  for (const direction of [-1, 1]) {
    const lines = []
    for (let i = index + direction; rows[i] && lines.length < 5; i += direction) {
      if (!rows[i].text) continue
      const span = document.createElement('span')
      span.textContent = rows[i].text
      lines.push(span)
    }
    if (direction < 0) lines.reverse()
    $(direction < 0 ? 'before' : 'after').replaceChildren(...lines)
  }
  if (language)
    loadReadings(language).then((read) => {
      if (!read || sheet !== stageSheet || index !== stageIndex) return
      for (const node of $('lyricBox').querySelectorAll('#before span, #after span'))
        annotate(node, read)
      if (rows[index]?.text) annotate($('line'), read)
    })
}

export function renderStage({
  track,
  current,
  video,
  browsing,
  sheet,
  rows,
  line,
  lineIndex,
  language,
}) {
  const lyricStage = track?.provider === 'am' && !browsing
  document.body.classList.toggle('theater', video || lyricStage)
  const headline = current ? (lyricStage ? line[1] : track.title) : tr('等待点歌')
  const timedLine = lyricStage && sheet && rows[lineIndex]?.text
  if (
    timedLine
      ? stageSheet !== sheet || stageIndex !== lineIndex
      : $('line').textContent !== headline
  ) {
    $('line').textContent = headline
    $('line').classList.toggle('long', headline.length > 16)
  }
  if (lyricStage && sheet) showNearbyLyrics(rows, sheet, lineIndex, language)
  else {
    stageSheet = undefined
    const before = current ? track.artist : ''
    const after = current
      ? lyricStage
        ? rows.length
          ? line[2]
          : tr(line[2])
        : tr('来自 {0}', current.name)
      : tr('请用手机扫码或打开邀请链接')
    if ($('before').textContent !== before) $('before').textContent = before
    if ($('after').textContent !== after) $('after').textContent = after
  }
}
export function renderTimeline({ track, current, pos, duration, scrubbing, paused }) {
  const title = track?.title || ''
  if ($('title').textContent !== title) $('title').textContent = title
  const artist = current ? track.artist + ' · ' + tr('来自 {0}', current.name) : ''
  if ($('artist').textContent !== artist) $('artist').textContent = artist
  if (track?.provider !== 'yt') {
    const elapsedText = fmt(pos)
    const durationText = fmt(duration)
    if ($('elapsed').textContent !== elapsedText) $('elapsed').textContent = elapsedText
    if ($('duration').textContent !== durationText) $('duration').textContent = durationText
    $('seek').max = duration || 1
    if (!scrubbing) range($('seek'), pos)
  }
  if ($('localPlay')) $('localPlay').textContent = tr(paused ? '继续' : '暂停')
}
export function renderEndingSoon(active) {
  const on = Boolean(active)
  $('videoInfo').classList.toggle('endingSoon', on)
  $('upcoming').classList.toggle('endingSoon', on)
}

export function renderHint({ video, apple, error, paused, current }) {
  if (video || (apple && !error) || !paused || !current) $('hint').hidden = true
  else if (error) {
    label($('hint'), error)
    $('hint').hidden = false
  } else if ($('hint').hidden) {
    label($('hint'), '已暂停 · 点击继续')
    $('hint').hidden = false
  }
}

export function renderControls(current, browsing, canControl) {
  const hidden = !current || !!browsing
  $('controlGroup').hidden = hidden || !canControl
  if ($('controlGroup').hidden) expandControls(false)
}

export function expandControls(open) {
  $('toggleControls').setAttribute('aria-expanded', String(open))
  $('remote').hidden = !open
}

export function renderPhoneNext(track, name) {
  $('phoneNext').hidden = !track
  $('phoneNextTitle').textContent = track?.title ?? ''
  if (track) label($('phoneNextBy'), ' · 来自 {0}', name)
  else $('phoneNextBy').textContent = ''
}

export function renderPhonePlayback(msg, current, canControl) {
  renderControls(current, msg.browsing, canControl)
  $('remote').querySelector('[data-cmd="play"]').hidden = !!msg.manual
  $('remote').classList.toggle('manual', !!msg.manual)
  $('nowLabel').textContent = tr(
    msg.browsing
      ? '等待大屏返回'
      : msg.manual
        ? 'MV'
        : msg.idle
          ? '等待点歌'
          : msg.paused
            ? '已暂停'
            : '正在播放'
  )
  $('nowPlaying').classList.toggle('playing', !msg.idle && !msg.paused && !msg.browsing)
  const title = $('mobileSong')
  const suffix = current && ' · 来自 ' + current.name
  const by = suffix && msg.title.endsWith(suffix) ? ' · ' + tr('来自 {0}', current.name) : ''
  const name = by ? msg.title.slice(0, -suffix.length) : msg.idle ? tr(msg.title) : msg.title
  if (title.textContent !== name + by) {
    if (by) {
      const small = document.createElement('small')
      small.textContent = by
      title.replaceChildren(name, small)
    } else title.textContent = name
  }
  const status = msg.browsing || msg.idle || msg.status
  $('mobileLine').classList.toggle('synced', !!msg.sheet && !status)
  $('mobileLine').textContent = status ? tr(msg.lyric) : msg.lyric
  renderPhoneTime(msg)
  const playLabel = tr(msg.paused ? '继续' : '暂停')
  const playIconKey = msg.paused ? 'Play' : 'Pause'
  if ($('playLabel').textContent !== playLabel) $('playLabel').textContent = playLabel
  const playIcon = $('playIcon')
  if (playIcon.dataset.icon !== playIconKey || playIcon.getAttribute('aria-label') !== playLabel) {
    playIcon.dataset.icon = playIconKey
    icon(playIcon, playIconKey, playLabel)
  }
}
