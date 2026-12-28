import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { server } from '../scripts/serve.mjs'
import { phoneLimit } from '../shared/limits.js'
import { quickJoin } from '../frontend/room/quick.js'
import { WebSocket } from 'ws'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { once } from 'node:events'
import { identify, mockArt } from './phone.mjs'
import { mockCatalog } from './silence.mjs'
const srv = server().listen(0, '127.0.0.1')
await once(srv, 'listening')
globalThis.location = new URL('http://127.0.0.1:' + srv.address().port)
const clients = new Set()
const original = globalThis.WebSocket
globalThis.WebSocket = class extends WebSocket {
  constructor(url) {
    super(url, { origin: location.origin })
    clients.add(this)
    this.on('error', () => {})
    this.once('close', () => clients.delete(this))
  }
}
const browser = await chromium.launch()
const host = await browser.newPage()
host.setDefaultTimeout(10000)
await mockArt(host)
await mockCatalog(host)
await host.route('**/music/catalog.json', (r) =>
  r.fulfill({
    json: Array.from({ length: 10 }, (_, i) => ({
      id: 'silence' + i,
      artist: '测试',
      title: '容量' + i,
      duration: 50,
      lrc: '[00:00.00]标记',
    })),
  })
)
await host.route('https://**/*', (r) => r.abort())
await host.route('**/api/search', (r) => r.fulfill({ status: 429 }))

const phone = await browser.newPage({
  viewport: { width: 320, height: 568 },
  isMobile: true,
  hasTouch: true,
})
phone.setDefaultTimeout(10000)
await mockArt(phone)
const peers = []
let active = 0
async function token() {
  const png = PNG.sync.read(
    Buffer.from(
      await host.locator('#pinCode').evaluate((c) => c.toDataURL().split(',')[1]),
      'base64'
    )
  )
  return jsQR(png.data, png.width, png.height).data.split('#r=')[1]
}
async function join(token) {
  return new Promise((resolve) => {
    let joined = false
    quickJoin(
      token,
      {
        open(peer) {
          peers.push(peer)
        },
        message(msg) {
          if (msg.type === 'welcome' && !joined) {
            joined = true
            active++
            resolve(true)
          }
        },
        leave() {
          if (joined) active--
          else resolve(false)
        },
      },
      () => resolve(false)
    )
  })
}
try {
  await host.goto(location.href)
  await host.click('#createRoom')
  await host.waitForSelector('#pinCode:visible')
  const t = await token()
  const limited = await browser.newPage()
  await mockArt(limited)
  await limited.routeWebSocket('**/pair/**', (ws) => ws.close({ code: 4429 }))
  await limited.goto(location.href + 'remote#r=' + t)
  await limited.getByText('加入过于频繁').waitFor({ timeout: 5000 })
  await limited.click('#retry')
  await limited.getByText('加入过于频繁').waitFor({ timeout: 5000 })
  await limited.click('#phoneHome')
  await limited.waitForSelector('#createRoom:visible')
  await limited.close()
  const first = await Promise.all(Array.from({ length: phoneLimit }, () => join(t)))
  assert.ok(first.every(Boolean))
  const count = async (n) =>
    host
      .locator('#presence')
      .filter({ hasText: n + ' 人在线' })
      .waitFor()
  await count(phoneLimit)
  const full = async () => {
    await phone.getByText('房间已满 · 12 / 12').waitFor()
    assert.ok(await phone.isHidden('#nickname'))
    assert.ok(await phone.isHidden('#phoneList'))
    assert.ok(await phone.isHidden('#nowPlaying'))
    assert.equal(await phone.textContent('#retry'), '重新加入')
    assert.equal(await phone.evaluate(() => sessionStorage.length), 0)
  }
  await phone.goto(location.href + 'remote#r=' + t)
  await full()
  await phone.tap('#retry')
  await full()
  const rotate = async () => {
    await host.click('#pin')
    await host.click('#panel details summary')
    await host.click('#rotate')
    await host.waitForSelector('#roomLink:visible')
    await host.click('#close')
    return token()
  }
  const rot = await rotate()
  assert.ok(t !== rot)
  assert.equal(await join(rot), false)
  await phone.tap('#retry')
  await phone.getByText('房间不存在或邀请已失效').waitFor()
  await phone.goto(location.href + 'remote#r=' + rot)
  await full()
  await host.click('#settings')
  await host.click('#manage')
  await host.getByText(/12 \/ 12 人在线，房间已满/).waitFor()
  await host.locator('[data-action=kick]').first().click()
  await host.click('#cancelKick')
  assert.equal(await join(rot), false)
  await host.locator('[data-action=kick]').first().click()
  await host.click('#confirmKick')
  await count(phoneLimit - 1)
  await host.waitForSelector('#pinCode:visible')
  const fresh = await token()
  assert.ok(fresh === rot, 'removal must preserve the current invitation')
  const won = await Promise.all([join(fresh), join(fresh), join(fresh)])
  assert.equal(won.filter(Boolean).length, 1)
  await count(phoneLimit)
  await phone.tap('#retry')
  await full()
  peers.at(-1).stop()
  await count(phoneLimit - 1)
  await phone.tap('#retry')
  await identify(phone, '补位成员')
  await count(phoneLimit)
  const changed = await rotate()
  assert.ok(changed !== fresh)
  await phone.waitForFunction((token) => location.hash === '#r=' + token, changed)
  assert.equal(await join(fresh), false)
  await phone.fill('#search', '容量')
  await phone.tap('#onlineSearch')
  await phone.getByText('搜索繁忙，请稍后再试。').waitFor()
  for (let i = 0; i < 9; i++)
    await phone.getByRole('button', { name: '点歌 容量' + i, exact: true }).tap()
  await phone.getByText('点歌过于频繁，请稍后再试。').waitFor()
  await phone.getByText('已点 7').waitFor()
  assert.equal(await host.textContent('#title'), '容量0')
  assert.equal(await host.textContent('#upNext'), '容量1')
  await count(phoneLimit)
  assert.equal(active, phoneLimit - 1)
  console.log(
    'Passed: encrypted room-wide 12-phone cap, rotation, concurrent admission, removal and retry'
  )
} finally {
  for (const c of clients) c.close()
  await browser.close()
  srv.close()
  globalThis.WebSocket = original
  delete globalThis.location
}
