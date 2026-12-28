import { identify, mockArt } from './phone.mjs'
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
    viewport: mode ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  })
  await observe(p)
  await mockArt(p)
  p.setDefaultTimeout(24000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('websocket', (ws) => {
    addresses.push(ws.url())
    ws.on('framesent', (f) => packets.push(f.payload))
  })
  if (mode === 'no-rtc')
    await p.addInitScript(() => {
      window.RTCPeerConnection = undefined
    })
  if (mode === 'timeout')
    await p.addInitScript(() => {
      // Simulate a network where ICE negotiation never succeeds.
      RTCPeerConnection.prototype.setRemoteDescription = () => new Promise(() => {})
    })
  return p
}
const host = await device()
async function invite() {
  await host.waitForSelector('#pinCode:visible')
  const image = await host.locator('#pinCode').evaluate((el) => el.toDataURL().split(',')[1])
  const { data, width, height } = PNG.sync.read(Buffer.from(image, 'base64'))
  return jsQR(data, width, height).data
}
try {
  await host.goto(url)
  await host.click('#createRoom')
  const shared = await invite()
  assert.ok(shared.startsWith(url + '#r=') && shared.endsWith('.x'))
  const number = (await host.textContent('#roomNumber')).slice(-6)
  const invalid = await device('no-rtc')
  const count = addresses.length
  await invalid.goto(url + '#' + number)
  await invalid.waitForSelector('#createRoom')
  assert.equal(await invalid.locator('#joinRoom,#raw').count(), 0)
  assert.equal(addresses.length, count)
  const broken = new URL(shared)
  const pos = 3 + 32
  broken.hash =
    broken.hash.slice(0, pos) + (broken.hash[pos] === '0' ? '1' : '0') + broken.hash.slice(pos + 1)
  await invalid.goto(broken.href)
  await invalid.waitForSelector('#retry:visible')
  await invalid.click('#retry')
  await invalid.waitForSelector('#retry:visible')
  assert.equal(await host.textContent('#presence'), '')
  console.log('Passed: no lookup by room number, invalid invitation rejected')
  const guests = await Promise.all([device('no-rtc'), device('timeout')])
  await Promise.all(
    guests.map(async (p) => {
      await p.goto(shared)
      await p.getByText('加密中转', { exact: true }).waitFor()
      await p.locator('#phoneRoom').filter({ hasText: number }).waitFor()
    })
  )
  await host.getByText('2 人在线').waitFor()
  console.log('Passed: encrypted fallback for unavailable RTC and stalled direct connection')
  const [a, b] = guests
  await identify(a, '甲')
  await identify(b, '乙')
  await host.route('**/api/search', (r) =>
    r.fulfill({ json: { tracks: [{ id: 'qq:TestVideo01', title: '跨网测试' }] } })
  )
  await host.route('https://vocadb.net/**', (r) =>
    r.fulfill({ json: { items: [] }, headers: { 'Access-Control-Allow-Origin': '*' } })
  )
  await host.route('https://zh.wikipedia.org/**', (r) =>
    r.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } })
  )
  await a.fill('#search', '跨网测试')
  await a.getByRole('button', { name: /点歌 跨网测试/ }).waitFor()
  assert.equal(await b.locator('#songs').getByText('跨网测试').count(), 0)
  await a.click('#pending')
  assert.equal(await a.locator('#phoneManage').count(), 0)
  await a.click('#pick')
  await a.getByRole('button', { name: '点歌 晚风来信' }).click()
  await host.waitForFunction(() => document.querySelector('audio').currentTime > 0)
  await b.getByRole('button', { name: '点歌 星光' }).click()
  await host.locator('#upNext').filter({ hasText: '星光' }).waitFor()
  await host.mouse.move(200, 80)
  await host.click('#settings')
  await host.uncheck('#allowInternet')
  await host.click('#close')
  const lan = await invite()
  assert.ok(!lan.endsWith('.x') && lan !== shared.slice(0, -2))
  await invalid.goto('about:blank')
  await invalid.goto(lan + '.x')
  await invalid.waitForSelector('#retry:visible')
  await invalid.goto('about:blank')
  await invalid.goto(shared)
  await invalid.waitForSelector('#retry:visible')
  await host.mouse.move(300, 80)
  await host.click('#settings')
  await host.uncheck('#allowNew')
  assert.equal(await host.isVisible('#pin'), false)
  assert.equal(await host.isEnabled('#admin'), false)
  await host.click('#close')
  await a.click('[data-cmd=play]')
  await host.waitForFunction(() => document.querySelector('audio').paused)
  await b.click('[data-cmd=next]')
  await host.waitForFunction(() => document.querySelector('#title').textContent === '星光')
  await host.mouse.move(250, 80)
  await host.click('#settings')
  await host.check('#allowNew')
  await host.check('#allowInternet')
  await host.click('#close')
  const fresh = await invite()
  assert.ok(fresh !== shared && fresh.endsWith('.x'))
  await invalid.goto('about:blank')
  await invalid.goto(fresh)
  await host.getByText('3 人在线').waitFor()
  await identify(invalid, '临时成员')
  await host.mouse.move(110, 90)
  await host.click('#settings')
  await host.click('#manage')
  await host.getByRole('button', { name: /移除 临时成员/ }).click()
  await host.click('#confirmKick')
  await invalid.getByText('已被房主移出房间').waitFor()
  assert.ok(
    await invalid.evaluate(
      () => !location.hash && !document.querySelector('#phoneList').textContent
    )
  )
  assert.notEqual((await invite()) === fresh, true)
  await host.getByText('2 人在线').waitFor()
  await invalid.goto('about:blank')
  await invalid.goto(fresh)
  await invalid.waitForSelector('#retry:visible')
  assert.equal(await host.textContent('#title'), '星光')
  assert.ok(packets.length > 20)
  assert.ok(packets.every((s) => typeof s === 'string' && /^\+?[a-z0-9+/=]+$/i.test(s)))
  const key = shared.split('#r=')[1].slice(32, 96)
  assert.ok([...packets, ...addresses].every((s) => !s.includes(key)))
  assert.deepEqual(errors, [])
  console.log('Passed: controls across relays, local-only mode, invite rotation, lock and reopen')
  await host.mouse.move(110, 90)
  await host.click('#settings')
  await host.click('#end')
  await host.click('#returnHome')
  await a.getByText('房间已结束').waitFor()
} finally {
  await browser.close()
}
