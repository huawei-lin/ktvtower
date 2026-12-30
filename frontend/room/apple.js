import { lookup } from './picker.js'
import { reportEvent } from './telemetry.js'

const SDK_URL = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js'
const REMEMBER_KEY = 'ktvtower.apple.v1'

let sdkPromise

function isRemembered() {
  try {
    return localStorage.getItem(REMEMBER_KEY) === '1'
  } catch {
    return false
  }
}

function setRemembered(value) {
  try {
    if (value) localStorage.setItem(REMEMBER_KEY, '1')
    else localStorage.removeItem(REMEMBER_KEY)
  } catch {
    // Storage may be disabled by the browser.
  }
}

function loadSdk() {
  if (window.MusicKit) return Promise.resolve(window.MusicKit)
  if (sdkPromise) return sdkPromise
  sdkPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-musickit]')
    const script = existing || document.createElement('script')
    let settled = false
    const done = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      document.removeEventListener('musickitloaded', ready)
      fn(value)
    }
    const ready = () => {
      if (window.MusicKit) done(resolve, window.MusicKit)
    }
    const timer = setTimeout(() => {
      script.remove()
      sdkPromise = null
      done(reject, Error('Apple Music 组件加载超时，请检查网络后重试'))
    }, 12000)
    document.addEventListener('musickitloaded', ready)
    script.onload = ready
    script.onerror = () => {
      script.remove()
      sdkPromise = null
      done(reject, Error('无法加载 Apple Music 播放组件'))
    }
    if (!existing) {
      script.dataset.musickit = '1'
      script.async = true
      script.crossOrigin = 'anonymous'
      script.src = SDK_URL
      document.head.append(script)
    }
  })
  return sdkPromise
}

function statesOf(kit) {
  return (
    kit?.PlaybackStates || {
      none: 0,
      loading: 1,
      playing: 2,
      paused: 3,
      stopped: 4,
      ended: 5,
      seeking: 6,
      waiting: 8,
      stalled: 9,
      completed: 10,
    }
  )
}

function setReferrerPolicy(value) {
  for (const el of document.querySelectorAll('meta[name="referrer"]')) el.remove()
  const meta = document.createElement('meta')
  meta.name = 'referrer'
  meta.content = value
  document.head.append(meta)
}

function normalizeStorefront(value) {
  return typeof value === 'string' && /^[a-z]{2}$/i.test(value) ? value.toLowerCase() : 'us'
}

