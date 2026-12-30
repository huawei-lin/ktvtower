import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { identify, mockArt, openPlayer, closePlayer, expandControls } from './phone.mjs'
import { mockCatalog } from './silence.mjs'

const site = process.env.TEST_SITE || 'https://127.0.0.1:8848/'
const browser = await chromium.launch()
const errors = []
const dictionaries = []
const examples = [
  [
    '晚風',
    '月光落在窗臺上',
    '風鈴輕輕搖晃',
    '雨滴畫了幾個圓',
    '你把星星藏進口袋',
    '等一班藍色的車',
    '我們沿著海岸線',
    '把晚風寫進明信片',
    '寄給明天的自己',
    '穿過橘色的路燈',
    '路牌指向那片海',
    '遠處傳來了笑聲',
    '轉角又見小花店',
  ],
  [
    '海邊',
    '街燈輕輕搖',
    '小雨落嚟',
    '海風吹過',
    '我哋慢慢行',
    '你望住個天',
    '我數住星星',
    '星光跟住我哋',
    '一齊行到海邊',
    '聽住海浪聲',
    '月光照住我',
    '街角有間小店',
    '我哋' + '一齊行到海邊'.repeat(4),
  ],
  [
    '夜空',
    '駅の前で',
    '小さな傘を',
    '君と二人で',
    '雨がやんだ',
    '水たまりに',
    '白い雲が',
    '夜風と歩こう',
    '小さな橋を',
    '渡ってゆこう',
    '明日の空に',
    '光を描く',
    '遠い街へ',
  ],
]
async function device(phone = false) {
  const page = await browser.newPage({
    ignoreHTTPSErrors: new URL(site).hostname === '127.0.0.1',
    viewport: phone ? { width: 390, height: 790 } : { width: 1280, height: 720 },
    isMobile: phone,
    hasTouch: phone,
  })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => errors.push(e.name))
  await page.route('**/*', (r) => {
    const url = new URL(r.request().url())
    if (url.origin !== new URL(site).origin) {
      errors.push(url.hostname)
      return r.abort()
    }
    if (/^\/(jyutping|romaji)-/.test(url.pathname)) {
      dictionaries.push(url.pathname.split('-')[0])
      assert.equal(url.search, '')
      assert.equal(r.request().method(), 'GET')
    }
    return r.continue()
  })
  await mockArt(page)
  await mockCatalog(page)
  if (!phone)
    await page.route('**/music/catalog.json', (r) =>
      r.fulfill({
        json: examples.map((lines, i) => ({
          id: 'silence' + i,
          title: ['测试甲', '测试乙', '测试丙'][i],
          artist: '测试',
          duration: 50,
          lrc: lines
            .map((text, j) => '[00:' + String(j * 3).padStart(2, '0') + ']' + text)
            .join('\n'),
        })),
      })
    )
  return page
}

