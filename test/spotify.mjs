import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { observe } from './controls.mjs'
import { identify, mockArt } from './phone.mjs'
import { mockCatalog } from './silence.mjs'

const site = process.env.TEST_SITE || 'https://127.0.0.1:8848/'
const browser = await chromium.launch()

const mockSdkSource = `
window.Spotify = {
  Player: class MockSpotifyPlayer {
    constructor(opts) {
      this.opts = opts
      this.listeners = new Map()
      this.volume = opts.volume ?? 1
      this.paused = true
      this.position = 0
      this.duration = 200000
      this.currentUri = ''
      window.__mockSpotify = this
    }
    addListener(event, fn) {
      if (!this.listeners.has(event)) this.listeners.set(event, new Set())
      this.listeners.get(event).add(fn)
    }
    removeListener(event, fn) {
      this.listeners.get(event)?.delete(fn)
    }
    emit(event, payload) {
      for (const fn of [...(this.listeners.get(event) || [])]) fn(payload)
    }
    async connect() {
      setTimeout(() => this.emit('ready', { device_id: 'mock-spotify-device-1' }), 20)
      return true
    }
    disconnect() {
      this.disconnected = true
    }
    async setVolume(v) {
      this.volume = v
    }
    async pause() {
      this.paused = true
      this.emitState()
    }
    async resume() {
      this.paused = false
      this.emitState()
    }
    async seek(ms) {
      this.position = ms
      this.emitState()
    }
    startTrack(uri, posMs = 0) {
      this.currentUri = uri
      this.position = posMs
      this.paused = false
      this.emitState()
    }
    finishTrack() {
      const done = this.currentUri
      this.paused = true
      this.position = 0
      this.emit('player_state_changed', {
        paused: true,
        position: 0,
        duration: this.duration,
        track_window: {
          current_track: null,
          previous_tracks: [{ uri: done }],
        },
      })
    }
    emitState() {
      this.emit('player_state_changed', {
        paused: this.paused,
        position: this.position,
        duration: this.duration,
        track_window: {
          current_track: this.currentUri ? { uri: this.currentUri } : null,
          previous_tracks: [],
        },
      })
    }
  }
}
window.onSpotifyWebPlaybackSDKReady?.()
`

const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
)

