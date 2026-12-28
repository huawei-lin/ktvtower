import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { mockCatalog } from './silence.mjs'
import { identify, mockArt } from './phone.mjs'

const url = process.env.TEST_SITE || 'https://127.0.0.1:8848/'
const browser = await chromium.launch()
async function page(phone = false) {
  const p = await browser.newPage({
    ignoreHTTPSErrors: new URL(url).hostname === '127.0.0.1',
    viewport: phone ? { width: 375, height: 812 } : { width: 1280, height: 800 },
    isMobile: phone,
    hasTouch: phone,
  })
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
  await phone.goto(jsQR(data, width, height).data)
  await identify(phone, '更新测试')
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
  await phone.tap('[data-cmd=play]')
  await phone.getByText('已暂停', { exact: true }).waitFor()
  await host.waitForTimeout(1200)
  assert.equal(await host.isVisible('#upgrade'), true)
  assert.equal(await host.getAttribute('html', 'data-version'), '0'.repeat(20))
  await Promise.all([host.waitForEvent('load'), phone.tap('[data-cmd=next]')])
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
    'Passed: phone auto reload, draft and tab recovery, partial rollout retry, host pause, idle and manual reload'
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
