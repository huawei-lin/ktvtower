import { openPlayer, closePlayer, expandControls, identify, mockArt } from './phone.mjs'
import { stageRelease, stageDuringPoll, applyRelease, checkUpdate } from './release.mjs'
import { mockCatalog } from './silence.mjs'
import { observe } from './controls.mjs'
import { chromium } from 'playwright'
import { server } from '../scripts/serve.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import jsQR from 'jsqr'
const errors = []
const srv = server().listen(0, '127.0.0.1')
await once(srv, 'listening')
const url = process.env.TEST_SITE || 'http://127.0.0.1:' + srv.address().port + '/'
const browser = await chromium.launch()
const pages = []
async function page(phone = false) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: new URL(url).hostname === '127.0.0.1',
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  })
  const p = await context.newPage()
  pages.push(p)
  await observe(p)
  await mockArt(p)
  await mockCatalog(p)
  p.setDefaultTimeout(10000)
  p.on('pageerror', (err) => {
    console.log('JS error', err.message)
    errors.push(err)
  })
  p.on('console', (m) => {
    if (m.type() === 'error')
      console.log(
        m
          .text()
          .replace(/[a-f0-9]{24,}/g, '[redacted]')
          .slice(0, 210)
      )
  })
  return p
}
async function decode(p, selector = '#roomLink') {
  await p.waitForSelector(selector + ':visible')
  const { data, w } = await p
    .locator(selector)
    .evaluate((c) => ({ data: c.toDataURL().split(',')[1], w: c.width }))
  const { PNG } = await import('pngjs')
  const f = PNG.sync.read(Buffer.from(data, 'base64'))
  const qr = jsQR(f.data, w, w)
  assert(qr, 'unreadable QR')
  return qr.data
}
const snapTag = process.env.TEST_SITE ? '' : '-http'
await mkdir('test-results', { recursive: true })
try {
  const host = await page()
  const startup = []
  host.on('worker', () => startup.push('worker'))
  host.on('websocket', () => startup.push('socket'))
  host.on('request', (r) => {
    if (/^\/app-[A-Z0-9]+\.js$/.test(new URL(r.url()).pathname)) startup.push('room')
    if (r.url().includes('/music/')) startup.push('music')
  })
  // A stale, unversioned shared script used to break creation on a new release.
  const legacy = /\/(main|chunk|app)\.js$/
  const stale = (r) =>
    r.fulfill({ contentType: 'text/javascript', body: 'throw Error("stale release")' })
  await host.route(legacy, stale)
  await host.goto(url)
  await host.waitForSelector('#createRoom')
  assert.match(await host.getAttribute('script[type="module"]', 'src'), /^\.\/main-[A-Z0-9]+\.js$/)
  const version = await host.getAttribute('html', 'data-version')
  assert.match(version, /^[a-f0-9]{20}$/)
  assert.equal(
    (await host.evaluate(async () => (await fetch('./version.json')).json())).version,
    version
  )
  await host.screenshot({ path: `test-results/home${snapTag}.png` })
  await host.setViewportSize({ width: 390, height: 844 })
  await host.screenshot({ path: `test-results/mobile-home${snapTag}.png` })
  assert.equal(await host.evaluate(() => document.documentElement.scrollWidth), 390)
  await host.getByRole('button', { name: '预览 江南' }).click()
  assert.equal(await host.textContent('.demoWords b'), '江南')
  assert.equal(await host.locator('#joinRoom').count(), 0)
  await host.setViewportSize({ width: 1440, height: 900 })
  assert.deepEqual(startup, [])
  assert.equal(await host.textContent('#roomNumber'), '')
  await host.click('#createRoom')
  await host.waitForSelector('#roomNumber:visible')
  assert.equal(new URL(host.url()).pathname, '/screen')
  assert.equal(new URL(host.url()).hash, '')
  assert.equal(startup.filter((v) => v === 'worker').length, 1)
  assert.equal(startup.filter((v) => v === 'room').length, 1)
  await host.unroute(legacy, stale)
  assert.equal(await host.isVisible('#toast'), false)
  const room = await host.textContent('#roomNumber')
  assert.match(room, /^房间 [1-9]\d{5}$/)
  assert.equal(await host.locator('.brand').innerText(), 'KTV Tower')
  assert.match(await host.title(), /^KTV Tower/)
  await host.waitForTimeout(550)
  if (process.env.TEST_SITE) await host.waitForSelector('#pin:visible')
  await host.screenshot({ path: `test-results/stage${snapTag}.png` })
  assert.equal(await host.locator('#library,#queue').count(), 0)
  assert.equal(await host.locator('input[type=file]').count(), 0)
  await host.locator('#line').filter({ hasText: '等待点歌' }).waitFor()
  async function pair(host) {
    await host.click('#invite')
    const offer = await decode(host, '#roomLink')
    await host.click('#close')
    const phone = await page(true)
    await phone.goto(offer)
    await phone.getByText('已连接', { exact: true }).waitFor({ timeout: 16000 })
    return phone
  }
  async function singleScan() {
    const shared = await decode(host, '#pinCode')
    assert.ok(shared.startsWith(url + 'remote#r='))
    const group = await Promise.all([page(true), page(true)])
    const packets = [],
      sockets = []
    for (const p of group)
      p.on('websocket', (s) => {
        const frames = { sent: 0, received: 0 }
        sockets.push(frames)
        s.on('framesent', (f) => {
          frames.sent++
          packets.push(f.payload)
        })
        s.on('framereceived', (f) => {
          frames.received++
          packets.push(f.payload)
        })
      })
    await Promise.all(
      group.map(async (p) => {
        await p.goto(shared)
        await p.getByText('已连接', { exact: true }).waitFor({ timeout: 22000 })
      })
    )
    await host.getByText('2 人在线', { exact: true }).waitFor()
    for (const p of group)
      await p.locator('#phoneRoom').filter({ hasText: room }).waitFor({ state: 'attached' })
    assert.ok((await decode(host, '#pinCode')) === shared)
    await host.click('#settings')
    assert.ok((await decode(host, '#pinCode')) === shared)
    await host.click('#close')
    await host.click('#invite')
    await host.click('#panel summary')
    await host.click('#rotate')
    await host.waitForSelector('#roomLink:visible')
    assert.equal(await host.textContent('#roomNumber'), room)
    assert.ok((await decode(host, '#roomLink')) !== shared)
    await host.click('#close')
    // Each phone keeps the same socket for the encrypted handshake, ready signal and room state.
    assert.equal(sockets.length, 2)
    assert.ok(sockets.every((s) => s.sent >= 2 && s.received >= 3))
    assert.ok(packets.every((p) => !p.includes(shared.split('#r=')[1].slice(32, 96))))
    assert.ok(packets.every((p) => /^[a-z0-9+/=]+$/i.test(p)))
    await group[1].goto('about:blank')
    await group[1].goto(shared)
    await group[1].getByText('房间不存在或邀请已失效').waitFor({ timeout: 22000 })
    assert.equal(await group[1].isVisible('#retry'), false)
    await host.getByText('1 人在线').waitFor({ timeout: 20000 })
    console.log(
      'Shared QR: concurrent guests, no busy-room rotation, old invitation rejected, persistent encrypted sockets'
    )
    await group[1].context().close()
    return group[0]
  }
  const phone = process.env.TEST_SITE ? await singleScan() : await pair(host)
  const admin = await pair(host)
  await host.getByText('2 人在线', { exact: true }).waitFor()
  assert.ok(await host.locator('#guideStepScan').evaluate((el) => el.classList.contains('done')))
  assert.equal(await host.textContent('#guideScanChip'), '已完成')
  for (const p of [phone, admin])
    await p.locator('#phoneRoom').filter({ hasText: room }).waitFor({ state: 'attached' })
  await identify(phone, '小林')
  assert.equal(new URL(phone.url()).pathname, '/remote')
  await stageDuringPoll(phone)
  await identify(admin, '房主测试')
  await host.click('#settings')
  assert.equal(await host.locator('#admin').count(), 0)
  await host.click('#manage')
  await host.getByRole('button', { name: /设为管理员 房主测试/ }).click()
  await host.getByRole('button', { name: /设为管理员 小林/ }).click()
  await phone.click('#pending')
  await phone.click('#phoneManage')
  assert.equal(await phone.locator('[data-action=kick],[data-action=grant]').count(), 0)
  await host.getByRole('button', { name: /撤销管理 小林/ }).click()
  await phone.locator('#phoneManage').waitFor({ state: 'detached' })
  assert.equal(await phone.isVisible('#panel'), false)
  await host.click('#close')
  await phone.click('#pick')
  await admin.click('#pending')
  await admin.click('#phoneManage')
  // A room-wide language change must preserve open dialogs, roles and live input.
  await phone.fill('#search', '搜索')
  await host.click('#settings')
  await host.click('#roomEn')
  await host.click('#roomEn')
  await host.locator('#heading').filter({ hasText: 'Room settings' }).waitFor()
  for (const p of [phone, admin]) {
    await p.getByText('Connected', { exact: true }).waitFor()
    assert.equal(await p.locator('#roomEn').count(), 0)
  }
  assert.equal(await phone.inputValue('#search'), '搜索')
  assert.equal(await phone.textContent('#onlineSearch'), 'Search')
  await admin.getByRole('button', { name: /Remove 小林/ }).waitFor()
  await host.press('#roomZh', 'Enter')
  await phone.getByText('已连接', { exact: true }).waitFor()
  assert.equal(await phone.inputValue('#search'), '搜索')
  await phone.fill('#search', '')
  await host.click('#close')
  await admin.getByRole('button', { name: /移除 小林/ }).click()
  await admin.click('#cancelKick')
  assert.equal(await admin.locator('[data-action=kick]').count(), 1)
  await admin.click('#close')
  await admin.click('#pick')
  if (process.env.TEST_SITE) {
    const spare = await page(true)
    const old = await decode(host, '#pinCode')
    await host.click('#settings')
    await host.click('#roomEn')
    await spare.goto(old)
    await spare.locator('#save').filter({ hasText: 'Start' }).waitFor()
    await spare.fill('#name', '搜索')
    await host.click('#roomZh')
    await spare.locator('#save').filter({ hasText: '开始点歌' }).waitFor()
    assert.equal(await spare.inputValue('#name'), '搜索')
    await host.click('#close')
    await spare.fill('#name', ' 小林 ')
    await spare.click('#save')
    await spare.getByText('昵称已被使用，请更换昵称').waitFor()
    assert.ok(await spare.isVisible('#name'))
    await spare.fill('#name', '小周')
    await spare.click('#save')
    await spare.locator('#name').waitFor({ state: 'hidden' })
    await admin.click('#pending')
    await admin.click('#phoneManage')
    await admin.getByRole('button', { name: /移除 小周 · 4 号/ }).click()
    await admin.click('#confirmKick')
    await spare.getByText('已被房主移出房间').waitFor()
    await host.getByText('2 人在线', { exact: true }).waitFor()
    assert.ok((await decode(host, '#pinCode')) === old, 'admin removal keeps the invitation')
    await host.click('#pin')
    await host.click('#body summary')
    await host.click('#rotate')
    await host.waitForSelector('#roomLink:visible')
    assert.ok((await decode(host, '#roomLink')) !== old)
    await host.click('#close')
    await admin.click('#pick')
    await spare.context().close()
  }
  // Desktop right-side song-picking sidebar: icon-only toggle, search/picks/queue, host queueing without consuming phone slots, and playback controls.
  assert.ok(
    await host.evaluate(() => {
      const [pick, full, cfg] = ['hostPickToggle', 'screenMode', 'settings'].map((id) => {
        const el = document.getElementById(id)
        const rect = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return {
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          shadow: style.boxShadow,
        }
      })
      return (
        pick.w === full.w &&
        pick.h === full.h &&
        pick.w === cfg.w &&
        pick.shadow === cfg.shadow &&
        pick.shadow !== 'none'
      )
    }),
    'host pick toggle matches fullscreen and settings circular ring styling'
  )
  await host.click('#hostPickToggle')
  await host.waitForSelector('#hostDrawer:visible')
  assert.equal(await host.getAttribute('#hostPickToggle', 'aria-expanded'), 'true')
  // Onboarding stays inside the left pane without overlapping the open sidebar on desktop.
  assert.ok(
    await host.evaluate(() => {
      const guide = document.querySelector('#onboarding')
      const drawer = document.querySelector('#hostDrawer')
      if (!guide || guide.hidden) return true
      return guide.getBoundingClientRect().right <= drawer.getBoundingClientRect().left + 1
    }),
    'onboarding must not clip behind the open host drawer'
  )
  await host.click('#hostTabRecommend')
  await host.waitForSelector('#hostDrawer .pickNames button')
  await host.click('#hostTabQueue')
  await host.waitForSelector('#hostDrawer #waiting')
  await host.click('#hostTabSearch')
  await host.waitForSelector('#hostDrawer #songs .row')
  await host.locator('#hostDrawer').getByRole('button', { name: '点歌 测试甲' }).click()
  await host.waitForFunction(() => document.querySelector('#audio').currentTime > 0)
  await host.getByText('2 人在线', { exact: true }).waitFor()
  await host.waitForSelector('#hostDrawerControls:visible')
  await host.click('#hostDrawerPlay')
  await host.locator('#hostDrawerPlay').filter({ hasText: '继续' }).waitFor()
  await host.click('#hostDrawerPlay')
  await host.locator('#hostDrawerPlay').filter({ hasText: '暂停' }).waitFor()
  await host.click('#hostDrawerRestart')
  await host.waitForFunction(() => document.querySelector('#audio').currentTime < 1.5)
  await host.click('#hostDrawerSkip')
  await host.locator('#hostDrawerControls').waitFor({ state: 'hidden' })
  await host.click('#hostDrawerClose')
  await host.locator('#hostDrawer').waitFor({ state: 'hidden' })
  assert.equal(await host.getAttribute('#hostPickToggle', 'aria-expanded'), 'false')

  // Block further HTTP on the phones; only the host may request audio.
  for (const p of [phone, admin]) await p.route('**/*', (r) => r.abort())
  const media = []
  host.on('request', (r) => {
    if (r.url().endsWith('.mp3')) media.push(r.url())
  })
  await Promise.all(
    [phone, admin].map((p) =>
      p.waitForFunction(() => {
        const b = [...document.querySelectorAll('button')].find(
          (el) => el.getAttribute('aria-label') === '点歌 测试甲'
        )
        return b && !b.disabled
      })
    )
  )
  await Promise.all(
    [phone, admin].map((p) =>
      p.getByRole('button', { name: '点歌 测试甲' }).evaluate((b) => b.click())
    )
  )
  await host.waitForFunction(() => document.querySelector('#audio').currentTime > 0)
  const extra = await host.context().newPage()
  await extra.goto(url)
  await extra.getByText('此浏览器已有房间', { exact: false }).waitFor({ timeout: 5000 })
  assert.equal(await extra.isVisible('#stage'), false)
  assert.ok(
    await extra.evaluate(async () =>
      (await navigator.locks.query()).held.some((lock) => lock.name === 'ktvtower-player')
    )
  )
  assert.equal(await extra.locator('audio').evaluate((a) => a.paused), true)
  await openPlayer(admin)
  await admin.getByText('测试甲 · 来自', { exact: false }).waitFor()
  await closePlayer(admin)
  await admin.getByRole('button', { name: '点歌 测试丙' }).click()
  await host
    .locator('#upNext')
    .filter({ hasText: /^测试丙$/ })
    .waitFor()
  await admin.getByRole('button', { name: '点歌 测试乙' }).click()
  await phone.getByText('已点 2').waitFor()
  await phone.waitForTimeout(2800)
  await phone.screenshot({ path: `test-results/phone${snapTag}.png` })
  await phone.click('#pending')
  assert.equal(await phone.locator('button[title="删除"]').count(), 2)
  await phone.getByRole('button', { name: '删除' }).last().click()
  await phone.getByText('已点 1').waitFor()
  await admin.getByRole('button', { name: '点歌 测试乙' }).click()
  await phone.getByText('已点 2').waitFor()
  await phone.getByRole('button', { name: '置顶' }).click()
  await host
    .locator('#upNext')
    .filter({ hasText: /^测试乙$/ })
    .waitFor()
  await phone.locator('#songs .row').first().getByText('测试乙').waitFor()
  await phone.getByRole('button', { name: '上移' }).click()
  await host
    .locator('#upNext')
    .filter({ hasText: /^测试丙$/ })
    .waitFor()
  await openPlayer(phone)
  await expandControls(phone)
  await phone.locator('[data-cmd=restart]').click()
  await host.waitForFunction(() => document.querySelector('#audio').currentTime < 1)
  await phone.waitForTimeout(300)
  await openPlayer(admin)
  await expandControls(admin)
  await Promise.all(
    [phone, admin].map((p) => p.locator('[data-cmd=next]').evaluate((b) => b.click()))
  )
  await phone.locator('#mobileLine').filter({ hasText: '标记 1' }).waitFor()
  await phone.locator('#mobileLine').filter({ hasText: '标记 2' }).waitFor()
  await closePlayer(phone)
  assert.equal(await host.textContent('#line'), '测试丙')
  await closePlayer(admin)
  await phone.click('#lyricsTab')
  await admin.click('#lyricsTab')
  await phone.click('#delayLine')
  await admin.locator('#timingHint').filter({ hasText: '已延后 0.5 秒' }).waitFor()
  await admin.click('#advanceLine')
  await phone.getByText('拖动歌词可校准本曲', { exact: true }).waitFor()
  assert.equal(await phone.locator('#resetLine').count(), 0)
  await phone.click('#pending')
  await openPlayer(phone)
  await phone.waitForFunction(() => document.querySelector('#phoneProgress').value >= 4)
  assert.equal(await phone.textContent('#phoneDuration'), '00:50')
  await closePlayer(phone)
  const beforeUpdate = await host.locator('audio').evaluate((a) => a.currentTime)
  await stageRelease(host, { interrupt: true })
  await applyRelease(host)
  await admin.click('#pending')
  assert.ok(await admin.isVisible('#phoneManage'))
  await admin.click('#pick')
  assert.equal(await phone.textContent('#presence'), '已连接')
  assert.equal(await host.textContent('#roomNumber'), room)
  assert.equal(await host.textContent('#title'), '测试丙')
  await host.waitForFunction((t) => document.querySelector('#audio').currentTime > t, beforeUpdate)
  assert.equal(await host.locator('audio').evaluate((a) => a.paused), false)
  await Promise.all([host.waitForResponse('**/version.json'), checkUpdate(host)])
  assert.equal(await host.isVisible('#update'), false)
  // Keep the previous mock release out of the next room's startup check.
  await host.unroute('**/version.json')
  await openPlayer(phone)
  await expandControls(phone)
  await phone.locator('[data-cmd=play]').click()
  await host.waitForFunction(() => document.querySelector('#audio').paused)
  await host.mouse.move(200, 80)
  await host.click('#settings')
  await host.uncheck('#shared')
  await phone.locator('#remote').waitFor({ state: 'hidden' })
  await closePlayer(phone)
  assert.equal(await phone.locator('button[title="删除"]').count(), 0)
  await host.click('#close')
  await openPlayer(admin)
  await expandControls(admin)
  await admin.getByText('继续', { exact: true }).waitFor()
  const pausedAt = await admin.textContent('#phoneElapsed')
  await admin.waitForTimeout(1100)
  assert.equal(await admin.textContent('#phoneElapsed'), pausedAt)
  await host.click('#settings')
  await host.click('#manage')
  await host.getByRole('button', { name: /撤销管理 房主测试/ }).click()
  await admin.locator('#remote').waitFor({ state: 'hidden' })
  assert.ok(await admin.isHidden('#controlGroup'))
  await host.getByRole('button', { name: /设为管理员 房主测试/ }).click()
  await expandControls(admin)
  await admin.locator('#remote').waitFor()
  await host.click('#close')
  await admin.locator('[data-cmd=play]').click()
  await host.waitForFunction(() => !document.querySelector('#audio').paused)
  await host.locator('#audio').evaluate((a) => (a.currentTime = a.duration - 0.2))
  await host.waitForFunction(() => document.querySelector('#title').textContent === '测试乙')
  await admin.locator('#mobileSong').filter({ hasText: '测试乙 · 来自' }).waitFor()
  await admin.waitForTimeout(1000)
  await admin.locator('[data-cmd=next]').click()
  await host.waitForSelector('#first:visible')
  await host.click('#enlarge')
  await host.waitForSelector('#roomLink:visible')
  await host.click('#close')
  await closePlayer(admin)
  await extra.waitForFunction(
    async () =>
      !(await navigator.locks.query()).held.some((lock) => lock.name === 'ktvtower-player')
  )
  await extra.close()
  assert.equal(new Set(media.map((u) => new URL(u).pathname)).size, 3)
  assert.equal(media.length, 3)
  assert.ok(media.every((u) => /^https?.+\.mp3$/.test(u)))
  // Run two independent hosts on the same network, with one phone operating each.
  const other = await page()
  await other.goto(url)
  await other.click('#createRoom')
  await other.waitForSelector('#roomNumber:visible')
  const otherRoom = await other.textContent('#roomNumber')
  assert.match(otherRoom, /^房间 [1-9]\d{5}$/)
  assert.notEqual(otherRoom, room)
  let otherPhone
  if (process.env.TEST_SITE) {
    const link = await decode(other, '#pinCode')
    await other.click('#invite')
    await other.click('#close')
    otherPhone = await page(true)
    await otherPhone.goto(link)
  } else otherPhone = await pair(other)
  await identify(otherPhone, '小林')
  await openPlayer(otherPhone)
  await otherPhone.locator('#phoneRoom').filter({ hasText: otherRoom }).waitFor({ timeout: 22000 })
  await closePlayer(otherPhone)
  await Promise.all([
    admin.getByRole('button', { name: '点歌 测试甲' }).click(),
    otherPhone.getByRole('button', { name: '点歌 测试丙' }).click(),
  ])
  for (const p of [host, other])
    await p.waitForFunction(() => document.querySelector('#audio').currentTime > 0)
  assert.equal(await host.textContent('#title'), '测试甲')
  assert.equal(await other.textContent('#title'), '测试丙')
  await admin.getByRole('button', { name: '点歌 测试乙' }).click()
  await host.locator('#upNext').filter({ hasText: '测试乙' }).waitFor()
  await openPlayer(admin)
  await expandControls(admin)
  await host.mouse.move(210, 90)
  await host.click('#settings')
  const elapsed = await host.locator('audio').evaluate((a) => a.currentTime)
  await host.click('#roomEn')
  await admin.locator('#phoneNext > span').filter({ hasText: 'Up next' }).waitFor()
  assert.equal(await admin.textContent('#phoneNextTitle'), '测试乙')
  assert.match(await admin.textContent('#phoneNextBy'), / · Added by .+/)
  assert.equal((await admin.locator('#remote [data-cmd=next]').textContent()).trim(), 'Skip')
  assert.equal(await otherPhone.textContent('#presence'), '已连接')
  assert.equal(await other.getAttribute('body', 'lang'), 'zh-CN')
  assert.equal(await host.textContent('#title'), '测试甲')
  assert.ok(
    await host
      .locator('audio')
      .evaluate((a, previous) => !a.paused && a.currentTime >= previous, elapsed)
  )
  await host.click('#roomZh')
  await host.click('#close')
  await admin.locator('#phoneNext').filter({ hasText: '下一首' }).waitFor()
  assert.match(await admin.textContent('#phoneNextBy'), / · 来自 .+/)
  await admin.locator('[data-cmd=play]').click()
  await host.waitForFunction(() => document.querySelector('#audio').paused)
  assert.equal(await other.textContent('#upNext'), '暂无待播歌曲')
  assert.equal(await other.locator('audio').evaluate((a) => a.paused), false)
  await host.mouse.move(200, 80)
  await host.click('#settings')
  await host.click('#end')
  await host.click('#cancelEnd')
  assert.equal(await host.textContent('#upNext'), '测试乙')
  await host.click('#settings')
  assert.equal(await host.locator('#replaceRoom,#join').count(), 0)
  await host.click('#end')
  await Promise.all([host.waitForEvent('load'), host.click('#returnHome')])
  await host.waitForSelector('#createRoom')
  assert.equal(await host.evaluate(() => localStorage.getItem('ktvtower.host.v1')), null)
  await host.click('#createRoom')
  await host.waitForSelector('#roomNumber:visible')
  assert.notEqual(await host.textContent('#roomNumber'), room)
  await host.locator('#upNext').filter({ hasText: '用手机扫码选歌' }).waitFor({ state: 'attached' })
  for (const p of [phone, admin]) await p.getByText('房间已结束').waitFor()
  for (const p of [phone, admin]) await p.context().close()
  assert.equal(await other.textContent('#roomNumber'), otherRoom)
  assert.equal(await other.locator('audio').evaluate((a) => a.paused), false)
  await stageRelease(other)
  await openPlayer(otherPhone)
  await expandControls(otherPhone)
  await otherPhone.locator('[data-cmd=play]').click()
  await other.waitForFunction(() => document.querySelector('audio').paused)
  await other.waitForSelector('#update', { state: 'hidden', timeout: 5000 })
  assert.equal(await other.textContent('#title'), '测试丙')
  assert.equal(await otherPhone.textContent('#presence'), '已连接')
  await otherPhone.getByText('继续', { exact: true }).waitFor()
  await otherPhone.locator('[data-cmd=play]').click()
  await other.waitForFunction(() => !document.querySelector('audio').paused)
  await closePlayer(otherPhone)
  await stageRelease(otherPhone, { auto: true })
  await openPlayer(otherPhone)
  await expandControls(otherPhone)
  await otherPhone.locator('[data-cmd=next]').click()
  await other.waitForSelector('#first:visible')
  await closePlayer(otherPhone)
  await otherPhone.waitForSelector('#update', { state: 'hidden' })
  assert.equal(
    await otherPhone.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--test-release')
    ),
    'ready'
  )
  await other.waitForSelector('#update', { state: 'hidden' })
  assert.equal(
    await other.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--test-release')
    ),
    'ready'
  )
  console.log('Passed: separate random rooms, queues, controls, cancellation and room replacement')
  await otherPhone.getByRole('button', { name: '点歌 测试乙' }).click()
  await otherPhone.getByRole('button', { name: '点歌 测试甲' }).click()
  await other.locator('#upNext').filter({ hasText: '测试甲' }).waitFor()
  await otherPhone.click('#pending')
  await otherPhone.reload()
  await otherPhone.locator('#nickname span').filter({ hasText: '小林' }).waitFor({ timeout: 22000 })
  assert.ok(!(await otherPhone.isVisible('#name')))
  await otherPhone.waitForSelector('#pending[aria-current=page]')
  await otherPhone.waitForSelector('#waiting[aria-pressed=true]')
  await otherPhone.getByRole('button', { name: '删除' }).waitFor()
  await otherPhone.click('#pick')
  await other.click('#settings')
  await other.click('#backHome')
  assert.equal(other.url(), new URL('/', url).href)
  await other.getByRole('button', { name: '回到房间' }).waitFor()
  assert.equal(await other.locator('audio').evaluate((a) => a.paused), true)
  assert.equal(await other.isVisible('#pin'), false)
  const pausedDeadline = await other.evaluate(
    () => JSON.parse(localStorage.getItem('ktvtower.host.v1')).expires
  )
  await other.click('.privacyLink')
  await other.waitForSelector('#privacy[open]')
  await other.click('#langSwitch')
  assert.equal(await other.textContent('#privacy h3'), 'In your room')
  assert.equal(await other.textContent('#privacy h3:last-of-type'), 'Feedback you send')
  assert.match(await other.textContent('#privacy'), /Apple Music results for 6 hours/)
  assert.equal(other.url(), new URL('/en', url).href)
  assert.equal(await other.getAttribute('html', 'lang'), 'en')
  await other.getByRole('button', { name: 'Return to room' }).waitFor()
  assert.equal(
    await other.evaluate(() => JSON.parse(localStorage.getItem('ktvtower.host.v1')).expires),
    pausedDeadline
  )
  await openPlayer(otherPhone)
  await otherPhone.getByText('等待大屏返回').waitFor()
  await closePlayer(otherPhone)
  await otherPhone.getByRole('button', { name: '点歌 测试丙' }).click()
  await otherPhone.getByText('已点 2').waitFor()
  await other.click('#langSwitch')
  assert.equal(other.url(), new URL('/', url).href)
  await other.getByRole('button', { name: '回到房间' }).waitFor()
  assert.equal(await other.textContent('#privacy h3'), '房间里的信息')
  assert.equal(await other.textContent('#privacy h3:last-of-type'), '主动提交的反馈')
  assert.match(await other.textContent('#privacy'), /不关联用户或房间/)
  await other.click('#createRoom')
  await other.waitForSelector('#hint:visible')
  assert.equal(other.url(), new URL('/screen', url).href)
  assert.equal(await other.textContent('#roomNumber'), otherRoom)
  await openPlayer(otherPhone)
  await expandControls(otherPhone)
  await otherPhone.locator('[data-cmd=play]').click()
  await other.waitForFunction(() => !document.querySelector('#audio').paused)
  await closePlayer(otherPhone)
  console.log('Passed: browse homepage and resume without disconnecting or losing the queue')
  const expiry = () =>
    other.evaluate(() => JSON.parse(localStorage.getItem('ktvtower.host.v1')).expires)
  const deadline = await expiry()
  await other.reload()
  await other.locator('#upNext').filter({ hasText: '测试甲' }).waitFor()
  assert.equal(await other.textContent('#title'), '测试乙')
  assert.equal(await other.textContent('#roomNumber'), otherRoom)
  assert.equal(await expiry(), deadline)
  await other.addInitScript(() => {
    const now = Date.now()
    Date.now = () => now + 61 * 60000
  })
  await other.reload()
  await other.waitForSelector('#createRoom')
  assert.ok(await other.evaluate(() => localStorage.getItem('ktvtower.host.v1') === null))
  console.log('Passed: real queue restoration and expiry after 61 simulated minutes')
  for (const p of [other, otherPhone]) await p.context().close()
  const newRoom = await host.textContent('#roomNumber')
  const newCode = process.env.TEST_SITE ? await decode(host, '#pinCode') : null
  const updateGuest = await pair(host)
  await identify(updateGuest, '更新验证')
  await updateGuest.getByRole('button', { name: '点歌 测试甲' }).click()
  await host.waitForFunction(() => document.querySelector('audio').currentTime > 0)
  await host.locator('audio').evaluate((a) => (a.currentTime = 12))
  await stageRelease(host)
  await applyRelease(host)
  assert.ok(await host.locator('audio').evaluate((a) => !a.paused && a.currentTime >= 12))
  assert.equal(await updateGuest.textContent('#presence'), '已连接')
  await host.reload()
  await host.waitForSelector('#hint:visible')
  assert.equal(await host.textContent('#roomNumber'), newRoom)
  if (newCode) assert.ok((await decode(host, '#pinCode')) === newCode)
  assert.equal(await host.textContent('#title'), '测试甲')
  assert.equal(await host.locator('audio').evaluate((a) => a.paused), true)
  assert.ok(await host.locator('#seek').evaluate((e) => Number(e.value) >= 12))
  await host.click('#hint')
  await host.waitForFunction(
    () =>
      document.querySelector('audio').currentTime >= 12 && !document.querySelector('audio').paused
  )
  await host.goto('about:blank')
  await host.goto(url)
  await host.waitForSelector('#hint:visible')
  assert.equal(await host.textContent('#roomNumber'), newRoom)
  await host.click('#settings')
  await host.click('#end')
  assert.equal(await host.locator('#newRoom').count(), 0)
  await Promise.all([
    host.waitForEvent('load'),
    host.getByRole('button', { name: '解散并返回首页' }).click(),
  ])
  await host.waitForSelector('#createRoom')
  assert.equal(await host.textContent('#roomNumber'), '')
  assert.equal(await host.evaluate(() => localStorage.getItem('ktvtower.host.v1') === null), true)
  await host.reload()
  await host.waitForSelector('#createRoom:visible')
  assert.equal(await host.isVisible('#stage'), false)
  console.log(
    'Passed: host lock, resume after update and revisit, paused seek and explicit cleanup'
  )
  assert.equal(new URL(host.url()).pathname, '/')
  await Promise.all([host.waitForEvent('load'), checkUpdate(host)])
  await host.waitForSelector('#createRoom')
  assert.equal(await host.textContent('#roomNumber'), '')
  await host.click('#createRoom')
  await host.click('#settings')
  assert.equal(await host.locator('#remember,#memoryHint').count(), 0)
  await host.click('#roomEn')
  const savedRoom = await host.textContent('#roomNumber')
  await host.reload()
  await host.waitForSelector('#roomNumber:visible')
  assert.equal(await host.textContent('#roomNumber'), savedRoom)
  await host.click('#settings')
  assert.equal(await host.getAttribute('#roomEn', 'aria-pressed'), 'true')
  await host.click('#roomZh')
  await host.click('#end')
  await Promise.all([host.waitForEvent('load'), host.click('#returnHome')])
  await host.reload()
  await host.waitForSelector('#createRoom')
  assert.ok(await host.evaluate(() => localStorage.getItem('ktvtower.host.v1') === null))
  console.log(
    'Passed: landing page, silent preview, update prompt, verified download and automatic reload'
  )
  // A sleeping host must discard the room before accepting input on wake.
  await host.click('#createRoom')
  await host.waitForSelector('#roomNumber:visible')
  const leaseGuest = process.env.TEST_SITE ? await page(true) : await pair(host)
  if (process.env.TEST_SITE) await leaseGuest.goto(await decode(host, '#pinCode'))
  await identify(leaseGuest, '小林')
  await leaseGuest.waitForSelector('#songs .row')
  await host.evaluate(() => {
    const now = Date.now
    Date.now = () => now() + 55 * 60000
  })
  await leaseGuest.getByRole('button', { name: '点歌 测试乙' }).click()
  await host.waitForFunction(
    () => JSON.parse(localStorage.getItem('ktvtower.host.v1')).expires > Date.now() + 55 * 60000
  )
  await host.evaluate(() => {
    const now = Date.now
    Date.now = () => now() + 61 * 60000
    window.dispatchEvent(new Event('focus'))
  })
  await host.waitForSelector('#createRoom')
  await leaseGuest.getByText('房间已结束').waitFor()
  assert.ok(
    await leaseGuest.evaluate(
      () =>
        !location.hash &&
        !document.querySelector('#phoneRoom').textContent &&
        !document.querySelector('#phoneList').textContent
    )
  )
  assert.equal(await host.evaluate(() => localStorage.getItem('ktvtower.host.v1')), null)
  console.log(
    'Passed: remote action extends the lease, sleep expiry clears host and connected guest'
  )
  await leaseGuest.context().close()
  await host.reload()
  await host.waitForSelector('#createRoom')
  // UX polish: keyboard shortcuts, final-15s highlight, turn reminders, skip attribution,
  // and pure-memory BroadcastChannel cross-tab homepage resume + phone takeover.
  await host.click('#createRoom')
  await host.waitForSelector('#roomNumber:visible')
  const uxRoomNum = (await host.textContent('#roomNumber')).match(/\d{6}/)[0]
  await host.keyboard.press('/')
  await host.waitForSelector('#hostDrawer:visible')
  assert.equal(await host.evaluate(() => document.activeElement?.id), 'search')
  // Idle guided onboarding must fit cleanly to the left of #hostDrawer without overlapping it,
  // and song rows + thumbnails inside #hostDrawer must stay bounded inside the drawer width.
  assert.ok(
    await host.evaluate(() => {
      const drawer = document.querySelector('#hostDrawer').getBoundingClientRect()
      const guide = document.querySelector('#onboarding').getBoundingClientRect()
      const row = document.querySelector('#hostDrawerBody .row')
      const art = row?.querySelector('.songArt')?.getBoundingClientRect()
      const add = row?.querySelector('button.add')?.getBoundingClientRect()
      return (
        guide.right <= drawer.left + 1 &&
        art &&
        art.width <= 72 &&
        art.height <= 52 &&
        add &&
        add.right <= drawer.right + 1 &&
        add.width >= 32
      )
    }),
    'host drawer keeps onboarding clear and thumbnails/add buttons bounded'
  )
  await host.keyboard.type('f/')
  assert.equal(await host.inputValue('#search'), 'f/')
  assert.equal(await host.isVisible('#hostDrawer'), true)
  await host.keyboard.press('Escape')
  await host.waitForSelector('#hostDrawer', { state: 'hidden' })
  await host.click('#hostPickToggle')
  await host.waitForSelector('#hostDrawer:visible')
  await host.click('#hostTabRecommend')
  await host.evaluate(() => document.activeElement?.blur())
  await host.keyboard.press('/')
  assert.equal(await host.evaluate(() => document.activeElement?.id), 'search')
  await host.keyboard.press('Escape')
  await host.waitForSelector('#hostDrawer', { state: 'hidden' })

  const uxPhone1 = process.env.TEST_SITE ? await page(true) : await pair(host)
  if (process.env.TEST_SITE) await uxPhone1.goto(await decode(host, '#pinCode'))
  await identify(uxPhone1, '小陈')
  await uxPhone1.waitForSelector('#songs .row')
  const uxPhone2 = process.env.TEST_SITE ? await page(true) : await pair(host)
  if (process.env.TEST_SITE) await uxPhone2.goto(await decode(host, '#pinCode'))
  await identify(uxPhone2, '小王')
  await uxPhone2.waitForSelector('#songs .row')

  // Turn reminders: current + up next.
  await uxPhone1.getByRole('button', { name: '点歌 测试甲' }).click()
  await uxPhone1.locator('#toast').filter({ hasText: '轮到你上场：测试甲' }).waitFor()
  await uxPhone1.getByRole('button', { name: '点歌 测试乙' }).click()
  await uxPhone1.locator('#toast').filter({ hasText: '下一首轮到你唱：测试乙' }).waitFor()
  await host.waitForFunction(() => document.querySelector('#audio').readyState >= 1)

  // Desktop host drawer footer shows Lucide icons on restart/play/skip and toggles play icon cleanly.
  await host.click('#hostPickToggle')
  await host.waitForSelector('#hostDrawerControls:visible')
  assert.ok(
    await host.evaluate(() =>
      ['#hostDrawerRestart svg', '#hostDrawerPlayIcon svg', '#hostDrawerSkip svg'].every((sel) => {
        const svg = document.querySelector(sel)
        return svg && svg.getBoundingClientRect().width >= 14
      })
    ),
    'host drawer footer controls render Lucide icons'
  )
  await host.click('#hostDrawerPlay')
  await host.waitForFunction(
    () =>
      document.querySelector('#audio').paused &&
      document.querySelector('#hostDrawerPlayLabel').textContent === '继续' &&
      document.querySelector('#hostDrawerPlayIcon').dataset.icon === 'Play'
  )
  await host.click('#hostDrawerPlay')
  await host.waitForFunction(
    () =>
      !document.querySelector('#audio').paused &&
      document.querySelector('#hostDrawerPlayLabel').textContent === '暂停' &&
      document.querySelector('#hostDrawerPlayIcon').dataset.icon === 'Pause'
  )
  await host.click('#hostDrawerClose')
  await host.waitForSelector('#hostDrawer', { state: 'hidden' })

  // Final-15s big-screen highlight toggles cleanly on #upcoming.
  await host.evaluate(() => {
    const a = document.querySelector('#audio')
    a.currentTime = 10
    a.dispatchEvent(new Event('timeupdate'))
  })
  assert.equal(
    await host.evaluate(() => document.querySelector('#upcoming').classList.contains('endingSoon')),
    false
  )
  await host.evaluate(() => {
    const a = document.querySelector('#audio')
    a.currentTime = 38
    a.dispatchEvent(new Event('timeupdate'))
  })
  await host.waitForFunction(() =>
    document.querySelector('#upcoming').classList.contains('endingSoon')
  )
  await host.evaluate(() => {
    const a = document.querySelector('#audio')
    a.currentTime = 5
    a.dispatchEvent(new Event('timeupdate'))
  })
  await host.waitForFunction(
    () => !document.querySelector('#upcoming').classList.contains('endingSoon')
  )

  // Skip attribution notice on manual next.
  await uxPhone2.waitForTimeout(950)
  await openPlayer(uxPhone2)
  await expandControls(uxPhone2)
  await uxPhone2.locator('[data-cmd=next]').click()
  await host.locator('#toast').filter({ hasText: '小王 切到了下一首' }).waitFor()
  await uxPhone2.locator('#toast').filter({ hasText: '小王 切到了下一首' }).waitFor()
  await uxPhone1.locator('#toast').filter({ hasText: '轮到你上场：测试乙' }).waitFor()
  await closePlayer(uxPhone2)

  // Empty queue never triggers endingSoon even in the last 15s.
  await host.waitForFunction(() => document.querySelector('#audio').readyState >= 1)
  await host.evaluate(() => {
    const a = document.querySelector('#audio')
    a.currentTime = 38
    a.dispatchEvent(new Event('timeupdate'))
  })
  assert.equal(
    await host.evaluate(() => document.querySelector('#upcoming').classList.contains('endingSoon')),
    false
  )

  // Cross-tab BroadcastChannel homepage resume + phone takeover (zero localStorage).
  await host.click('#settings')
  await host.uncheck('#shared')
  await host.click('#manage')
  await host.getByRole('button', { name: /设为管理员 小陈/ }).click()
  await host.click('#close')
  await uxPhone1.getByRole('button', { name: '点歌 测试丙' }).click()
  await uxPhone1.click('#pending')
  await uxPhone1.waitForSelector('#phoneManage:visible')

  const siblingHome = await uxPhone1.context().newPage()
  pages.push(siblingHome)
  await observe(siblingHome)
  await mockArt(siblingHome)
  await mockCatalog(siblingHome)
  siblingHome.on('pageerror', (err) => errors.push(err))
  await siblingHome.goto(url)
  await siblingHome.waitForSelector('#resumePhoneRoom:visible')
  assert.equal(
    (await siblingHome.textContent('#resumePhoneRoom')).trim(),
    '恢复房间 · ' + uxRoomNum
  )
  assert.equal(
    await siblingHome.evaluate(
      () => sessionStorage.length === 0 && localStorage.getItem('ktvtower.phone-invite.v1') === null
    ),
    true
  )
  await siblingHome.click('#resumePhoneRoom')
  await uxPhone1.getByText('已在另一个页面连接').waitFor()
  await siblingHome.waitForSelector('#phoneLeave:visible')
  await siblingHome.locator('#nickname span').filter({ hasText: '小陈' }).waitFor()
  assert.equal(await siblingHome.getAttribute('#mobile', 'data-view'), 'queue')
  // Queued song ownership transferred (can still delete own song while sharedControls=false),
  // but admin privileges were NEVER transferred.
  assert.equal(await siblingHome.locator('#phoneManage').count(), 0)
  assert.equal(await siblingHome.locator('button[title="删除"]').count(), 1)

  const siblingHomeEn = await uxPhone1.context().newPage()
  pages.push(siblingHomeEn)
  await observe(siblingHomeEn)
  await mockArt(siblingHomeEn)
  await mockCatalog(siblingHomeEn)
  siblingHomeEn.on('pageerror', (err) => errors.push(err))
  await siblingHomeEn.goto(url + 'en')
  await siblingHomeEn.waitForSelector('#resumePhoneRoom:visible')
  assert.equal(
    (await siblingHomeEn.textContent('#resumePhoneRoom')).trim(),
    'Resume room · ' + uxRoomNum
  )
  await siblingHome.click('#phoneLeave')
  await siblingHome.click('#phoneExitAsk')
  await siblingHome.click('#confirmLeave')
  await siblingHomeEn.waitForSelector('#resumePhoneRoom', { state: 'hidden' })
  await siblingHomeEn.close()
  await siblingHome.close()
  await host.click('#settings')
  await host.click('#end')
  await Promise.all([host.waitForEvent('load'), host.click('#returnHome')])
  console.log(
    'Passed: keyboard shortcuts, final-15s highlight, turn reminders, skip attribution, and cross-tab handoff'
  )
  assert.deepEqual(errors, [])
  console.log(
    'Passed: two guests, QR pairing, online audio and simultaneous requests, playback, LRC, remote control and end'
  )
} catch (err) {
  for (const p of pages)
    if (!p.isClosed())
      console.error(
        (
          await p
            .locator('body')
            .innerText()
            .catch(() => '')
        ).slice(0, 440)
      )
  throw err
} finally {
  srv.close()
  await browser.close()
}
