import { frameURL } from '../../shared/media.js'
import { $ } from '../ui.js'

// Keep the third-party player in its own origin, away from host storage and room secrets.
export function createVideo(track, position, volume, changed, ended) {
  const manual = track.provider !== 'yt'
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
    paused: false,
    manual,
    notice: manual ? '在视频中控制播放，结束后请手动切歌' : '正在加载视频…',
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
    },
  }
  function post(payload) {
    if (!manual && !closed)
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
    $('videoNote').textContent = alert ? notice : ''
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
      for (const type of ['onStateChange', 'onError', 'onAutoplayBlocked'])
        command('addEventListener', [type])
      player.volume(volume)
      if (desired !== null) command(desired ? 'playVideo' : 'pauseVideo')
    }
    if (data.event === 'onError' || data.event === 'onAutoplayBlocked') {
      clearTimeout(timeout)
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
      if (Number.isFinite(info?.currentTime)) player.position = info.currentTime
    } else if (data.event !== 'onStateChange') return
    const state = data.event === 'onStateChange' ? info : info?.playerState
    if (state === 0) {
      clearTimeout(timeout)
      ended()
    } else if (state === 1 || state === 2) {
      clearTimeout(timeout)
      status(state === 1 ? 'MV 歌词请查看大屏' : '已暂停 · 可用手机继续播放', state === 2)
    }
  }
  if (!manual) {
    window.addEventListener('message', receive)
    const listen = () => post({ event: 'listening' })
    frame.onload = () => {
      if (!ready) listen()
    }
    timer = setInterval(listen, 350)
    timeout = setTimeout(() => {
      clearInterval(timer)
      status(
        ready ? '请在大屏视频中点击播放，或切歌' : '请用视频自带控件播放，无法加载时可切歌',
        true,
        true
      )
    }, 8000)
  }
  $('videoNote').hidden = true
  $('videoNote').textContent = ''
  document.body.classList.add('video')
  $('cinema').hidden = false
  frame.src = url.href
  $('videoFrame').replaceChildren(frame)
  return player
}
