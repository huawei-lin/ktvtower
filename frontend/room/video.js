import { frameURL } from '../../shared/media.js'
import { $ } from '../ui.js'

// Keep the third-party player in its own origin, away from host storage and room secrets.
export function createVideo(track, position, volume, changed, ended) {
  const tencent = track.provider === 'qq'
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
      clearTimeout(endTimer)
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
  // Tencent embeds send structured messages. Only a playing main video can
  // advance the queue. Some failures send VIDEO_END immediately before error.
  let playing = false,
    endTimer
  function receiveTencent(data) {
    if (data?.playerSpecifyId !== url.searchParams.get('playerSpecifyId')) return
    if (data.type === 'ready') {
      clearTimeout(endTimer)
      playing = false
      ready = true
      for (const action of [
        'VIDEO_PLAYING',
        'VIDEO_END',
        'VIDEO_AUTOPLAY_BLOCKED',
        'error',
        'timeupdate',
      ])
        frame.contentWindow.postMessage({ type: 'listen', action }, url.origin)
      return
    }
    if (!ready || data.type !== 'listen') return
    if (data.action === 'timeupdate') {
      const time = data.args?.[0]?.currentTime
      if (Number.isFinite(time) && time >= 0) player.position = time
    } else if (data.action === 'VIDEO_PLAYING') {
      clearTimeout(timeout)
      clearTimeout(endTimer)
      playing = true
      status('MV 歌词请查看大屏', false)
    } else if (data.action === 'VIDEO_END' && playing) {
      playing = false
      endTimer = setTimeout(() => {
        if (!closed) ended()
      }, 500)
    } else if (data.action === 'error' || data.action === 'VIDEO_AUTOPLAY_BLOCKED') {
      playing = false
      clearTimeout(endTimer)
      clearTimeout(timeout)
      status(
        data.action === 'error' ? '视频加载失败，请在手机选择其他版本' : '请在视频中点击播放',
        true,
        true
      )
    }
  }
  function receive(event) {
    if (closed || event.source !== frame.contentWindow || event.origin !== url.origin) return
    if (tencent) return receiveTencent(event.data)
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
      command(desired === false ? 'pauseVideo' : 'playVideo')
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
    if (state === 0 && playing) {
      playing = false
      clearTimeout(timeout)
      ended()
    } else if (state === 1 || state === 2) {
      if (state === 1) playing = true
      clearTimeout(timeout)
      status(state === 1 ? 'MV 歌词请查看大屏' : '已暂停 · 可用手机继续播放', state === 2)
    }
  }
  if (tencent) {
    window.addEventListener('message', receive)
    timeout = setTimeout(() => status('如未自动接歌，请在手机切歌', false), 10000)
  } else if (!manual) {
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
