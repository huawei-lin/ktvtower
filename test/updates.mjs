import { openPlayer, closePlayer, expandControls, identify, mockArt } from './phone.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { mockCatalog } from './silence.mjs'
import { observe } from './controls.mjs'

const url = process.env.TEST_SITE || 'https://127.0.0.1:8848/'
const browser = await chromium.launch()
async function page(phone = false) {
  const p = await browser.newPage({
    ignoreHTTPSErrors: new URL(url).hostname === '127.0.0.1',
    viewport: phone ? { width: 375, height: 812 } : { width: 1280, height: 800 },
    isMobile: phone,
    hasTouch: phone,
  })
  await observe(p)
  await mockCatalog(p)
  await mockArt(p)
  p.setDefaultTimeout(18000)
  return p
}
// Keep the real deployed files and simulate an open tab from a previous build.
// A successful update must navigate, not just replace styles or change a label.
async function outdated(p, wake = 'focus') {
  await p.evaluate((wake) => {
    document.documentElement.dataset.version = '0'.repeat(20)
    document.documentElement.dataset.runtime = '1'.repeat(20)
    if (wake === 'pageshow')
      window.dispatchEvent(new PageTransitionEvent(wake, { persisted: true }))
    else window.dispatchEvent(new Event(wake))
  }, wake)
}
const host = await page()
const phone = await page(true)
try {
  await host.addInitScript(() => {
    const Native = window.WebSocket
    window.WebSocket = class extends Native {
      constructor(address) {
        const main = new URL(address).pathname.endsWith('/host')
        if (main && window.refuseHost) throw new Error('Simulated offline transport')
        super(address)
        if (main) window.hostSocket = this
      }
    }
  })
  await host.goto(url)
  const version = await host.getAttribute('html', 'data-version')
  assert.match(await host.getAttribute('html', 'data-runtime'), /^[a-f0-9]{20}$/)
  await host.click('#createRoom')
  await host.waitForSelector('#pinCode:visible')
  const number = await host.textContent('#roomNumber')
  const { data, width, height } = PNG.sync.read(
    Buffer.from(
      await host.locator('#pinCode').evaluate((c) => c.toDataURL().split(',')[1]),
      'base64'
    )
  )
  const invitation = jsQR(data, width, height).data
  await host.click('#invite')
  await host.evaluate(() => {
    window.refuseHost = true
    window.hostSocket.close()
  })
  await host.waitForSelector('#retryInvite:visible')
  assert.ok(await host.isHidden('#roomLink'))
  assert.ok(await host.isDisabled('#copyLink'))
  await host.waitForTimeout(650)
  await host.evaluate(() => {
    window.refuseHost = false
  })
  await host.click('#retryInvite')
  await host.waitForSelector('#roomLink:visible')
  assert.ok(await host.isEnabled('#copyLink'))
  assert.ok(await host.isHidden('#retryInvite'))
  await host.click('#close')
  await phone.goto(invitation)
  await identify(phone, '更新测试')
  // Reload a previously joined phone while no host is available. Six unsuccessful
  // handshakes exceed the old retry limit. Keep real WebSockets and shorten only the waits.
  await phone.tap('#lyricsTab')
  await host.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    window.dispatchEvent(new Event('offline'))
  })
  await host.waitForSelector('#pinCode', { state: 'hidden' })
  await host.click('#invite')
  await host.locator('#summary').filter({ hasText: '大屏已离线' }).waitFor()
  assert.ok(await host.isHidden('#retryInvite'))
  await host.click('#close')
  let attempts = 0
  phone.on('websocket', () => attempts++)
  await phone.addInitScript(() => {
    const wait = window.setTimeout
    if (!sessionStorage.getItem('fastRecoveryTest')) {
      sessionStorage.setItem('fastRecoveryTest', '1')
      window.setTimeout = (fn, ms, ...args) =>
        wait(fn, [800, 1600, 3200, 6400, 12000].includes(ms) ? 400 : ms, ...args)
    }
  })
  await phone.reload()
  await phone.getByText('正在等待大屏恢复连接…').waitFor()
  await phone.getByText('大屏可能已掉线、刷新或休眠，恢复后将自动重连。').waitFor()
  for (let i = 0; attempts < 7 && i < 120; i++) await phone.waitForTimeout(100)
  assert.ok(attempts >= 7, 'phone must keep checking while the host is offline')
  await host.evaluate(() => {
    delete navigator.onLine
    window.dispatchEvent(new Event('online'))
  })
  await host.waitForSelector('#pinCode:visible')
  await phone.locator('#nickname span').filter({ hasText: '更新测试' }).waitFor()
  await phone.waitForSelector('#phoneLyrics')
  assert.ok(phone.url() === invitation)
  await phone.tap('#pick')
  await phone.getByRole('button', { name: '点歌 测试甲' }).click()
  await host.waitForFunction(() => document.querySelector('audio').currentTime > 0)
  await phone.tap('#lyricsTab')
  await phone.waitForSelector('#phoneLyrics.full')
  const start = await host.locator('audio').evaluate((el) => el.currentTime)
  await phone.tap('#feedback')
  await phone.fill('#feedbackText', '保留未提交内容')
  await outdated(phone, 'pageshow')
  await phone.waitForSelector('#update:not([hidden])', { state: 'attached' })
  await phone.waitForTimeout(1100)
  assert.equal(await phone.inputValue('#feedbackText'), '保留未提交内容')
  await Promise.all([phone.waitForEvent('load'), phone.tap('#close')])
  await phone.waitForSelector('#phoneLyrics.full')
  await phone.locator('#nickname span').filter({ hasText: '更新测试' }).waitFor()
  assert.equal(await phone.getAttribute('html', 'data-version'), version)
  assert.equal(await phone.isVisible('#upgrade'), false)
  assert.ok(
    await host.locator('audio').evaluate((el, start) => !el.paused && el.currentTime > start, start)
  )
  // A partial rollout must retry without a second focus event.
  let partial = true
  await host.route('**/screen', (r) => {
    if (!partial || r.request().resourceType() !== 'fetch') return r.continue()
    partial = false
    return r.fulfill({ body: 'old document', contentType: 'text/html' })
  })
  await outdated(host)
  await host.waitForSelector('#upgrade:visible')
  assert.equal(partial, false)
  await openPlayer(phone)
  await expandControls(phone)
  await phone.tap('[data-cmd=play]')
  await phone.getByText('已暂停', { exact: true }).waitFor()
  await closePlayer(phone)
  await host.waitForTimeout(1200)
  assert.equal(await host.isVisible('#upgrade'), true)
  assert.equal(await host.getAttribute('html', 'data-version'), '0'.repeat(20))
  // Hold the host close handshake open. A phone that queues during this window
  // must prevent an idle reload, without losing the invitation or its connection.
  await host.evaluate(() => {
    const socket = window.hostSocket
    const close = socket.close.bind(socket)
    socket.close = () => {
      window.finishClose = close
    }
  })
  await phone.tap('#pick')
  await openPlayer(phone)
  await expandControls(phone)
  await phone.tap('[data-cmd=next]')
  await closePlayer(phone)
  await host.waitForFunction(() => !!window.finishClose)
  await phone.getByRole('button', { name: '点歌 测试丙' }).click()
  await host.waitForFunction(() => document.querySelector('#title').textContent === '测试丙')
  await host.evaluate(() => window.finishClose())
  await host.waitForSelector('#pinCode:visible')
  await host.waitForFunction(() => document.querySelector('audio').currentTime > 0)
  await host.waitForTimeout(1300)
  assert.equal(await host.getAttribute('html', 'data-version'), '0'.repeat(20))
  assert.equal(await phone.textContent('#presence'), '已连接')
  await host.evaluate(() => {
    window.hostSocket.addEventListener('close', (event) =>
      sessionStorage.setItem('closedBeforeReload', String(event.code))
    )
  })
  await openPlayer(phone)
  await expandControls(phone)
  await Promise.all([host.waitForEvent('load'), phone.tap('[data-cmd=next]')])
  assert.equal(await host.evaluate(() => sessionStorage.getItem('closedBeforeReload')), '1000')
  await host.waitForSelector('#pinCode:visible')
  assert.equal(await host.textContent('#roomNumber'), number)
  assert.equal(await host.getAttribute('html', 'data-version'), version)
  await host.getByText('1 人在线').waitFor()
  await phone.locator('#nickname span').filter({ hasText: '更新测试' }).waitFor()
  await phone.tap('#pick')
  await phone.getByRole('button', { name: '点歌 测试乙' }).click()
  await host.waitForFunction(() => document.querySelector('audio').currentTime > 0)
  await outdated(host)
  await host.waitForSelector('#upgrade:visible')
  await Promise.all([host.waitForEvent('load'), host.click('#upgrade')])
  await host.waitForSelector('#hint:visible')
  assert.equal(await host.textContent('#roomNumber'), number)
  assert.equal(await host.textContent('#title'), '测试乙')
  await host.getByText('1 人在线').waitFor()
  console.log(
    'Passed: invitation retry, delayed host, phone recovery, draft and tab, partial rollout, mid-update queue, graceful close, idle and manual reload'
  )
} finally {
  if (await host.isVisible('#settings')) {
    await host.mouse.move(180, 68)
    await host.click('#settings')
    await host.click('#end')
    await host.click('#returnHome')
    await host.waitForSelector('#createRoom')
  }
  await browser.close()
}
