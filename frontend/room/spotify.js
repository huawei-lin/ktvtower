import { editionQuery } from '../../shared/edition.js'
import { validArtwork, validQuery } from '../../shared/media.js'
import { routes } from '../routes.js'
import { reportEvent } from './telemetry.js'

const SDK_URL = 'https://sdk.scdn.co/spotify-player.js'
const AUTH_URL = 'https://accounts.spotify.com/authorize'
const TOKEN_URL = 'https://accounts.spotify.com/api/token'
const API_URL = 'https://api.spotify.com/v1'
const STORAGE_KEY = 'ktvtower.spotify.v1'
const AUTH_CHANNEL = 'ktv-spotify-auth'
const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-modify-playback-state',
  'user-read-playback-state',
]

let sdkPromise

function base64Url(bytes) {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '')
}

function randomToken(bytes = 32) {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return base64Url(buf)
}

export async function pkceChallenge(verifier) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64Url(new Uint8Array(digest))
}

function readStored() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    if (
      !data ||
      typeof data.accessToken !== 'string' ||
      typeof data.clientId !== 'string' ||
      !Number.isFinite(data.expiresAt)
    )
      return null
    return data
  } catch {
    return null
  }
}

function writeStored(data) {
  try {
    if (data) localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage may be disabled by the browser.
  }
}

function pickArtwork(images) {
  if (!Array.isArray(images) || !images.length) return undefined
  const sorted = [...images].sort(
    (a, b) => Math.abs((a.width || 0) - 300) - Math.abs((b.width || 0) - 300)
  )
  for (const img of sorted) {
    if (validArtwork(img?.url)) return img.url
  }
}

export function mapSpotifyItems(items) {
  const tracks = []
  for (const item of items || []) {
    if (!item || typeof item.id !== 'string' || !/^[A-Za-z0-9]{22}$/.test(item.id)) continue
    if (item.is_playable === false || item.is_local) continue
    const title = typeof item.name === 'string' ? item.name.trim() : ''
    if (!title) continue
    const artist = Array.isArray(item.artists)
      ? item.artists
          .map((a) => a?.name)
          .filter(Boolean)
          .join(' / ')
      : ''
    const artwork = pickArtwork(item.album?.images)
    const duration =
      Number.isFinite(item.duration_ms) && item.duration_ms > 0
        ? Math.round(item.duration_ms / 1000)
        : undefined
    tracks.push({
      id: 'sp:' + item.id,
      title,
      artist: artist || 'Spotify',
      ...(artwork ? { artwork } : {}),
      ...(duration ? { duration } : {}),
    })
  }
  return tracks
}

function loadSdk() {
  if (window.Spotify?.Player) return Promise.resolve(window.Spotify)
  if (sdkPromise) return sdkPromise
  sdkPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-spotify-sdk]')
    const script = existing || document.createElement('script')
    let settled = false
    const previousReady = window.onSpotifyWebPlaybackSDKReady
    const done = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn(value)
    }
    const ready = () => {
      if (window.Spotify?.Player) done(resolve, window.Spotify)
    }
    window.onSpotifyWebPlaybackSDKReady = () => {
      previousReady?.()
      ready()
    }
    const timer = setTimeout(() => {
      script.remove()
      sdkPromise = null
      done(reject, Error('Spotify 播放组件加载超时，请检查网络后重试'))
    }, 12000)
    script.onload = ready
    script.onerror = () => {
      script.remove()
      sdkPromise = null
      done(reject, Error('无法加载 Spotify 播放组件'))
    }
    if (!existing) {
      script.dataset.spotifySdk = '1'
      script.async = true
      script.src = SDK_URL
      document.head.append(script)
    }
  })
  return sdkPromise
}

