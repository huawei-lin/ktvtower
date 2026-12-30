import { mockApple, loginApple } from './music-kit.mjs'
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
await mockApple(host)
await host.route('https://www.youtube-nocookie.com/embed/**', (r) =>
  r.fulfill({ contentType: 'text/html', body: 'Mock player' })
)
await host.route('**/api/search', (r) => r.fulfill({ status: 429 }))

const phone = await browser.newPage({
  viewport: { width: 320, height: 568 },
  isMobile: true,
  hasTouch: true,
})
phone.setDefaultTimeout(10000)
await mockArt(phone)
const peers = []
const senders = new Map()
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
    let joined = false,
      connection
    quickJoin(
      token,
      {
        open(peer) {
          connection = peer
          senders.set(peer, { results: [] })
          peers.push(peer)
        },
        message(msg) {
          const sender = senders.get(connection)
          if (msg.type === 'state') {
            sender.seq = msg.state.current?.seq
            sender.order = msg.state.order
            sender.queue = msg.state.queue
          }
          if (msg.type === 'nameResult') sender.name = msg.name
          if (msg.type === 'commentResult') sender.results.push(msg.status)
          if (msg.type === 'welcome' && !joined) {
            joined = true
            active++
            resolve(true)
          }
        },
        leave() {
          senders.delete(connection)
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
  const entries = [...senders]
  assert.equal(entries.length, phoneLimit - 1)
  entries.forEach(([peer], i) => peer.send({ op: 'name', id: 1, value: '客' + i }))
  async function until(predicate) {
    const deadline = Date.now() + 16000
    while (!predicate() && Date.now() < deadline) await host.waitForTimeout(40)
    assert.ok(predicate())
  }
  await until(() => entries.every(([, s]) => s.name && s.seq != null))
  const [peer, sender] = entries[0]
  async function playNext(id, value) {
    const previous = sender.seq
    peer.send({ op: 'add', id, value })
    await until(() => sender.queue.some((item) => item.id === id))
    peer.send({
      op: 'top',
      id: sender.queue.find((item) => item.id === id).seq,
      order: sender.order,
    })
    await until(() => sender.queue[0].id === id)
    await host.mouse.move(200, 40)
    await host.click('#settings')
    await host.click('#localSkip')
    await until(() => entries.every(([, s]) => s.seq !== previous))
  }
  async function assertBlocked() {
    peer.send({ op: 'react', id: sender.seq, value: 'clap' })
    peer.send({ op: 'comment', id: sender.seq, request: 99, value: '不可见' })
    await until(() => sender.results.length > 0)
    assert.deepEqual(sender.results.splice(0), ['rejected'])
    assert.equal(await host.locator('#danmaku,#audience').count(), 0)
  }
  await assertBlocked()
  await loginApple(host)
  await playNext('yt:TestVideo01', '容量 MV')
  await phone.click('#nowPlaying')
  await phone.locator('#reactionHint').filter({ hasText: 'YouTube' }).waitFor()
  await assertBlocked()
  await host.waitForTimeout(950)
  await playNext('am:535824738', '容量 Apple')
  await phone.waitForSelector('#commentText:enabled')
  await host.click('#settings')
  await host.uncheck('#allowInteractions')
  await phone.waitForSelector('#commentText:disabled')
  await assertBlocked()
  await host.check('#allowInteractions')
  await host.click('#close')
  await phone.waitForSelector('#commentText:enabled')
  await phone.fill('#commentText', '合唱🌹')
  const submit = phone.click('#sendComment')
  for (const [peer, sender] of entries) {
    const cmd = { op: 'comment', id: sender.seq, request: 1, value: '合唱🌹', name: '假冒' }
    peer.send({ ...cmd, id: -1 })
    peer.send({ ...cmd, value: 'a'.repeat(31) })
    peer.send(cmd)
    peer.send({ ...cmd, request: 2 })
  }
  await submit
  const shown = phone.getByText(/已上屏/).waitFor({ timeout: 16000 })
  await until(() => entries.every(([, s]) => s.results.length >= 4))
  assert.ok(entries.filter(([, s]) => s.results.includes('queued')).length >= 9)
  assert.equal(await host.locator('#danmaku').getByText('假冒').count(), 0)
  await until(() => entries.every(([, s]) => s.results.includes('shown')))
  for (const [, sender] of entries) {
    assert.deepEqual(sender.results.filter((r) => r !== 'queued').sort(), [
      'rejected',
      'rejected',
      'rejected',
      'shown',
    ])
  }
  await shown
  assert.equal(await host.textContent('#title'), '容量 Apple')
  assert.equal(await host.textContent('#upNext'), '容量1')
  console.log('Passed: 12 encrypted senders, stale track, over-limit, duplicate and queue drain')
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
