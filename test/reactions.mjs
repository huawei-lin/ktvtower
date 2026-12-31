import { checkPlaybackLayout } from './viewports.mjs'
import { mockApple, loginApple } from './music-kit.mjs'
import { checkDanmaku } from './danmaku.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { mkdir } from 'node:fs/promises'
import { mockCatalog } from './silence.mjs'
import { identify, mockArt, openPlayer, closePlayer, expandControls } from './phone.mjs'
import { observe } from './controls.mjs'
import { reactions } from '../frontend/room/reactions.js'

const url = process.env.TEST_SITE || 'https://127.0.0.1:8848/'
const browser = await chromium.launch()
const errors = []
// Count encrypted frames only. Do not retain invitations or message contents.
const traffic = new WeakMap()
function watchFrames(page) {
  const counts = { sent: 0, received: 0 }
  traffic.set(page, counts)
  page.on('websocket', (socket) => {
    socket.on('framesent', () => counts.sent++)
    socket.on('framereceived', () => counts.received++)
  })
}

async function device(mobile = false) {
  const p = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    isMobile: mobile,
    hasTouch: mobile,
    ignoreHTTPSErrors: new URL(url).hostname === '127.0.0.1',
  })
  p.setDefaultTimeout(12000)
  p.on('pageerror', (e) => errors.push(e.message))
  watchFrames(p)
  await observe(p)
  await mockArt(p)
  await mockCatalog(p)
  await p.addInitScript(() => {
    window.effects = []
    const AudioElement = window.Audio
    window.Audio = class extends AudioElement {
      constructor(src) {
        super(src)
        if (src?.startsWith('/effects/'))
          this.addEventListener('playing', () => window.effects.push(src))
      }
    }
  })
  return p
}
async function room() {
  const host = await device()
  await mockApple(host)
  await host.route('**/api/search', (r) =>
    r.fulfill({
      json: {
        tracks: [
          { id: 'am:10001', title: '互动测试甲', artist: '测试歌手' },
          { id: 'am:10002', title: '互动测试乙', artist: '测试歌手' },
        ],
      },
    })
  )
  await host.goto(url)
  await host.click('#createRoom')
  await host.waitForSelector('#pinCode:visible')
  const png = PNG.sync.read(
    Buffer.from(
      await host.locator('#pinCode').evaluate((el) => el.toDataURL().split(',')[1]),
      'base64'
    )
  )
  const invite = jsQR(png.data, png.width, png.height).data
  const connect = async (name) => {
    const p = await device(true)
    await p.goto(invite)
    await identify(p, name)
    await p.waitForSelector('#songs .row')
    return p
  }
  return { host, connect }
}
try {
  await mkdir('test-results', { recursive: true })
  const { host, connect } = await room()
  const phone = await connect('互动甲')
  const second = await connect('互动乙')
  // Observe a full former heartbeat interval after pairing and nickname updates settle.
  await phone.waitForTimeout(500)
  const before = [host, phone, second].map((p) => ({ ...traffic.get(p) }))
  await phone.waitForTimeout(21000)
  assert.deepEqual(
    [host, phone, second].map((p) => traffic.get(p)),
    before,
    'idle room must stay silent'
  )
  const other = await room()
  assert.ok(await phone.isHidden('#playbackCard'))
  await openPlayer(phone)
  assert.ok(await phone.isHidden('#reactions'))
  assert.ok(await phone.isHidden('#remote'))
  assert.ok(await phone.isHidden('#toggleControls'))
  assert.ok(await phone.isHidden('#commentForm'))
  assert.ok(await phone.isHidden('#phoneNext'))
  assert.equal(await phone.textContent('#phoneRoom'), await host.textContent('#roomNumber'))
  await phone.keyboard.press('Escape')
  await phone.waitForSelector('#panel', { state: 'hidden' })
  await phone.getByRole('button', { name: '点歌 测试甲' }).tap()
  await host.waitForFunction(() => document.querySelector('audio').currentTime > 0)
  await phone.getByRole('button', { name: '点歌 测试乙' }).tap()
  await phone.getByText('已点 1').waitFor()
  await second.getByText('已点 1').waitFor()
  await phone.waitForTimeout(500)
  const baseline = traffic.get(second).received
  await openPlayer(phone)
  assert.ok(await phone.isHidden('#interactions'))
  await phone.waitForFunction(() => document.querySelector('#phoneProgress').value >= 2)
  assert.equal(traffic.get(second).received, baseline, 'a phone browsing songs needs no clock')
  await phone.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await phone.waitForTimeout(400)
  const hiddenFrames = traffic.get(phone).received
  const hiddenTime = await phone.textContent('#phoneElapsed')
  await phone.waitForTimeout(1400)
  assert.equal(traffic.get(phone).received, hiddenFrames, 'a background player must unsubscribe')
  await phone.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await phone.waitForFunction(
    (time) => document.querySelector('#phoneElapsed').textContent !== time,
    hiddenTime
  )
  await closePlayer(phone)
  await phone.waitForTimeout(400)
  const quiet = { ...traffic.get(host) }
  await phone.waitForTimeout(1300)
  assert.deepEqual(
    traffic.get(host),
    quiet,
    'playback alone must not send progress without viewers'
  )
  console.log(
    'Passed: 21 s idle without WebSocket traffic, demand-only playback and foreground resume'
  )
  await second.tap('#lyricsTab')
  // The initial tick can render the same line before the requested sheet arrives.
  // Measure unsolicited clock traffic only after the sheet response is complete.
  await second.locator('#phoneLyrics.full strong').filter({ hasText: '标记 2' }).waitFor()
  const reading = traffic.get(second).received
  await second.waitForTimeout(2100)
  assert.equal(traffic.get(second).received, reading, 'no ticks within a long lyric line')
  await openPlayer(second)
  await second.waitForFunction(
    (old) => Number(document.querySelector('#phoneProgress').value) > old,
    await second.locator('#phoneProgress').evaluate((el) => el.value)
  )
  await closePlayer(second)
  await second.tap('#pick')
  console.log('Passed: quiet lyric line and live clock when opening the player from lyrics')
  await phone.fill('#search', '周杰伦')
  const scroll = await phone.evaluate(() => {
    window.scrollTo(0, 220)
    return scrollY
  })
  assert.ok(scroll > 0)
  await phone.tap('#nowPlaying')
  await phone.tap('#heading')
  assert.ok(await phone.isVisible('#panel #mobileSong'))
  await phone.touchscreen.tap(60, 70)
  await phone.waitForSelector('#panel', { state: 'hidden' })
  assert.equal(await phone.inputValue('#search'), '周杰伦')
  assert.equal(await phone.evaluate(() => scrollY), scroll)
  assert.ok(await phone.isVisible('#pick[aria-current=page]'))
  await loginApple(host)
  await host.click('#settings')
  assert.ok(await host.isHidden('#interactionSetting'))
  const beforeSources = traffic.get(phone).received
  await host.uncheck('#sourceYT')
  await host.click('#close')
  await new Promise((resolve, reject) => {
    const deadline = Date.now() + 5000
    const check = () => {
      if (traffic.get(phone).received > beforeSources) resolve()
      else if (Date.now() > deadline) reject(Error('Timed out waiting for sources update on phone'))
      else setTimeout(check, 20)
    }
    check()
  })
  await phone.fill('#search', '互动测试')
  await phone.press('#search', 'Enter')
  for (const name of [/点歌 互动测试甲 .*Apple Music/, /点歌 互动测试乙 .*Apple Music/])
    await phone.getByRole('button', { name }).tap()
  await phone.getByText('已点 3').waitFor()
  for (const title of ['测试乙', '互动测试甲 · 测试歌手']) {
    await host.evaluate(() => {
      document.querySelector('audio').currentTime = 49.95
    })
    await host.waitForFunction(
      (text) => document.querySelector('#title').textContent === text,
      title
    )
    if (title === '测试乙')
      await host.waitForFunction(() => document.querySelector('audio').currentTime > 0)
  }
  await phone.click('#recommend')
  await phone.click('.pickTabs button:text-is("歌曲")')
  await phone.waitForSelector('#toast', { state: 'hidden' })
  await openPlayer(phone)
  await phone.locator('#phoneNext').filter({ hasText: '互动测试乙' }).waitFor()
  await phone.waitForSelector('#commentText:enabled')
  await phone.locator('#mobileLine').filter({ hasText: '标记 2' }).waitFor()
  await phone.waitForFunction(() => !document.querySelector('#panel').getAnimations().length)
  const toggle = phone.locator('#toggleControls')
  assert.ok(await phone.isHidden('#remote'))
  const box = await toggle.boundingBox()
  const tapToggle = () => phone.touchscreen.tap(box.x + box.width - 30, box.y + box.height / 2)
  await tapToggle()
  assert.ok(await phone.isVisible('#remote'))
  assert.ok(Math.abs((await toggle.boundingBox()).y - box.y) < 2)
  await tapToggle()
  assert.ok(await phone.isHidden('#remote'))
  await toggle.press('Enter')
  assert.ok(await phone.isVisible('#remote'))
  await toggle.press('Space')
  assert.ok(await phone.isHidden('#remote'))
  assert.equal(await host.textContent('#mvTitle'), '互动测试甲')
  assert.ok(
    await host.evaluate(
      () => window.MusicKit.getInstance().playbackState === window.MusicKit.PlaybackStates.playing
    )
  )
  await checkPlaybackLayout(phone, 'active')
  await expandControls(phone)
  await checkPlaybackLayout(phone, 'active')
  for (const [width, height] of [
    [320, 568],
    [667, 375],
    [768, 1024],
    [1280, 720],
    [1920, 1080],
    [390, 844],
  ]) {
    await phone.setViewportSize({ width, height })
    await phone.waitForFunction(() => document.querySelector('#panel').getAnimations().length === 0)
    const layout = await phone.evaluate(() => {
      const panel = document.querySelector('#panel')
      const r = panel.getBoundingClientRect()
      const buttons = [...panel.querySelectorAll('#reactions button')]
      const bounds = (id) => panel.querySelector(id).getBoundingClientRect()
      const size = (id) => parseFloat(getComputedStyle(panel.querySelector(id)).fontSize)
      return (
        Math.abs(r.bottom - innerHeight) < 2 &&
        panel.scrollWidth <= panel.clientWidth + 1 &&
        bounds('#mobileSong').bottom <= bounds('#mobileLine').top &&
        bounds('#mobileLine').bottom <= bounds('#phoneTime').top &&
        bounds('#phoneTime').bottom <= bounds('#phoneNext').top &&
        bounds('#phoneNext').bottom <= bounds('#controlGroup').top &&
        bounds('#commentText').bottom <= bounds('#reactions').top &&
        size('#mobileLine') >= 19 &&
        size('#phoneNextTitle') > size('#phoneNextBy') &&
        buttons.length === 6 &&
        buttons.every(
          (b) => b.offsetTop === buttons[0].offsetTop && b.offsetWidth >= 44 && b.offsetHeight >= 44
        ) &&
        [...panel.querySelectorAll('button:not([hidden])')].every((b) => {
          b.scrollIntoView({ block: 'nearest' })
          const rect = b.getBoundingClientRect()
          return b.contains(
            document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
          )
        })
      )
    })
    assert.ok(layout, 'sheet layout ' + width)
    if ([320, 390, 667].includes(width))
      await phone.screenshot({
        path: 'test-results/player-' + width + '.png',
        mask: [phone.locator('#phoneRoom')],
        maskColor: '#583661',
      })
  }
  await host.mouse.move(200, 80)
  await host.click('#settings')
  await host.uncheck('#shared')
  await host.click('#close')
  await phone.waitForSelector('#remote', { state: 'hidden' })
  assert.ok(await phone.isHidden('#toggleControls'))
  await openPlayer(second)
  const triggered = []
  for (const [kind, [icon, label]] of Object.entries(reactions)) {
    const button = phone.getByRole('button', { name: label, exact: true })
    assert.equal(await button.textContent(), icon)
    const reduced = kind === 'six'
    await host.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' })
    await button.tap()
    await host.waitForSelector('#audience[data-kind=' + kind + ']')
    const badge = host.locator('#danmaku [data-effect=' + kind + ']').last()
    assert.equal(await badge.textContent(), '互动甲' + icon)
    assert.equal(await host.locator('#audience strong').count(), 0)
    const startX = (await badge.boundingBox()).x
    await host.waitForTimeout(120)
    assert.ok((await badge.boundingBox()).x < startX)
    assert.equal(await phone.locator('#reactions button:disabled').count(), 6)
    assert.ok(
      (await host.locator('#audience span').count()) >= 20,
      kind + ' must produce particles'
    )
    if (reduced) {
      assert.equal(await badge.evaluate((b) => getComputedStyle(b).animationName), 'none')
      assert.ok(
        await host
          .locator('#audience span')
          .first()
          .evaluate((el) => el.getAnimations().length > 0)
      )
    }
    if (kind === 'clap') {
      await second.tap('#reactions button[data-action=heart]')
      await second.getByText('请稍后再互动').waitFor()
    }
    triggered.push('/effects/' + kind + '.wav')
    await host.waitForFunction((count) => window.effects.length >= count, triggered.length)
    assert.deepEqual(await host.evaluate(() => window.effects), triggered)
    assert.equal(await host.locator('#audience').count(), 1)
    if (kind === 'heart') {
      await host.waitForTimeout(650)
      await host.screenshot({
        path: 'test-results/audience.png',
        mask: [host.locator('#pin,#roomNumber')],
        maskColor: '#36284f',
      })
    }
    await host.waitForSelector('#audience', { state: 'detached' })
    assert.ok(
      await host.evaluate(
        () => window.MusicKit.getInstance().playbackState === window.MusicKit.PlaybackStates.playing
      )
    )
    assert.equal(await host.textContent('#mvTitle'), '互动测试甲')
    assert.equal(await host.textContent('#mvNext'), '互动测试乙')
  }
  for (const page of [other.host, phone, second]) {
    assert.deepEqual(await page.evaluate(() => window.effects), [])
    assert.equal(await page.locator('#audience').count(), 0)
  }
  await closePlayer(phone)
  assert.ok(await phone.isVisible('#recommend[aria-current=page]'))
  await host.route('**/effects/clap.wav', (r) => r.abort())
  await second.tap('#reactions button[data-action=clap]')
  await host.waitForSelector('#audience[data-kind=clap] span')
  await host.mouse.move(200, 80)
  await host.click('#settings')
  await host.click('#localSkip')
  await host.waitForSelector('#audience', { state: 'detached' })
  await second.locator('#mobileSong').filter({ hasText: '测试乙' }).waitFor()
  await host.unroute('**/effects/clap.wav')
  await checkDanmaku(host, connect, phone, second, other.host)
  assert.deepEqual(errors, [])
  console.log(
    'Passed: bottom sheet, outside tap, six single-row reactions, audio playback, reduced motion and room isolation'
  )
} finally {
  await browser.close()
}