let hostCtx, phoneCtx
try {
  hostCtx = await browser.newContext({ ignoreHTTPSErrors: true })
  phoneCtx = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  const host = await hostCtx.newPage()
  const phone = await phoneCtx.newPage()
  await observe(host)
  await observe(phone)
  await mockArt(host)
  await mockArt(phone)
  await mockCatalog(host)
  await mockCatalog(phone)

  let accountProduct = 'free'
  const playedUris = []

  // Intercept Spotify auth popup redirect to exercise the real /spotify-callback page.
  await hostCtx.route('https://accounts.spotify.com/authorize**', (route) => {
    const u = new URL(route.request().url())
    const redirectUri = u.searchParams.get('redirect_uri')
    const state = u.searchParams.get('state')
    assert.ok(u.searchParams.get('code_challenge'), 'PKCE code_challenge required')
    assert.equal(u.searchParams.get('code_challenge_method'), 'S256')
    const cb = new URL(redirectUri)
    cb.searchParams.set('code', 'mock-auth-code')
    cb.searchParams.set('state', state)
    route.fulfill({ status: 302, headers: { Location: cb.href } })
  })

  await host.route('**/api/sources', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ youtube: true, apple: true, jamendo: false, spotify: true }),
    })
  )
  await host.route('**/api/spotify/config', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ clientId: 'testspotifyclientid123456' }),
    })
  )
  await host.route('https://accounts.spotify.com/api/token', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        access_token: 'mock-access-token',
        refresh_token: 'mock-refresh-token',
        expires_in: 3600,
      }),
    })
  )
  await host.route('https://api.spotify.com/v1/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ product: accountProduct }),
    })
  )
  await host.route('https://api.spotify.com/v1/search**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        tracks: {
          items: [
            {
              id: '4cOdK2wGLETKBW3PvgPWqT',
              name: '星光测试',
              artists: [{ name: '测试歌手' }],
              duration_ms: 200000,
              is_playable: true,
              album: {
                images: [
                  {
                    width: 300,
                    url: 'https://i.scdn.co/image/ab67616d00001e02222222222222222222222222',
                  },
                ],
              },
            },
            {
              id: '7ouMYWpwJ422jRcDASZB7P',
              name: '第二首测试',
              artists: [{ name: '测试歌手' }],
              duration_ms: 190000,
              is_playable: true,
              album: {
                images: [
                  {
                    width: 300,
                    url: 'https://i.scdn.co/image/ab67616d00001e02333333333333333333333333',
                  },
                ],
              },
            },
          ],
        },
      }),
    })
  )
  await host.route('https://api.spotify.com/v1/me/player/play**', async (route) => {
    const body = JSON.parse(route.request().postData() || '{}')
    const uri = body.uris?.[0] || ''
    playedUris.push(uri)
    await host
      .evaluate(({ uri, pos }) => window.__mockSpotify?.startTrack(uri, pos), {
        uri,
        pos: body.position_ms || 0,
      })
      .catch(() => {})
    await route.fulfill({ status: 204 })
  })
  await host.route('https://sdk.scdn.co/spotify-player.js', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: mockSdkSource })
  )
  await host.route('https://lrclib.net/api/search**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          trackName: '星光测试',
          artistName: '测试歌手',
          duration: 200,
          syncedLyrics: '[00:00.00]第一句星光歌词\n[00:10.00]第二句星光歌词',
        },
      ]),
    })
  )
  for (const p of [host, phone]) {
    await p.route('https://i.scdn.co/**', (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: tinyPng })
    )
  }

  // Create room and connect phone
  await host.goto(site)
  await host.click('#createRoom')
  await host.waitForSelector('#pin:visible')
  const qrData = await host.locator('#pinCode').evaluate((el) => el.toDataURL().split(',')[1])
  const { data, width, height } = PNG.sync.read(Buffer.from(qrData, 'base64'))
  const invite = jsQR(data, width, height).data
  await phone.goto(invite)
  await identify(phone, '绿标歌手')

  // 1. Free account must be rejected from enabling Spotify
  await host.click('#settings')
  await host.waitForSelector('#spotifyLogin:visible')
  assert.equal(await host.isVisible('#sourceSP'), false)
  await host.click('#spotifyLogin')
  await host
    .locator('#spotifyStatus')
    .filter({ hasText: /Spotify Premium/ })
    .waitFor()
  assert.equal(await host.isVisible('#sourceSP'), false)
  assert.equal(await host.evaluate(() => localStorage.getItem('ktvtower.spotify.v1')), null)

  // 2. Premium account succeeds via OAuth PKCE popup without disrupting room or phone
  accountProduct = 'premium'
  await host.click('#spotifyLogin')
  await host.waitForSelector('#sourceSP:checked')
  await host.waitForSelector('#spotifyLogout:visible')
  assert.equal(await phone.textContent('#presence'), '已连接')

  // Verify settings layout has zero horizontal overflow at narrow 320px and desktop 1280px
  for (const [w, h] of [
    [320, 568],
    [1280, 720],
  ]) {
    await host.setViewportSize({ width: w, height: h })
    assert.ok(
      await host.evaluate(() => {
        const panel = document.getElementById('panel')
        return panel.scrollWidth <= panel.clientWidth + 1
      }),
      `Settings overflow with Spotify enabled at ${w}x${h}`
    )
  }
  await host.click('#close')

  // 3. Phone searches Spotify, sees album artwork & Spotify badge, queues 2 tracks
  await phone.fill('#search', '星光测试')
  await phone.click('#onlineSearch')
  const firstTrack = phone.getByRole('button', { name: /点歌 星光测试 .*Spotify/ })
  const secondTrack = phone.getByRole('button', { name: /点歌 第二首测试 .*Spotify/ })
  await firstTrack.waitFor()
  await phone.waitForFunction(() => {
    const img = document.querySelector('#songs .row img[src^="https://i.scdn.co/image/"]')
    return !!(img && img.complete && img.naturalWidth > 0)
  })
  await firstTrack.click()
  await secondTrack.click()

  // 4. Big screen plays Spotify track, displays LRCLIB synced lyrics, and allows interactions
  await host.waitForFunction(() => document.body.classList.contains('theater'))
  await host.locator('#line').filter({ hasText: '第一句星光歌词' }).waitFor()
  assert.equal(playedUris[0], 'spotify:track:4cOdK2wGLETKBW3PvgPWqT')

  // Phone Lyrics tab receives synced lyrics
  await phone.click('#lyricsTab')
  await phone.locator('#phoneLyrics').filter({ hasText: '第一句星光歌词' }).waitFor()

  // Phone Now Playing controls (pause, resume, restart) & live comment during Spotify playback
  await phone.click('#nowPlaying')
  await phone.waitForSelector('#commentText:enabled')
  await phone.fill('#commentText', '现场太棒了')
  await phone.click('#sendComment')
  await host.locator('#danmaku').filter({ hasText: '现场太棒了' }).waitFor()
  await phone.click('#toggleControls')
  await phone.locator('#remote [data-cmd="play"]').click()
  await host.waitForFunction(() => window.__mockSpotify?.paused === true)
  await phone.locator('#remote [data-cmd="play"]').click()
  await host.waitForFunction(() => window.__mockSpotify?.paused === false)
  await phone.locator('#remote [data-cmd="restart"]').click()
  await host.waitForFunction(() => window.__mockSpotify?.position === 0)
  await phone.click('#close')

  // 5. Track end automatically advances to the second queued Spotify track
  await host.evaluate(() => window.__mockSpotify.finishTrack())
  await host.waitForFunction(() => document.querySelector('#mvTitle')?.textContent === '第二首测试')
  await host.waitForFunction(
    () => window.__mockSpotify?.currentUri === 'spotify:track:7ouMYWpwJ422jRcDASZB7P'
  )
  assert.equal(playedUris[1], 'spotify:track:7ouMYWpwJ422jRcDASZB7P')

  // 6. Toggle sourceSP off/on and sign out cleanly
  await host.click('#settings')
  await host.uncheck('#sourceSP')
  await host.check('#sourceSP')
  await host.click('#spotifyLogout')
  await host.waitForSelector('#spotifyLogin:visible')
  assert.equal(await host.isVisible('#sourceSP'), false)
  assert.equal(await host.evaluate(() => localStorage.getItem('ktvtower.spotify.v1')), null)
  assert.equal(await host.evaluate(() => window.__mockSpotify?.disconnected), true)
  assert.equal(await phone.textContent('#presence'), '已连接')

  await host.click('#end')
  await host.getByRole('button', { name: '解散并返回首页' }).click()
  await host.waitForSelector('#home:visible')

  console.log(
    'Passed: Spotify OAuth PKCE popup, Premium check, search/artwork, Web Playback SDK playback/controls/auto-advance, LRCLIB lyrics, interactions, and sign-out'
  )
} finally {
  await hostCtx?.unrouteAll({ behavior: 'ignoreErrors' })
  await phoneCtx?.unrouteAll({ behavior: 'ignoreErrors' })
  await phoneCtx?.close()
  await hostCtx?.close()
  await browser.close()
}
