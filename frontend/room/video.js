import { frameURL } from '../../shared/media.js'
import { $ } from '../ui.js'
import { label } from './language.js'
import { reportEvent } from './telemetry.js'

// Keep the third-party player in its own origin, away from host storage and room secrets.
export function createVideo(track, position, volume, changed, ended, onStarted) {
  const url = frameURL(track.id, location.origin, position)
  const frame = document.createElement('iframe')
  frame.title = track.artist + ' · ' + track.title
  frame.referrerPolicy = 'origin'
  frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture'
  frame.allowFullscreen = true
  let ready = false,
    closed = false,
    desired = null,
    timer,
    timeout
  const player = {
    position,
    duration: 0,
    timed: false,
    paused: false,
    notice: '正在加载视频…',
    play() {
      desired = true
      command('playVideo')
    },
    pause() {
      desired = false
      command('pauseVideo')
    },
    restart() {
      command('seekTo', [0, true])
      player.play()
    },
    volume(value) {
      volume = value
      command('setVolume', [Math.round(value * 100)])
    },
    destroy() {
      closed = true
      clearInterval(timer)
      clearTimeout(timeout)
      window.removeEventListener('message', receive)
      frame.remove()
      document.body.classList.remove('video')
      $('cinema').hidden = true
      $('videoNote').hidden = true
    },
  }
  function post(payload) {
    if (!closed)
      frame.contentWindow?.postMessage(
        JSON.stringify({ id: 1, channel: 'widget', ...payload }),
        url.origin
      )
  }
  function command(func, args = []) {
    if (ready) post({ event: 'command', func, args })
  }
  function status(notice, paused, alert = false) {
    if (closed || (player.notice === notice && player.paused === paused)) return
    player.notice = notice
    player.paused = paused
    $('videoNote').hidden = !alert
    label($('videoNote'), alert ? notice : '')
    changed()
  }
  let playing = false,
    reportedPlay = false,
    reportedFailure = false,
    captionsUnloaded = 0
  const hideCaptions = () => {
    command('unloadModule', ['captions'])
    command('unloadModule', ['cc'])
  }
  function progress(info) {
    if (!info) return
    // A lyric can start between two seconds. Keep the phone clock in whole seconds.
    const previous = Math.floor(player.position * 4)
    const total = player.duration
    const timed = player.timed
    if (Number.isFinite(info.duration) && info.duration > 0) player.duration = info.duration
    if (Number.isFinite(info.currentTime) && info.currentTime >= 0) {
      player.position = info.currentTime
      player.timed = true
    }
    if (
      previous !== Math.floor(player.position * 4) ||
      timed !== player.timed ||
      total !== player.duration
    )
      changed()
  }
  function receive(event) {
    if (closed || event.source !== frame.contentWindow || event.origin !== url.origin) return
    let data
    try {
      data = JSON.parse(event.data)
    } catch {
      return
    }
    if (!data) return
    if (!ready && ['initialDelivery', 'onReady'].includes(data.event)) {
      ready = true
      clearInterval(timer)
      for (const type of ['onStateChange', 'onError', 'onAutoplayBlocked', 'onApiChange'])
        command('addEventListener', [type])
      hideCaptions()
      player.volume(volume)
      command(desired === false ? 'pauseVideo' : 'playVideo')
    }
    if (data.event === 'onApiChange') {
      if (captionsUnloaded < 2) {
        captionsUnloaded += 1
        hideCaptions()
      }
      return
    }
    if (data.event === 'onError' || data.event === 'onAutoplayBlocked') {
      playing = false
      clearTimeout(timeout)
      if (!reportedFailure) {
        reportedFailure = true
        if (data.event === 'onError') {
          const code = Number.isInteger(data.info) ? data.info : 0
          reportEvent(code === 101 || code === 150 ? 'err_yt_embed' : 'err_yt_other', code)
        } else {
          reportEvent('err_yt_autoplay')
        }
      }
      status(
        data.event === 'onError'
          ? '此视频无法嵌入或播放，请在手机选择其他歌曲'
          : '请在大屏视频中点击播放',
        true,
        true
      )
      return
    }
    const info = data.info
    if (data.event === 'infoDelivery' || data.event === 'initialDelivery') {
      progress(info)
    } else if (data.event !== 'onStateChange') return
    const state = data.event === 'onStateChange' ? info : info?.playerState
    if (state === 0 && playing) {
      playing = false
      clearTimeout(timeout)
      reportEvent('end_yt')
      ended()
    } else if (state === 1 || state === 2) {
      if (state === 1) {
        playing = true
        if (!reportedPlay) {
          reportedPlay = true
          hideCaptions()
          reportEvent('play_yt')
          onStarted?.()
        }
      }
      clearTimeout(timeout)
      status(state === 1 ? '暂无同步歌词' : '已暂停，可在手机上继续播放', state === 2)
    }
  }
  window.addEventListener('message', receive)
  const listen = () => post({ event: 'listening' })
  frame.onload = () => {
    if (!ready) listen()
  }
  timer = setInterval(listen, 350)
  timeout = setTimeout(() => {
    clearInterval(timer)
    if (!reportedPlay && !reportedFailure) {
      reportedFailure = true
      reportEvent('err_yt_timeout')
    }
    status(ready ? '请在大屏视频中点击播放，或切歌' : '请点击视频播放，或在手机上切歌', true, true)
  }, 8000)
  $('videoNote').hidden = true
  $('videoNote').textContent = ''
  document.body.classList.add('video')
  $('cinema').hidden = false
  frame.src = url.href
  $('videoFrame').replaceChildren(frame)
  return player
}
