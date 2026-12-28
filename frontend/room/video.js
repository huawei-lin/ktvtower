import { frameURL } from '../../shared/media.js'
import { $ } from '../ui.js'

// Keep the third-party player in its own origin, away from host storage and room secrets.
export function createVideo(track, position, volume, changed, ended) {
  const tencent = track.provider === 'qq'
  let sequence = 0,
    durationRequest,
    stateRequest,
    confirmation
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
      if (tencent) requestPlayback(true)
      else command('playVideo')
    },
    pause() {
      desired = false
      if (tencent) requestPlayback(false)
      else command('pauseVideo')
    },
    restart() {
      if (tencent) sendTencent('seekTo', [0])
      else command('seekTo', [0, true])
      player.play()
    },
    volume(value) {
      volume = value
      if (tencent) sendTencent('setVolume', [Math.round(value * 100)])
      else command('setVolume', [Math.round(value * 100)])
    },
    destroy() {
      closed = true
      clearTimeout(confirmation)
      clearInterval(timer)
      clearTimeout(endTimer)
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
    $('videoNote').textContent = alert ? notice : ''
    changed()
  }
  // Tencent embeds send structured messages. Only a playing main video can
  // advance the queue. Some failures send VIDEO_END immediately before error.
  let playing = false,
    endTimer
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
  function sendTencent(action, value = []) {
    if (!ready || closed) return
    const seq = ++sequence
    frame.contentWindow.postMessage({ type: 'send', action, seq, value }, url.origin)
    return seq
  }
  function requestPlayback(play) {
    if (!ready) return
    clearTimeout(confirmation)
    stateRequest = undefined
    sendTencent(play ? 'play' : 'pause')
    // Some player versions acknowledge commands without emitting a state event.
    confirmation = setTimeout(() => {
      stateRequest = sendTencent('getPlayerState')
    }, 1000)
  }
  function playbackChanged(state) {
    if (state !== 2 && (state !== 1 || !playing)) return
    clearTimeout(confirmation)
    clearTimeout(timeout)
    stateRequest = undefined
    desired = null
    status(state === 2 ? '已暂停，可在手机上继续播放' : '暂无同步歌词', state === 2)
  }
  function receiveTencent(data) {
    // Replies to queries carry an echoed sequence, not a playerSpecifyId.
    // receive() already checks the frame window and exact origin.
    if (ready && data?.type === 'send' && Number.isInteger(data.seq)) {
      if (data.action === 'getDuration' && data.seq === durationRequest) {
        durationRequest = undefined
        progress({ duration: data.value })
      }
      if (data.action === 'getPlayerState' && data.seq === stateRequest) playbackChanged(data.value)
      return
    }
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
        'playStateChange',
      ])
        frame.contentWindow.postMessage({ type: 'listen', action }, url.origin)
      player.volume(volume)
      if (desired !== null) requestPlayback(desired)
      return
    }
    if (!ready || data.type !== 'listen') return
    if (data.action === 'playStateChange') {
      playbackChanged(data.args?.[0]?.state)
    } else if (data.action === 'timeupdate') {
      if (playing && !player.paused) progress(data.args?.[0])
    } else if (data.action === 'VIDEO_PLAYING') {
      clearTimeout(timeout)
      clearTimeout(endTimer)
      playing = true
      if (!player.duration) durationRequest = sendTencent('getDuration')
      if (desired === false) requestPlayback(false)
      else playbackChanged(1)
    } else if (data.action === 'VIDEO_END' && playing) {
      playing = false
      clearTimeout(confirmation)
      stateRequest = undefined
      endTimer = setTimeout(() => {
        if (!closed) ended()
      }, 500)
    } else if (data.action === 'error' || data.action === 'VIDEO_AUTOPLAY_BLOCKED') {
      playing = false
      clearTimeout(confirmation)
      stateRequest = undefined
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
      progress(info)
    } else if (data.event !== 'onStateChange') return
    const state = data.event === 'onStateChange' ? info : info?.playerState
    if (state === 0 && playing) {
      playing = false
      clearTimeout(timeout)
      ended()
    } else if (state === 1 || state === 2) {
      if (state === 1) playing = true
      clearTimeout(timeout)
      status(state === 1 ? '暂无同步歌词' : '已暂停，可在手机上继续播放', state === 2)
    }
  }
  if (tencent) {
    window.addEventListener('message', receive)
    timeout = setTimeout(() => status('未检测到播放，请检查大屏', false), 10000)
  } else {
    window.addEventListener('message', receive)
    const listen = () => post({ event: 'listening' })
    frame.onload = () => {
      if (!ready) listen()
    }
    timer = setInterval(listen, 350)
    timeout = setTimeout(() => {
      clearInterval(timer)
      status(
        ready ? '请在大屏视频中点击播放，或切歌' : '请点击视频播放，或在手机上切歌',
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