export function createApple() {
  let instance = null
  let tokenExpires = 0
  let storefront = ''
  let busy = false
  let restoring = null

  async function ensureConfigured() {
    const kit = await loadSdk()
    if (instance && tokenExpires - 5 * 60 * 1000 > Date.now()) return { kit, music: instance }
    const { token, expires } = await lookup('apple/token')
    if (!token) throw Error('服务端未配置 Apple Music')
    await kit.configure({
      developerToken: token,
      app: { name: 'KTV Tower', build: '1.0' },
    })
    instance = kit.getInstance()
    tokenExpires = Number.isFinite(expires) ? expires : Date.now() + 5 * 60 * 60 * 1000
    return { kit, music: instance }
  }

  async function verifySubscription(music) {
    const subscribed =
      typeof music.hasMusicSubscription === 'function'
        ? await music.hasMusicSubscription().catch(() => null)
        : null
    if (
      subscribed === false ||
      music.previewOnly === true ||
      music.subscriptionStatus === 'inactive'
    ) {
      await music.unauthorize?.().catch(() => {})
      setRemembered(false)
      return false
    }
    storefront = normalizeStorefront(music.storefrontCountryCode || music.storefrontId)
    return true
  }

  return {
    get authorized() {
      return Boolean(instance?.isAuthorized && !instance?.previewOnly)
    },
    get remembered() {
      return isRemembered()
    },
    get storefront() {
      return (
        storefront || normalizeStorefront(instance?.storefrontCountryCode || instance?.storefrontId)
      )
    },
    get busy() {
      return busy
    },
    async restore() {
      if (this.authorized) return { storefront: this.storefront }
      if (!isRemembered()) return null
      if (restoring) return restoring
      restoring = (async () => {
        try {
          const { music } = await ensureConfigured()
          if (!music.isAuthorized) {
            setRemembered(false)
            return null
          }
          if (!(await verifySubscription(music))) return null
          return { storefront }
        } catch {
          tokenExpires = 0
          return null
        } finally {
          restoring = null
        }
      })()
      return restoring
    },
    async connect() {
      if (busy) throw Error('正在连接 Apple Music…')
      busy = true
      let noSub = false
      try {
        const { music } = await ensureConfigured()
        // Apple's authorize.music.apple.com popup reads document.referrer to store the
        // opener origin in sessionStorage and initialize its postMessage Dispatch bridge.
        setReferrerPolicy('strict-origin-when-cross-origin')
        try {
          await music.authorize()
        } finally {
          setReferrerPolicy('no-referrer')
        }
        if (!music.isAuthorized) throw Error('未完成 Apple Music 授权')
        if (!(await verifySubscription(music))) {
          noSub = true
          reportEvent('am_no_sub')
          throw Error('需要有效的 Apple Music 订阅才能完整播放，请先开通订阅后再登录。')
        }
        setRemembered(true)
        reportEvent('am_auth_ok')
        return { storefront }
      } catch (err) {
        tokenExpires = 0
        if (!noSub) reportEvent('am_auth_fail')
        throw err
      } finally {
        busy = false
      }
    },
    async disconnect() {
      storefront = ''
      setRemembered(false)
      if (!instance) return
      try {
        await instance.stop?.()
      } catch {
        // Ignore stop errors while disconnecting.
      }
      try {
        await instance.unauthorize?.()
      } catch {
        // Ignore unauthorize errors.
      }
    },
    async playTrack(track, startAt, volume, changed, ended, onError, onStarted) {
      if (!instance?.isAuthorized || instance.previewOnly === true)
        throw Error('请先在房间设置中登录已订阅的 Apple Music 账号')
      const music = instance
      const States = statesOf(window.MusicKit)
      const songId = track.id.slice(3)
      let closed = false,
        playing = false,
        didEnd = false,
        reportedPlay = false,
        seekApplied = !(startAt > 0)

      const player = {
        position: startAt || 0,
        duration: Number.isFinite(track.duration) && track.duration > 0 ? track.duration : 0,
        timed: false,
        paused: false,
        error: '',
        notice: '正在加载 Apple Music…',
        play() {
          if (!closed) music.play?.().catch(() => {})
        },
        pause() {
          if (!closed) music.pause?.()
        },
        restart() {
          if (closed) return
          Promise.resolve(music.seekToTime?.(0))
            .then(() => {
              if (!closed) return music.play?.()
            })
            .catch(() => {})
        },
        seek(sec) {
          if (closed || !Number.isFinite(sec)) return
          Promise.resolve(music.seekToTime?.(Math.max(0, sec))).catch(() => {})
        },
        volume(value) {
          if (closed || !Number.isFinite(value)) return
          music.volume = Math.max(0, Math.min(1, value))
        },
        destroy() {
          if (closed) return
          closed = true
          music.removeEventListener?.('playbackTimeDidChange', onTime)
          music.removeEventListener?.('playbackStateDidChange', onState)
          music.removeEventListener?.('mediaPlaybackError', onMediaError)
          Promise.resolve(music.stop?.()).catch(() => {})
        },
      }

      function syncMetrics(ev) {
        const current = ev?.currentPlaybackTime ?? music.currentPlaybackTime
        const total =
          ev?.currentPlaybackDuration ??
          music.currentPlaybackDuration ??
          (music.nowPlayingItem?.attributes?.durationInMillis
            ? music.nowPlayingItem.attributes.durationInMillis / 1000
            : 0)
        const prevSec = Math.floor(player.position)
        const prevDur = player.duration
        const prevTimed = player.timed
        if (Number.isFinite(total) && total > 0) player.duration = total
        if (Number.isFinite(current) && current >= 0) {
          player.position = current
          player.timed = true
        }
        return (
          prevSec !== Math.floor(player.position) ||
          prevDur !== player.duration ||
          prevTimed !== player.timed
        )
      }

      function onTime(ev) {
        if (closed) return
        if (music.previewOnly === true) {
          playing = false
          player.paused = true
          player.error = '当前账号无有效 Apple Music 订阅（仅可试听 30 秒）'
          music.pause?.()
          reportEvent('err_am_sub')
          onError?.(player.error)
          return
        }
        if (syncMetrics(ev)) changed()
      }

      function onState(ev) {
        if (closed) return
        const state = ev?.state ?? music.playbackState
        syncMetrics(ev)
        if (state === States.playing) {
          playing = true
          if (!reportedPlay) {
            reportedPlay = true
            reportEvent('play_am')
            onStarted?.()
          }
          player.paused = false
          player.error = ''
          player.notice = ''
          if (!seekApplied && startAt > 0) {
            seekApplied = true
            Promise.resolve(music.seekToTime?.(startAt)).catch(() => {})
          }
          changed()
        } else if (state === States.paused) {
          player.paused = true
          player.notice = '已暂停，可在手机上继续播放'
          changed()
        } else if ((state === States.completed || state === States.ended) && playing && !didEnd) {
          playing = false
          didEnd = true
          reportEvent('end_am')
          ended()
        }
      }

      function onMediaError() {
        if (closed) return
        playing = false
        player.paused = true
        player.error = 'Apple Music 曲目播放失败，请切歌或重试'
        player.notice = player.error
        reportEvent('err_am_play')
        onError?.(player.error)
      }

      music.addEventListener?.('playbackTimeDidChange', onTime)
      music.addEventListener?.('playbackStateDidChange', onState)
      music.addEventListener?.('mediaPlaybackError', onMediaError)

      try {
        player.volume(volume)
        await music.setQueue({ song: songId, startPlaying: true })
        if (!closed && music.playbackState !== States.playing) {
          await music.play?.()
        }
        if (!closed) {
          if (!player.timed) syncMetrics()
          if (music.playbackState === States.playing) {
            playing = true
            if (!reportedPlay) {
              reportedPlay = true
              reportEvent('play_am')
            }
            player.paused = false
            player.notice = ''
          }
        }
        return player
      } catch (err) {
        reportEvent('err_am_play')
        player.destroy()
        throw err
      }
    },
  }
}
