import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { identify, mockArt } from './phone.mjs'
import { mockCatalog } from './silence.mjs'

const site = process.env.TEST_SITE || 'https://127.0.0.1:8848/'
const local = new URL(site).hostname === '127.0.0.1'
const testSite = process.env.KTV_TEST_BADGE === '1'
const browser = await chromium.launch()

async function checkMark(page, home = false) {
  const { skew, colors, strokes, corners, tilt } = await page.evaluate(async (home) => {
    const mark = document.querySelector(home ? '.homeBar .mark' : 'header .mark')
    const icon = new Image()
    icon.src = document.querySelector('link[rel="icon"]').href
    await icon.decode()
    if (home) {
      const demo = document.querySelector('.demoBrand img')
      if (demo?.src !== icon.src) throw Error('Preview and tab should share the brand mark')
      await demo.decode()
    }
    const svg = new DOMParser().parseFromString(
      decodeURIComponent(icon.src.slice(icon.src.indexOf(',') + 1)),
      'image/svg+xml'
    )
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(icon, 0, 0, 40, 40)
    const alpha = (x, y) => ctx.getImageData(x, y, 1, 1).data[3]
    // Only the tallest bar reaches these two rows.
    const center = (y) => {
      const row = Array.from({ length: 40 }, (_, x) => alpha(x, y))
      return row.reduce((sum, a, x) => sum + a * x, 0) / row.reduce((a, b) => a + b)
    }
    return {
      skew: new DOMMatrix(getComputedStyle(mark).transform).c,
      colors: [...mark.children].map((bar) => {
        ctx.fillStyle = getComputedStyle(bar).backgroundColor
        return ctx.fillStyle
      }),
      strokes: [...svg.querySelectorAll('path')].map((bar) => bar.getAttribute('stroke')),
      corners: [alpha(4, 4), alpha(35, 4), alpha(4, 35), alpha(35, 35)],
      tilt: (center(7) - center(32)) / 25,
    }
  }, home)
  assert.equal(colors.length, 5)
  assert.deepEqual(strokes, colors)
  assert.deepEqual(corners, [0, 0, 0, 0])
  assert.ok(Math.abs(skew + Math.tan(Math.PI / 20)) < 0.001)
  assert.ok(Math.abs(tilt + skew) < 0.02)
}

async function check(page, mobile) {
  await checkMark(page)
  const badge = page.locator('#roomTestSite')
  assert.equal(await badge.count(), Number(testSite))
  if (testSite) assert.equal(await badge.textContent(), '测试版')
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [667, 375],
    [768, 1024],
    [1280, 720],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height })
    const dimensions = await page.evaluate(
      ({ mobile, testSite }) => {
        const nodes = [
          'header .brandName',
          '#presence',
          ...(mobile ? ['#nickname', '#feedback', '#phoneShare'] : ['#settings', '#screenMode']),
          ...(testSite ? ['#roomTestSite'] : []),
        ]
        const rects = nodes.map((s) => document.querySelector(s).getBoundingClientRect())
        const visible = rects.every(({ left, width, top, height, right, bottom }, i) => {
          const node = document.querySelector(nodes[i])
          const hit = document.elementFromPoint(left + width / 2, top + height / 2)
          return (
            width > 0 &&
            height > 0 &&
            left >= 0 &&
            right <= innerWidth &&
            top >= 0 &&
            bottom <= innerHeight &&
            node.contains(hit)
          )
        })
        const [brand, status] = rects
        const aligned =
          !mobile ||
          (Math.abs(brand.left - document.querySelector('#online').getBoundingClientRect().left) <
            1 &&
            brand.bottom <= status.top &&
            document.querySelector('header').offsetHeight === 62)
        const separated = rects.every((r, i) =>
          rects
            .slice(i + 1)
            .every(
              (s) =>
                r.bottom <= s.top || r.top >= s.bottom || r.left >= s.right || r.right <= s.left
            )
        )
        return { visible, aligned, separated }
      },
      { mobile, testSite }
    )
    assert.deepEqual(
      dimensions,
      { visible: true, aligned: true, separated: true },
      JSON.stringify({ width, mobile, dimensions })
    )
    if (local && mobile && (width === 320 || width === 390))
      await page
        .locator('header')
        .screenshot({ path: 'test-results/top-' + width + '-' + testSite + '.png' })
  }
}

try {
  let verificationRequests = 0
  const host = await browser.newPage({ ignoreHTTPSErrors: local })
  const phone = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    ignoreHTTPSErrors: local,
    viewport: { width: 320, height: 568 },
  })
  for (const page of [host, phone]) {
    page.on('request', (request) => {
      const { hostname, pathname } = new URL(request.url())
      if (hostname === 'challenges.cloudflare.com' || pathname === '/api/host-access')
        verificationRequests++
    })
    page.setDefaultTimeout(15000)
    await mockArt(page)
    await mockCatalog(page)
    await page.route(/^https:\/\/(?!127\.0\.0\.1)/, (r) =>
      new URL(r.request().url()).origin === new URL(site).origin ? r.fallback() : r.abort()
    )
  }
  await host.goto(site)
  await checkMark(host, true)
  assert.equal(await host.isVisible('#testSite'), testSite)
  await host.click('#createRoom')
  await host.waitForSelector('#pinCode:visible')
  const png = PNG.sync.read(
    Buffer.from(
      await host.locator('#pinCode').evaluate((c) => c.toDataURL().split(',')[1]),
      'base64'
    )
  )
  await phone.goto(jsQR(png.data, png.width, png.height).data)
  await identify(phone, '临时昵称测试')
  await host.locator('#presence').filter({ hasText: '1 人在线' }).waitFor()
  await check(phone, true)
  await check(host, false)
  await phone.reload()
  await phone.waitForSelector('#nickname:visible')
  await phone.locator('#presence').filter({ hasText: '已连接' }).waitFor()
  assert.equal(await phone.isVisible('#roomTestSite'), testSite)
  await host.click('#settings')
  await host.click('#end')
  await Promise.all([host.waitForEvent('load'), host.click('#returnHome')])
  await phone.getByText('房间已结束').waitFor()
  assert.equal(await host.isVisible('#testSite'), testSite)
  assert.equal(await host.isVisible('#roomTestSite'), false)
  if (local && !(await host.locator('body[data-host-check]').count()))
    assert.equal(verificationRequests, 0)
  console.log(
    'Passed: room badge, mobile brand, status and controls across six sizes, reload & dissolve'
  )
} finally {
  await browser.close()
}
