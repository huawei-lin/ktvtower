import { openPlayer, closePlayer, expandControls, identify, mockArt } from './phone.mjs'
import { mockCatalog } from './silence.mjs'
import { observe } from './controls.mjs'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import jsQR from 'jsqr'
import assert from 'node:assert/strict'

const url = process.env.TEST_SITE || 'https://127.0.0.1:8848/'
const browser = await chromium.launch()
const errors = []
const packets = []
const addresses = []
async function device(mode) {
  const p = await browser.newPage({
    ignoreHTTPSErrors: new URL(url).hostname === '127.0.0.1',
    ...(mode
      ? {
          isMobile: true,
          hasTouch: true,
          userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/132.0 Mobile Safari/537.36',
        }
      : {}),
    viewport: mode ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  })
  await observe(p)
  await mockArt(p)
  await mockCatalog(p)
  p.setDefaultTimeout(24000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('websocket', (ws) => {
    addresses.push(ws.url())
    ws.on('framesent', (f) => packets.push(f.payload))
  })
  await p.addInitScript((mode) => {
    window.rtcAttempts = 0
    window.RTCPeerConnection =
      mode === 'no-rtc'
        ? undefined
        : class {
            constructor() {
              window.rtcAttempts++
              throw Error('Unexpected direct connection')
            }
          }
  }, mode)
  return p
}
const host = await device()
async function invite(page = host, selector = '#pinCode') {
  await page.waitForSelector(selector + ':visible')
  const image = await page.locator(selector).evaluate((el) => el.toDataURL().split(',')[1])
  const { data, width, height } = PNG.sync.read(Buffer.from(image, 'base64'))
  return jsQR(data, width, height).data
}
try {
  await host.goto(url)
  await host.click('#createRoom')
  const shared = await invite()
  assert.ok(shared.startsWith(url + 'remote#r=') && shared.endsWith('.x'))
  const number = (await host.textContent('#roomNumber')).slice(-6)
  const invalid = await device('no-rtc')
  const count = addresses.length
  await invalid.goto(url + '#' + number)
  await invalid.waitForSelector('#homeHint.phoneHint:visible')
  assert.equal(await invalid.locator('#joinRoom,#raw').count(), 0)
  assert.equal(addresses.length, count)
  const broken = new URL(shared)
  const pos = 3 + 32
  broken.hash =
    broken.hash.slice(0, pos) + (broken.hash[pos] === '0' ? '1' : '0') + broken.hash.slice(pos + 1)
  await invalid.goto(broken.href)
  await invalid.getByText('邀请链接已失效').waitFor()
  assert.equal(await invalid.isVisible('#retry'), false)
  await invalid.click('#phoneHome')
  await invalid.waitForSelector('#homeHint.phoneHint:visible')
  assert.equal(invalid.url(), url)
  assert.equal(await invalid.textContent('#siteHost'), new URL(url).host)
  const lost = await device('no-rtc')
  await lost.addInitScript(() => {
    const WebSocketOriginal = window.WebSocket
    window.WebSocket = class extends WebSocketOriginal {
      constructor(url) {
        super(url)
        window.lastSocket = this
      }
    }
  })
  await lost.goto(shared.replace('/remote#r=', '/#r='))
  await lost.waitForFunction(() => location.pathname === '/remote')
  // Simulate a keyboard reducing the viewport and panning the page while
  // the first nickname dialog is still open. No native keyboard in headless mode.
  async function panBehindDialog(p) {
    await p.waitForSelector('#name:visible')
    await p.waitForSelector('#songs .row')
    await p.setViewportSize({ width: 390, height: 435 })
    await p.evaluate(() => window.scrollTo(0, 200))
    assert.ok(await p.evaluate(() => scrollY > 100))
  }
  async function checkTop(p) {
    await p.waitForSelector('#panel', { state: 'hidden' })
    await p.setViewportSize({ width: 390, height: 844 })
    await p.waitForFunction(
      () => {
        const rect = (s) => document.querySelector(s).getBoundingClientRect()
        return (
          scrollY === 0 &&
          rect('header').top === 0 &&
          rect('.mini').height === 0 &&
          rect('#nowPlaying').width >= 44 &&
          rect('#search').top >= rect('header').bottom &&
          document.activeElement.id !== 'search'
        )
      },
      null,
      { timeout: 3000 }
    )
  }
  await panBehindDialog(lost)
  await identify(lost, '断线测试')
  await checkTop(lost)
  await lost.tap('#search')
  await lost.evaluate(() => window.scrollTo(0, 200))
  await lost.setViewportSize({ width: 390, height: 435 })
  await lost.waitForFunction(() => innerHeight === 435)
  assert.ok(await lost.evaluate(() => scrollY > 100 && document.activeElement.id === 'search'))
  await lost.reload()
  await lost.waitForSelector('#songs .row')
  await checkTop(lost)
  await lost.waitForFunction(
    () => document.querySelector('#nickname span').textContent === '断线测试'
  )
  console.log(
    'Passed: phone starts at the top after keyboard dismissal and reload; user search scroll preserved'
  )
  const restored = async () => {
    await lost.waitForFunction(
      () =>
        document.querySelector('#nickname span').textContent === '断线测试' &&
        document.querySelector('#presence').textContent === '已连接'
    )
    assert.equal(await lost.isVisible('#name'), false)
    assert.deepEqual(await lost.evaluate(() => ({ ...localStorage })), {
      'ktvtower.nickname.v1': '断线测试',
    })
  }
  await host.click('#settings')
  await host.click('#manage')
  await host.getByRole('button', { name: /设为管理员 断线测试/ }).click()
  await host.click('#close')
  await lost.click('#pending')
  await lost.waitForSelector('#phoneManage')
  const lease = await host.evaluate(() => localStorage.getItem('ktvtower.host.v1'))
  await lost.click('#phoneShare')
  await lost.waitForSelector('#phoneQR:visible')
  await lost.evaluate(() => window.lastSocket.close())
  await lost.waitForSelector('#retry:visible')
  assert.equal(await lost.locator('#phoneQR,#phoneCopy').count(), 0)
  assert.ok(await lost.isHidden('#phoneShare'))
  await lost.click('#retry')
  await restored()
  assert.equal(await lost.locator('#phoneManage').count(), 0)
  assert.ok(
    await host.evaluate(
      (saved) =>
        JSON.parse(localStorage.getItem('ktvtower.host.v1')).expires === JSON.parse(saved).expires,
      lease
    )
  )
  await lost.reload()
  await restored()
  await lost.waitForSelector('#pending[aria-current=page]')
  for (const [button, expected] of [
    ['#sung', '#sung[aria-pressed=true]'],
    ['#lyricsTab', '#phoneLyrics'],
    ['#recommend', '#recommend[aria-current=page]'],
    [
      '.pickTabs button:text-is("歌曲")',
      '.pickGroups button:text-is("KTV 必唱")[aria-pressed=true]',
    ],
    ['.pickGroups button:text-is("粤语")', '.pickGroups button:text-is("粤语")[aria-pressed=true]'],
    ['#pick', '#search'],
    ['[data-mode=karaoke]', '[data-mode=karaoke][aria-pressed=true]'],
    ['[data-mode=original]', '[data-mode=original][aria-pressed=true]'],
    ['[data-mode=mv]', '[data-mode=mv][aria-pressed=true]'],
  ]) {
    await lost.click(button)
    if (button === '#recommend') {
      // A tab last opened on the retired MV list has no saved category.
      await lost.evaluate(() => {
        const key = 'ktvtower.guest.v1'
        const saved = JSON.parse(sessionStorage.getItem(key))
        sessionStorage.setItem(key, JSON.stringify({ ...saved, collection: '', collectionPage: 0 }))
      })
    }
    await lost.reload()
    await restored()
    await lost.waitForSelector(expected)
    if (button === '#recommend') {
      await lost.waitForSelector('.pickGroups button[value="KTV 必唱"][aria-pressed=true]')
      assert.equal(await lost.locator('.pickTabs button').count(), 2)
    }
  }
  await lost.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    window.lastSocket.close()
  })
  await lost.waitForSelector('#checkRoom:visible')
  assert.equal(await lost.isVisible('#retry'), false)
  await lost.evaluate(() => delete navigator.onLine)
  await lost.click('#checkRoom')
  await restored()
  await lost.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    window.lastSocket.close()
  })
  await lost.waitForSelector('#checkRoom:visible')
  await lost.evaluate(() => {
    delete navigator.onLine
    window.dispatchEvent(new Event('online'))
  })
  await restored()
  await lost.click('#online')
  await lost.getByText('音频由大屏播放').waitFor()
  assert.equal(await lost.getByText('加密中转', { exact: true }).count(), 0)
  await lost.evaluate(() => window.lastSocket.close())
  await lost.waitForSelector('#retry:visible')
  await restored()
  await lost.click('#pending')
  assert.equal(await lost.locator('#phoneManage').count(), 0)
  console.log(
    'Passed: same-tab nickname after relay drop, reload, offline recovery and network change without role transfer or lease extension'
  )
  await lost.close()
  await host.waitForFunction(() => !document.querySelector('#presence').textContent)
  assert.equal(await host.textContent('#presence'), '')
  console.log('Passed: no lookup by room number, invalid invitation rejected')
  const start = addresses.length
  const guests = await Promise.all([device('no-rtc'), device('mobile')])
  await Promise.all(
    guests.map(async (p) => {
      await p.goto(shared)
      await p.getByText('已连接', { exact: true }).waitFor()
      await p.locator('#phoneRoom').filter({ hasText: number }).waitFor({ state: 'attached' })
    })
  )
  await host.getByText('2 人在线', { exact: true }).waitFor()
  assert.ok(addresses.some((url) => url.includes('/up-')))
  assert.equal(addresses.slice(start).filter((url) => url.includes('/up-')).length, 2)
  for (const p of [host, ...guests]) assert.equal(await p.evaluate(() => window.rtcAttempts), 0)
  console.log('Passed: encrypted network connections only, no direct attempts')
  const [a, b] = guests
  await panBehindDialog(a)
  await a.tap('#close')
  await checkTop(a)
  await a.tap('#nickname')
  await Promise.all(
    guests.map(async (p) => {
      await p.fill('#name', '阿明')
      await p.click('#save')
    })
  )
  await Promise.race(guests.map((p) => p.getByText('昵称已被使用，请更换昵称').waitFor()))
  const loser = (await a.isVisible('#name')) ? a : b
  const winner = loser === a ? b : a
  await winner.locator('#name').waitFor({ state: 'hidden' })
  await loser.fill('#name', '乙')
  await loser.click('#save')
  await loser.locator('#name').waitFor({ state: 'hidden' })
  await loser.click('#nickname')
  await loser.fill('#name', '阿 明')
  await loser.click('#save')
  await loser.getByText('昵称已被使用，请更换昵称').waitFor()
  await loser.click('#close')
  assert.equal(await loser.textContent('#nickname span'), '乙')
  await host.route('**/api/search', (r) =>
    r.fulfill({ json: { tracks: [{ id: 'yt:TestVideo01', title: '跨网测试' }] } })
  )
  await host.route('https://vocadb.net/**', (r) =>
    r.fulfill({ json: { items: [] }, headers: { 'Access-Control-Allow-Origin': '*' } })
  )
  await host.route('https://zh.wikipedia.org/**', (r) =>
    r.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } })
  )
  await a.fill('#search', '跨网测试')
  await a.press('#search', 'Enter')
  await a.getByRole('button', { name: /点歌 跨网测试/ }).waitFor()
  assert.equal(await b.locator('#songs').getByText('跨网测试').count(), 0)
  for (const p of [a, host])
    await p.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            window.copied = text
          },
        },
      })
    )
  await host.click('#invite')
  await host.click('#copyLink')
  assert.ok(await host.evaluate((url) => window.copied === url, shared))
  await host.click('#close')
  await a.click('#pending')
  assert.equal(await a.locator('#phoneCopy').count(), 0)
  await a.click('#phoneShare')
  assert.ok((await invite(a, '#phoneQR')) === shared)
  for (const [width, height] of [
    [320, 568],
    [667, 375],
    [390, 844],
  ]) {
    await a.setViewportSize({ width, height })
    const qr = a.locator('#phoneQR')
    assert.ok(
      await qr.evaluate((el) => {
        const rect = el.getBoundingClientRect(),
          panel = el.closest('dialog').getBoundingClientRect()
        return (
          rect.left >= panel.left &&
          rect.right <= panel.right &&
          Math.abs(rect.height - rect.width) < 1
        )
      })
    )
    // Decode only the visible pixels and keep the invitation out of files and logs.
    const pixels = PNG.sync.read(await qr.screenshot({ animations: 'disabled' }))
    assert.ok(jsQR(pixels.data, pixels.width, pixels.height)?.data === shared)
  }
  await a.click('#phoneCopy')
  assert.ok(await a.evaluate((url) => window.copied === url, shared))
  await a.keyboard.press('Escape')
  assert.equal(await a.locator('#phoneQR').count(), 0)
  assert.equal(await a.getAttribute('#waiting', 'aria-pressed'), 'true')
  assert.equal(await a.locator('#phoneManage').count(), 0)
  await a.click('#pick')
  await a.getByRole('button', { name: '点歌 测试甲' }).click()
  await host.waitForFunction(() => document.querySelector('audio').currentTime > 0)
  await b.getByRole('button', { name: '点歌 测试乙' }).click()
  await host.locator('#upNext').filter({ hasText: '测试乙' }).waitFor()
  await host.mouse.move(200, 80)
  await host.click('#settings')
  assert.equal(await host.locator('#allowInternet').count(), 0)
  await host.click('#close')
  await host.click('#invite')
  await host.click('#body summary')
  await a.click('#phoneShare')
  await b.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await b.click('#phoneShare')
  await b.click('#phoneCopy')
  assert.ok((await b.inputValue('#shareText')) === shared)
  await host.click('#rotate')
  await b.waitForSelector('#panel', { state: 'hidden' })
  assert.ok(!(await b.inputValue('#shareText')))
  await a.waitForSelector('#phoneQR', { state: 'detached' })
  await host.click('#close')
  const intermediate = await invite()
  await host.click('#settings')
  await host.click('#settingsRotate')
  await host.click('#cancelRotate')
  assert.ok((await invite()) === intermediate)
  await host.click('#settingsRotate')
  await host.click('#confirmRotate')
  await host.waitForSelector('#settingsRotate:visible')
  await host.waitForSelector('#pinCode:visible')
  assert.equal(await host.isVisible('#allowNew'), true)
  assert.equal(await host.textContent('#roomNumber').then((text) => text.slice(-6)), number)
  assert.ok((await host.textContent('#upNext')).includes('测试乙'))
  assert.equal(await a.locator('#settingsRotate').count(), 0)
  await host.click('#close')
  const rotated = await invite()
  assert.ok(rotated !== intermediate)
  await invalid.goto(intermediate)
  await invalid.getByText('房间不存在或邀请已失效').waitFor()
  assert.ok(rotated.endsWith('.x') && rotated !== shared)
  await invalid.goto('about:blank')
  await invalid.goto(rotated.slice(0, -2))
  await invalid.waitForSelector('#phoneHome:visible')
  assert.ok(!(await invalid.isVisible('#retry')))
  await invalid.goto('about:blank')
  await invalid.goto(shared)
  await invalid.getByText('房间不存在或邀请已失效').waitFor()
  assert.ok(!(await invalid.isVisible('#retry')))
  await host.mouse.move(300, 80)
  await host.click('#settings')
  await a.click('#phoneShare')
  assert.ok((await invite(a, '#phoneQR')) === rotated)
  await host.uncheck('#allowNew')
  assert.equal(await host.isDisabled('#settingsRotate'), true)
  assert.match(await host.textContent('#rotateHint'), /请先开启/)
  await a.waitForSelector('#phoneQR', { state: 'detached' })
  assert.equal(await host.isVisible('#pin'), false)
  assert.equal(await host.locator('#admin').count(), 0)
  await a.click('#pending')
  await a.locator('#phoneShare:disabled').waitFor()
  await host.click('#close')
  await Promise.all(guests.map(openPlayer))
  await expandControls(a)
  await a.click('[data-cmd=play]')
  await host.waitForFunction(() => document.querySelector('audio').paused)
  await b.getByText('已暂停', { exact: true }).waitFor()
  await Promise.all(guests.map(closePlayer))
  await Promise.all(guests.map((p) => p.tap('#lyricsTab')))
  const playbackPosition = () => host.locator('audio').evaluate((el) => el.currentTime)
  const beforeAlign = await playbackPosition()
  async function dragLyrics(p) {
    await p.waitForSelector('#phoneLyrics.full [data-line="1"]')
    const pane = await p.locator('#phoneLyrics').boundingBox()
    const session = await p.context().newCDPSession(p)
    const touch = (type, delta, dx = 0) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          type === 'touchEnd'
            ? []
            : [{ x: pane.x + pane.width / 2 + dx, y: pane.y + pane.height / 2 + delta }],
      })
    const list = p.locator('#phoneLyrics')
    const before = await list.evaluate((el) => el.scrollTop)
    const scale = await p.evaluate(() => visualViewport.scale)
    const pinch = (type, distance) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: distance
          ? [-1, 1].map((side, id) => ({
              id,
              x: pane.x + pane.width / 2 + side * distance,
              y: pane.y + pane.height / 2,
            }))
          : [],
      })
    await pinch('touchStart', 26)
    for (const distance of [40, 60, 85, 110, 135]) await pinch('touchMove', distance)
    await pinch('touchEnd')
    await p.waitForTimeout(200)
    assert.equal(await p.evaluate(() => visualViewport.scale), scale)
    assert.ok(await p.isHidden('#alignLine'))
    await touch('touchStart', 0, 90)
    for (const dx of [60, 30, 0, -30, -60, -90]) await touch('touchMove', 0, dx)
    await touch('touchEnd')
    await p.waitForTimeout(250)
    assert.deepEqual(await list.evaluate((el) => [el.scrollLeft, el.scrollTop]), [0, before])
    assert.ok(await p.isHidden('#alignLine'))
    await touch('touchStart', 70)
    for (const dy of [45, 20, 0, -30]) await touch('touchMove', dy, (dy - 70) * 0.3)
    await touch('touchEnd')
    await session.detach()
    await p.waitForSelector('#phoneLyrics [data-line="1"][data-target]')
    await p.waitForSelector('#alignLine:visible')
    assert.ok(await list.evaluate((el) => el.scrollLeft === 0 && el.scrollWidth === el.clientWidth))
  }
  await Promise.all(guests.map(dragLyrics))
  await a.tap('#alignLine')
  await b.getByText('其他成员已校准歌词，请重新选句').waitFor()
  for (const p of guests) {
    await p.locator('#phoneLyrics strong').filter({ hasText: '标记 2' }).waitFor()
    assert.ok(await p.isHidden('#alignLine'))
    assert.equal(await p.locator('#phoneLyrics [data-target]').count(), 0)
  }
  assert.equal(await playbackPosition(), beforeAlign)
  // Delay one phone's outbound command until the other phone's update arrives.
  await b.evaluate(() => {
    const send = WebSocket.prototype.send
    const pending = []
    WebSocket.prototype.send = function (data) {
      pending.push(() => send.call(this, data))
    }
    window.deliverDelayed = () => {
      WebSocket.prototype.send = send
      for (const deliver of pending) deliver()
    }
  })
  await b.tap('#advanceLine')
  await a.tap('#delayLine')
  await b.locator('#phoneLyrics strong').filter({ hasText: '标记 1' }).waitFor()
  await b.evaluate(() => window.deliverDelayed())
  await b.getByText('歌词已更新，本次调整未生效').waitFor()
  assert.equal(await playbackPosition(), beforeAlign)
  assert.equal(await b.textContent('#phoneLyrics strong'), '标记 1')
  await b.tap('#advanceLine')
  await a.locator('#phoneLyrics strong').filter({ hasText: '标记 2' }).waitFor()
  await a.tap('#pending')
  console.log(
    'Passed: touch drag, shared calibration, stale preview and delayed adjustment rejection without seeking'
  )
  await openPlayer(b)
  await expandControls(b)
  await b.click('[data-cmd=next]')
  await host.waitForFunction(() => document.querySelector('#title').textContent === '测试乙')
  await closePlayer(b)
  await b.getByText('拖动歌词可校准本曲', { exact: true }).waitFor()
  assert.ok(await b.isHidden('#alignLine'))
  await host.mouse.move(250, 80)
  await host.click('#settings')
  await host.check('#allowNew')
  await host.click('#close')
  const fresh = await invite()
  assert.ok(fresh === rotated && fresh !== shared && fresh.endsWith('.x'))
  await a.waitForFunction((url) => location.href === url, fresh)
  await a.click('#phoneShare')
  assert.ok((await invite(a, '#phoneQR')) === fresh)
  await a.click('#phoneCopy')
  assert.ok(await a.evaluate((url) => window.copied === url, fresh))
  await a.mouse.click(2, 2)
  await a.waitForSelector('#phoneQR', { state: 'detached' })
  await invalid.goto('about:blank')
  await invalid.goto(fresh)
  await host.getByText('3 人在线').waitFor()
  await identify(invalid, '临时成员')
  await host.mouse.move(110, 90)
  await host.click('#settings')
  await host.click('#manage')
  assert.ok(
    await host.evaluate(() => {
      const kicks = [...document.querySelectorAll('#memberList [data-action=kick]')].map((el) =>
        el.getBoundingClientRect()
      )
      return kicks.length >= 2 && kicks.slice(1).every((rect, i) => rect.top - kicks[i].bottom >= 8)
    })
  )
  await host.getByRole('button', { name: /移除 临时成员/ }).click()
  await host.click('#confirmKick')
  await invalid.getByText('已被房主移出房间').waitFor()
  assert.ok(await invalid.evaluate(() => !JSON.stringify(sessionStorage).includes('临时成员')))
  assert.ok(
    await invalid.evaluate(
      () => !location.hash && !document.querySelector('#phoneList').textContent
    )
  )
  assert.ok((await invite()) === fresh, 'host removal keeps the invitation')
  await host.getByText('2 人在线', { exact: true }).waitFor()
  await invalid.goto('about:blank')
  await invalid.goto(fresh)
  await host.getByText('3 人在线').waitFor()
  await invalid.locator('#nickname span').filter({ hasText: '临时成员' }).waitFor()
  // Phone topbar with leave icon stays free of overflow and overlap even at 320x568.
  await invalid.setViewportSize({ width: 320, height: 568 })
  await invalid.waitForSelector('#phoneLeave:visible')
  assert.ok(
    await invalid.evaluate(() => {
      const header = document.querySelector('header')
      const items = ['#nickname', '#feedback', '#phoneShare', '#phoneLeave'].map((s) =>
        document.querySelector(s).getBoundingClientRect()
      )
      const nickText = document.querySelector('#nickname span').getBoundingClientRect()
      return (
        document.documentElement.scrollWidth <= window.innerWidth &&
        header.scrollWidth <= header.clientWidth + 1 &&
        nickText.width >= 24 &&
        items.every((r, i) => !i || r.left >= items[i - 1].right - 1)
      )
    }),
    '320px phone header must not overflow or overlap with leave icon'
  )
  // Top-right leave icon offers "返回主页" (keeps same-tab "恢复房间") or "退出房间" (requires second confirmation).
  await invalid.click('#phoneLeave')
  await invalid.waitForSelector('#phoneGoHome:visible')
  assert.equal((await invalid.textContent('#phoneGoHome')).trim(), '返回主页')
  assert.equal((await invalid.textContent('#phoneExitAsk')).trim(), '退出房间')
  await invalid.click('#phoneGoHome')
  await invalid.waitForSelector('#resumePhoneRoom:visible')
  const roomNum = (await host.textContent('#roomNumber')).match(/\d{6}/)[0]
  assert.equal((await invalid.textContent('#resumePhoneRoom')).trim(), '恢复房间 · ' + roomNum)
  await invalid.click('#resumePhoneRoom')
  await invalid.waitForSelector('#phoneLeave:visible')
  await invalid.locator('#nickname span').filter({ hasText: '临时成员' }).waitFor()
  // Clicking "退出房间" opens a second confirmation modal; cancel stays connected, confirm disconnects & clears resume.
  await invalid.click('#phoneLeave')
  await invalid.click('#phoneExitAsk')
  await invalid.waitForSelector('#confirmLeave:visible')
  await invalid.click('#cancelLeave')
  assert.equal(await invalid.isVisible('#phoneLeave'), true)
  await invalid.click('#phoneLeave')
  await invalid.click('#phoneExitAsk')
  await invalid.click('#confirmLeave')
  await invalid.waitForSelector('#createRoom:visible')
  assert.equal(await invalid.isVisible('#resumePhoneRoom'), false)
  assert.equal(await invalid.evaluate(() => sessionStorage.length), 0)
  await host.getByText('2 人在线', { exact: true }).waitFor()
  // Rejoin so subsequent invite-rotation checks run with 3 phones as before.
  await invalid.goto(fresh)
  await host.getByText('3 人在线').waitFor()
  await invalid.locator('#nickname span').filter({ hasText: '临时成员' }).waitFor()
  await invalid.click('#pending')
  assert.equal(await invalid.locator('#phoneManage').count(), 0)
  await host.click('#pin')
  await host.click('#body summary')
  await host.getByRole('button', { name: '更换二维码' }).click()
  await host.click('#close')
  assert.notEqual((await invite()) === fresh, true)
  await host.getByText('3 人在线').waitFor()
  assert.ok(addresses.some((url) => url.includes('/up-')))
  await invalid.goto('about:blank')
  await invalid.goto(fresh)
  await invalid.waitForSelector('#phoneHome:visible')
  assert.ok(!(await invalid.isVisible('#retry')))
  assert.equal(await host.textContent('#title'), '测试乙')
  assert.ok(packets.length > 20)
  assert.ok(packets.every((s) => typeof s === 'string' && /^\+?[a-z0-9+/=]+$/i.test(s)))
  const key = shared.split('#r=')[1].slice(32, 96)
  assert.ok([...packets, ...addresses].every((s) => !s.includes(key)))
  assert.deepEqual(errors, [])
  console.log(
    'Passed: controls across relays, obsolete link rejection, invite rotation, lock and reopen'
  )
  await host.mouse.move(110, 90)
  await host.click('#settings')
  await host.click('#end')
  await host.click('#returnHome')
  await a.getByText('房间已结束').waitFor()
  assert.ok(await a.evaluate(() => !sessionStorage.getItem('ktvtower.guest.v1')))

  // Same-machine cross-browser isolation + real Durable Object zombie-host eviction
  const browserA = await device()
  const browserB = await device()
  await browserA.goto(url)
  await browserA.click('#createRoom')
  const inviteA = await invite(browserA)
  await browserB.goto(url)
  await browserB.click('#createRoom')
  const inviteB = await invite(browserB)
  assert.notEqual(inviteA, inviteB, 'two browsers on the same machine run isolated rooms')
  const roomA = inviteA.split('#r=')[1].slice(0, 32)

  // Live host in browserA stays protected against a conflicting host upgrade (409)
  const liveProtected = await browserB.evaluate(
    (room) =>
      new Promise((resolve) => {
        const wsUrl = new URL('/pair/' + room + '/host', location.origin)
        wsUrl.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
        const ws = new WebSocket(wsUrl)
        ws.onopen = () => {
          ws.close()
          resolve(false)
        }
        ws.onerror = () => resolve(true)
      }),
    roomA
  )
  assert.equal(liveProtected, true, 'live host socket rejects competing host connection')
  assert.equal(await browserA.isVisible('#pinCode'), true)

  // Unresponsive zombie host socket is evicted ~2s after server liveness probe
  const zombieResult = await browserB.evaluate(async () => {
    const room = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('')
    const wsUrl = new URL('/pair/' + room + '/host', location.origin)
    wsUrl.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const connect = () =>
      new Promise((resolve) => {
        const ws = new WebSocket(wsUrl)
        ws.onopen = () => resolve({ ok: true, ws })
        ws.onerror = () => resolve({ ok: false })
      })
    const first = await connect()
    if (!first.ok) return { step: 'first' }
    let probed = false
    first.ws.onmessage = (e) => {
      if (e.data === 'probe') probed = true
    }
    const triggerProbe = await connect()
    await new Promise((r) => setTimeout(r, 2200))
    const recovered = await connect()
    let recoveredPong = false
    if (recovered.ok) {
      recoveredPong = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(false), 2000)
        recovered.ws.onmessage = (e) => {
          if (e.data === 'pong') {
            clearTimeout(timer)
            resolve(true)
          }
        }
        recovered.ws.send('ping')
      })
    }
    const zombieNotOpen = first.ws.readyState !== 1
    if (recovered.ok) recovered.ws.close()
    first.ws.close()
    return {
      firstOk: first.ok,
      triggerRejected: !triggerProbe.ok,
      probed,
      recoveredOk: recovered.ok,
      recoveredPong,
      zombieNotOpen,
    }
  })
  assert.deepEqual(zombieResult, {
    firstOk: true,
    triggerRejected: true,
    probed: true,
    recoveredOk: true,
    recoveredPong: true,
    zombieNotOpen: true,
  })
  for (const page of [browserA, browserB]) {
    await page.click('#settings')
    await page.click('#end')
    await page.click('#returnHome')
  }
  console.log('Passed: cross-browser isolation and live Durable Object zombie-host eviction')
} finally {
  await browser.close()
}