export function createSpotify() {
  let session = null
  let sdkPlayer = null
  let deviceId = ''
  let deviceConnecting = null
  let busy = false
  let restoring = null
  let rateLimitedUntil = 0

  function clearSession() {
    session = null
    writeStored(null)
  }

  async function requestToken(params) {
    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams(params),
    })
    if (!response.ok) throw Error('Spotify 令牌获取失败，请重新登录')
    const data = await response.json()
    if (!data?.access_token) throw Error('Spotify 令牌无效，请重新登录')
    return data
  }

  async function ensureToken(forceRefresh = false) {
    const current = session || readStored()
    if (!current) throw Error('请先在房间设置中登录 Spotify')
    session = current
    if (!forceRefresh && current.expiresAt - 60000 > Date.now()) return current.accessToken
    if (!current.refreshToken) {
      clearSession()
      throw Error('Spotify 登录已过期，请重新登录')
    }
    try {
      const data = await requestToken({
        client_id: current.clientId,
        grant_type: 'refresh_token',
        refresh_token: current.refreshToken,
      })
      session = {
        clientId: current.clientId,
        accessToken: data.access_token,
        refreshToken: data.refresh_token || current.refreshToken,
        expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
        product: current.product,
      }
      writeStored(session)
      return session.accessToken
    } catch {
      clearSession()
      throw Error('Spotify 登录已过期，请重新登录')
    }
  }

  async function apiFetch(path, options = {}, retried = false) {
    const token = await ensureToken(retried)
    const response = await fetch(API_URL + path, {
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      ...options,
      headers: {
        Authorization: 'Bearer ' + token,
        ...options.headers,
      },
    })
    if (response.status === 401 && !retried) return apiFetch(path, options, true)
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get('Retry-After')) || 30
      rateLimitedUntil = Date.now() + Math.min(retryAfter, 120) * 1000
    }
    return response
  }

  async function verifyPremium() {
    const response = await apiFetch('/me', { signal: AbortSignal.timeout(8000) })
    if (!response.ok) throw Error('无法验证 Spotify 账号状态，请重试')
    const profile = await response.json()
    if (profile?.product !== 'premium') {
      clearSession()
      return false
    }
    if (session) {
      session.product = 'premium'
      writeStored(session)
    }
    return true
  }

  async function ensureDevice(initialVolume = 1) {
    if (sdkPlayer && deviceId) return { sdkPlayer, deviceId }
    if (deviceConnecting) return deviceConnecting
    deviceConnecting = (async () => {
      const Spotify = await loadSdk()
      const player = new Spotify.Player({
        name: 'KTV Tower',
        getOAuthToken: (cb) => {
          ensureToken()
            .then((token) => cb(token))
            .catch(() => cb(''))
        },
        volume: Math.max(0, Math.min(1, initialVolume)),
      })
      const id = await new Promise((resolve, reject) => {
        let settled = false
        const done = (fn, value) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          fn(value)
        }
        const timer = setTimeout(() => done(reject, Error('Spotify 播放器连接超时，请重试')), 12000)
        player.addListener('ready', ({ device_id }) => done(resolve, device_id))
        player.addListener('initialization_error', ({ message }) =>
          done(reject, Error(message || 'Spotify 播放器初始化失败'))
        )
        player.addListener('authentication_error', ({ message }) =>
          done(reject, Error(message || 'Spotify 授权已失效，请重新登录'))
        )
        player.addListener('account_error', () =>
          done(reject, Error('需要有效的 Spotify Premium 订阅才能完整播放'))
        )
        Promise.resolve(player.connect()).then(
          (ok) => {
            if (ok === false) done(reject, Error('无法连接 Spotify 播放器'))
          },
          (err) => done(reject, err)
        )
      })
      sdkPlayer = player
      deviceId = id
      player.addListener('not_ready', ({ device_id }) => {
        if (deviceId === device_id) deviceId = ''
        if (sdkPlayer === player) {
          sdkPlayer = null
          try {
            player.disconnect?.()
          } catch {
            // Ignore disconnect errors when the device already went offline.
          }
        }
      })
      return { sdkPlayer, deviceId }
    })().finally(() => {
      deviceConnecting = null
    })
    return deviceConnecting
  }

  function openAuthPopup(authUrl, expectedState) {
    const popup = window.open(authUrl, 'ktv-spotify-auth', 'popup=yes,width=520,height=720')
    if (!popup) throw Error('浏览器拦截了登录弹窗，请允许弹出窗口后重试')
    return new Promise((resolve, reject) => {
      let settled = false
      let closedAt = 0
      const channel =
        typeof BroadcastChannel === 'function' ? new BroadcastChannel(AUTH_CHANNEL) : null
      const cleanup = () => {
        window.removeEventListener('message', onMessage)
        channel?.close()
        clearInterval(poll)
        clearTimeout(timeout)
      }
      const finish = (fn, value) => {
        if (settled) return
        settled = true
        cleanup()
        try {
          if (!popup.closed) popup.close()
        } catch {
          // Ignore popup close failures.
        }
        fn(value)
      }
      const handle = (data) => {
        if (!data || data.type !== AUTH_CHANNEL || data.state !== expectedState) return
        if (data.error) return finish(reject, Error('未完成 Spotify 授权'))
        if (data.code) return finish(resolve, data.code)
      }
      const onMessage = (event) => {
        if (event.origin !== location.origin) return
        handle(event.data)
      }
      window.addEventListener('message', onMessage)
      if (channel) channel.onmessage = (event) => handle(event.data)
      const poll = setInterval(() => {
        if (popup.closed) {
          if (!closedAt) closedAt = Date.now()
          else if (Date.now() - closedAt >= 1500) finish(reject, Error('未完成 Spotify 授权'))
        }
      }, 300)
      const timeout = setTimeout(() => finish(reject, Error('Spotify 授权超时，请重试')), 180000)
    })
  }

  return {
    get authorized() {
      return Boolean(session?.accessToken && session?.product === 'premium')
    },
    get remembered() {
      return Boolean(readStored())
    },
    get busy() {
      return busy
    },
    async restore() {
      if (this.authorized) return true
      const stored = readStored()
      if (!stored) return false
      if (restoring) return restoring
      restoring = (async () => {
        try {
          session = stored
          await ensureToken()
          const ok = await verifyPremium()
          return ok
        } catch {
          clearSession()
          return false
        } finally {
          restoring = null
        }
      })()
      return restoring
    },
    async connect() {
      if (busy) throw Error('正在连接 Spotify…')
      busy = true
      let noSub = false
      try {
        const cfgRes = await fetch('/api/spotify/config', {
          credentials: 'omit',
          cache: 'no-store',
          signal: AbortSignal.timeout(7500),
        })
        if (!cfgRes.ok) throw Error('服务端未配置 Spotify')
        const { clientId } = await cfgRes.json()
        if (!clientId) throw Error('服务端未配置 Spotify')
        const verifier = randomToken(48)
        const challenge = await pkceChallenge(verifier)
        const state = randomToken(18)
        const redirectUri = location.origin + routes.spotifyCallback
        const authUrl =
          AUTH_URL +
          '?' +
          new URLSearchParams({
            client_id: clientId,
            response_type: 'code',
            redirect_uri: redirectUri,
            scope: SCOPES.join(' '),
            code_challenge_method: 'S256',
            code_challenge: challenge,
            state,
          })
        const code = await openAuthPopup(authUrl, state)
        const data = await requestToken({
          client_id: clientId,
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        })
        session = {
          clientId,
          accessToken: data.access_token,
          refreshToken: data.refresh_token || '',
          expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
          product: '',
        }
        writeStored(session)
        if (!(await verifyPremium())) {
          noSub = true
          reportEvent('sp_no_sub')
          throw Error('需要有效的 Spotify Premium 订阅才能完整播放，请先开通订阅后再登录。')
        }
        await ensureDevice()
        reportEvent('sp_auth_ok')
        return true
      } catch (err) {
        if (!noSub) reportEvent('sp_auth_fail')
        throw err
      } finally {
        busy = false
      }
    },
    async disconnect() {
      clearSession()
      deviceId = ''
      const old = sdkPlayer
      sdkPlayer = null
      if (old) {
        try {
          await old.pause?.()
        } catch {
          // Ignore pause errors on disconnect.
        }
        try {
          old.disconnect?.()
        } catch {
          // Ignore disconnect errors.
        }
      }
    },
    async search(query, signal) {
      if (!this.authorized || !validQuery(query)) return { tracks: [] }
      if (Date.now() < rateLimitedUntil) return { tracks: [], limited: true }
      const { title, preference } = editionQuery(query)
      const backing =
        preference === 'karaoke'
          ? query
          : title + (/\p{Script=Han}/u.test(title) ? ' 伴奏' : ' karaoke')
      const terms = [...new Set([title, backing].filter(validQuery))]
      const responses = await Promise.allSettled(
        terms.map(async (term) => {
          const response = await apiFetch(
            '/search?' +
              new URLSearchParams({
                q: term,
                type: 'track',
                limit: '10',
                market: 'from_token',
              }),
            { signal }
          )
          if (response.status === 429) return { tracks: [], limited: true }
          if (!response.ok) throw Error('Spotify 搜索失败')
          const data = await response.json()
          return { tracks: mapSpotifyItems(data?.tracks?.items) }
        })
      )
      const tracks = [
        ...new Map(responses.flatMap((r) => r.value?.tracks || []).map((t) => [t.id, t])).values(),
      ]
      const limited = responses.some((r) => r.value?.limited)
      const partial = responses.some((r) => r.status === 'rejected')
      return { tracks, limited, partial }
    },
    async playTrack(track, startAt, volume, changed, ended, onError, onStarted) {
      if (!this.authorized) throw Error('请先在房间设置中登录 Spotify Premium 账号')
      const { sdkPlayer: device, deviceId: activeDevice } = await ensureDevice(volume)
      const trackId = track.id.slice(3)
      const trackUri = 'spotify:track:' + trackId
      let closed = false,
        playing = false,
        didEnd = false,
        reportedPlay = false,
        manualPause = false,
        transferred = false,
        lastSyncAt = performance.now(),
        basePosition = startAt || 0

      async function startOnDevice(posSec) {
        const targetDevice = deviceId || activeDevice
        const response = await apiFetch(
          '/me/player/play?' + new URLSearchParams({ device_id: targetDevice }),
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(10000),
            body: JSON.stringify({
              uris: [trackUri],
              position_ms: Math.max(0, Math.round((posSec || 0) * 1000)),
            }),
          }
        )
        if (!response.ok && response.status !== 204) {
          throw Error(
            response.status === 403
              ? '需要有效的 Spotify Premium 订阅才能完整播放'
              : 'Spotify 曲目播放失败，请切歌或重试'
          )
        }
      }

      const player = {
        position: startAt || 0,
        duration: Number.isFinite(track.duration) && track.duration > 0 ? track.duration : 0,
        timed: false,
        paused: false,
        error: '',
        notice: '正在加载 Spotify…',
        play() {
          if (closed) return
          manualPause = false
          if (transferred) {
            transferred = false
            startOnDevice(player.position).catch(() => {})
            return
          }
          Promise.resolve(device.resume?.()).catch(() => {})
        },
        pause() {
          if (closed) return
          manualPause = true
          Promise.resolve(device.pause?.()).catch(() => {})
        },
        restart() {
          if (closed) return
          manualPause = false
          Promise.resolve(device.seek?.(0))
            .then(() => {
              if (!closed) return device.resume?.()
            })
            .catch(() => {})
        },
        seek(sec) {
          if (closed || !Number.isFinite(sec)) return
          const target = Math.max(0, sec)
          basePosition = player.position = target
          lastSyncAt = performance.now()
          Promise.resolve(device.seek?.(Math.round(target * 1000))).catch(() => {})
        },
        volume(value) {
          if (closed || !Number.isFinite(value)) return
          Promise.resolve(device.setVolume?.(Math.max(0, Math.min(1, value)))).catch(() => {})
        },
        destroy() {
          if (closed) return
          closed = true
          clearInterval(clock)
          device.removeListener?.('player_state_changed', onState)
          device.removeListener?.('account_error', onAccountError)
          device.removeListener?.('playback_error', onPlaybackError)
          device.removeListener?.('authentication_error', onAuthError)
          Promise.resolve(device.pause?.()).catch(() => {})
        },
      }

      const clock = setInterval(() => {
        if (closed || player.paused || !playing) return
        const next = basePosition + (performance.now() - lastSyncAt) / 1000
        player.position = player.duration > 0 ? Math.min(player.duration, next) : next
        player.timed = true
        changed()
      }, 250)

      function onState(state) {
        if (closed) return
        if (!state) {
          // Playback moved to another browser or Spotify app on this account.
          if (playing) {
            playing = false
            transferred = true
            player.paused = true
            player.notice = '已暂停，可在手机上继续播放'
            changed()
          }
          return
        }
        const currentTrack = state.track_window?.current_track
        const previousTracks = state.track_window?.previous_tracks || []
        const isCurrent = currentTrack?.uri === trackUri
        const movedToPrevious = previousTracks.some((t) => t?.uri === trackUri)
        if (
          playing &&
          !didEnd &&
          !manualPause &&
          state.paused &&
          state.position === 0 &&
          (movedToPrevious || !currentTrack || (isCurrent && basePosition > 1))
        ) {
          playing = false
          didEnd = true
          reportEvent('end_sp')
          ended()
          return
        }
        if (!isCurrent) return
        const pos = Number.isFinite(state.position) ? state.position / 1000 : player.position
        const dur =
          Number.isFinite(state.duration) && state.duration > 0 ? state.duration / 1000 : 0
        if (dur > 0) player.duration = dur
        basePosition = player.position = Math.max(0, pos)
        lastSyncAt = performance.now()
        player.timed = true
        if (!state.paused) {
          playing = true
          manualPause = false
          if (!reportedPlay) {
            reportedPlay = true
            reportEvent('play_sp')
            onStarted?.()
          }
          player.paused = false
          player.error = ''
          player.notice = ''
        } else {
          player.paused = true
          player.notice = '已暂停，可在手机上继续播放'
        }
        changed()
      }

      function onAccountError() {
        if (closed) return
        playing = false
        player.paused = true
        player.error = '当前账号无有效 Spotify Premium 订阅'
        player.notice = player.error
        reportEvent('err_sp_sub')
        onError?.(player.error)
      }

      function onAuthError() {
        if (closed) return
        playing = false
        player.paused = true
        player.error = 'Spotify 授权已失效，请在房间设置中重新登录'
        player.notice = player.error
        reportEvent('err_sp_play')
        onError?.(player.error)
      }

      function onPlaybackError() {
        if (closed) return
        playing = false
        player.paused = true
        player.error = 'Spotify 曲目播放失败，请切歌或重试'
        player.notice = player.error
        reportEvent('err_sp_play')
        onError?.(player.error)
      }

      device.addListener?.('player_state_changed', onState)
      device.addListener?.('account_error', onAccountError)
      device.addListener?.('playback_error', onPlaybackError)
      device.addListener?.('authentication_error', onAuthError)

      try {
        player.volume(volume)
        await startOnDevice(startAt)
        return player
      } catch (err) {
        reportEvent('err_sp_play')
        player.destroy()
        throw err
      }
    },
  }
}