try {
  await mkdir('test-results', { recursive: true })
  const host = await device()
  await host.goto(site)
  await host.click('#createRoom')
  const canvas = host.locator('#pinCode')
  await canvas.waitFor()
  const png = PNG.sync.read(
    Buffer.from(await canvas.evaluate((el) => el.toDataURL().split(',')[1]), 'base64')
  )
  const invite = jsQR(png.data, png.width, png.height).data
  const phone = await device(true)
  const second = await device(true)
  for (const [i, p] of [phone, second].entries()) {
    await p.goto(invite)
    await identify(p, i ? '小夏' : '小宇')
    await p.waitForSelector('#songs .row')
  }
  for (const name of ['测试甲', '测试乙', '测试丙'])
    await phone.getByRole('button', { name: '点歌 ' + name }).tap()
  await host.locator('#upNext').filter({ hasText: '测试乙' }).waitFor()
  const current = '#phoneLyrics strong'
  async function focusLine(name) {
    await host.locator('#title').filter({ hasText: name }).waitFor()
    await host.waitForFunction(() => document.querySelector('audio').currentTime > 0)
    await openPlayer(phone)
    await expandControls(phone)
    await phone.click('[data-cmd=play]')
    await host.waitForFunction(() => document.querySelector('audio').paused)
    await closePlayer(phone)
    await host.locator('audio').evaluate((a) => (a.currentTime = 21))
  }
  async function next() {
    await openPlayer(phone)
    await expandControls(phone)
    await phone.tap('[data-cmd=next]')
    await closePlayer(phone)
  }
  async function capture(name) {
    await phone.waitForSelector('#toast', { state: 'hidden' })
    await phone.waitForTimeout(650)
    await phone.screenshot({ path: 'test-results/lyrics-' + name + '.png' })
  }
  await focusLine('测试甲')
  for (const p of [phone, second]) await p.tap('#lyricsTab')
  await phone.locator(current).filter({ hasText: '把晚风写进明信片' }).waitFor()
  assert.deepEqual(dictionaries, [])
  assert.equal(await phone.locator('#phoneLyrics ruby').count(), 0)
  await capture('zh')
  let release
  const waiting = new Promise((resolve) => {
    release = resolve
  })
  await second.route('**/jyutping-*.js', async (r) => {
    await waiting
    await r.fallback()
  })
  await next()
  await focusLine('测试乙')
  const sounds = (p) => p.locator(current + ' rt').allTextContents()
  await phone.waitForSelector('[data-line="7"][aria-current] rt')
  assert.deepEqual(await sounds(phone), ['sing1', 'gwong1', 'gan1', 'zyu6', 'ngo5', 'dei6'])
  await second.locator(current).filter({ hasText: '星光跟住我哋' }).waitFor()
  await capture('yue')
  await phone.setViewportSize({ width: 320, height: 568 })
  assert(
    await phone
      .locator('#phoneLyrics')
      .evaluate((el) => el.scrollWidth === el.clientWidth && el.scrollLeft === 0)
  )
  await phone.waitForFunction(() => {
    const area = document.querySelector('#phoneLyrics')
    const active = area.querySelector('[aria-current]')
    return (
      Math.abs(
        active.offsetTop + active.offsetHeight / 2 - area.scrollTop - area.clientHeight / 2
      ) < 2
    )
  })
  const distance = await phone.locator('[data-line="8"]').evaluate((next) => {
    const row = next.previousElementSibling
    return next.offsetTop - row.offsetTop + (next.offsetHeight - row.offsetHeight) / 2
  })
  await phone.locator(current).hover()
  await phone.mouse.wheel(0, distance)
  await phone.waitForSelector('#alignLine:visible')
  await phone.waitForTimeout(650)
  assert.equal(await phone.getAttribute('[data-target]', 'data-line'), '8')
  await phone.tap('#alignLine')
  await second.locator(current).filter({ hasText: '一齐行到海边' }).waitFor()
  await phone.waitForSelector('[data-line="8"][aria-current] rt')
  assert.equal((await sounds(phone))[0], 'jat1')
  await phone.setViewportSize({ width: 390, height: 790 })
  await second.route('**/romaji-*.js', (r) => r.abort())
  await next()
  await focusLine('测试丙')
  await phone.waitForSelector('[data-line="7"][aria-current] rt')
  assert.deepEqual(await sounds(phone), ['yokaze', 'to', 'arukō'])
  await second.locator(current).filter({ hasText: '夜風と歩こう' }).waitFor()
  release()
  await capture('ja')
  assert.equal(await second.textContent(current), '夜風と歩こう')
  assert.equal(await second.locator('#phoneLyrics rt').count(), 0)
  assert.deepEqual(dictionaries.sort(), ['/jyutping', '/jyutping', '/romaji'])
  await host.click('#settings')
  await host.click('#end')
  await host.click('#returnHome')
  await phone.getByText('房间已结束').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Passed: simplified lyrics, on-demand Jyutping and romaji, narrow alignment, two phones, delayed and missing dictionaries'
  )
} finally {
  await browser.close()
}
