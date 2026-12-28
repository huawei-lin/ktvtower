// Live metadata and image check. Block all frames and media, even if the UI changes.
import { chromium } from 'playwright'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import assert from 'node:assert/strict'
import { identify } from './phone.mjs'
import { mkdir } from 'node:fs/promises'
const site = process.env.TEST_SITE || 'https://127.0.0.1:8848/'
const browser = await chromium.launch()

const failures = []
const hits = []
async function page(phone = false) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    ignoreHTTPSErrors: new URL(site).hostname === '127.0.0.1',
  })

  const p = await context.newPage()
  p.setDefaultTimeout(22000)
  p.on('pageerror', (e) => failures.push(e.name))
  await p.route('**/*', (r) => {
    const request = r.request()
    if (request.resourceType() === 'media' || request.frame() !== p.mainFrame()) {
      failures.push('unexpected media or frame')
      return r.abort()
    }
    const u = new URL(request.url())
    if (phone && request.resourceType() === 'image' && u.hostname !== new URL(site).hostname) {
      if (request.headers().referer) failures.push('image referrer')
      if (!['puui.qpic.cn', 'i.ytimg.com', 'y.gtimg.cn'].includes(u.hostname)) return r.abort()
    }
    return r.continue()
  })
  p.on('response', (r) => {
    const u = new URL(r.url())
    if (r.request().resourceType() === 'image' && r.ok()) hits.push(u.href)
    if (!phone && u.origin !== new URL(site).origin) console.log('metadata', u.hostname, r.status())
  })
  p.on('requestfailed', (r) =>
    console.log('failed', new URL(r.url()).hostname, r.failure()?.errorText)
  )
  return p
}
const host = await page()
try {
  await mkdir('test-results', { recursive: true })
  const phone = await page(true)
  await host.goto(site)
  await host.waitForFunction(
    () =>
      [...document.querySelectorAll('#demoSongs img')].filter((img) => img.naturalWidth >= 300)
        .length === 4
  )
  await host.screenshot({ path: 'test-results/preview-original.png' })
  for (const name of ['光年之外', '告白气球', '江南', '遇见']) {
    await host.getByRole('button', { name: '预览 ' + name }).click()
    await host.waitForFunction(
      () =>
        !document.querySelector('#demoMV').hidden &&
        document.querySelector('#demoMV').naturalWidth >= 400
    )
    assert.equal(await host.textContent('#demoTitle'), name)
    assert.ok(
      await host.evaluate(
        () =>
          document.querySelector('#demoMV').src.split('/')[4] ===
          document.querySelector('[aria-pressed=true] img').src.split('/')[4]
      )
    )
  }
  await host.screenshot({ path: 'test-results/preview-mv.png' })
  await host.click('#createRoom')
  await host.waitForSelector('#pinCode:visible')
  const qr = await host.locator('#pinCode').evaluate((c) => c.toDataURL().split(',')[1])
  const png = PNG.sync.read(Buffer.from(qr, 'base64'))
  const code = jsQR(png.data, png.width, png.height).data
  assert.ok(code.startsWith(site + 'remote#r='))
  await phone.goto(code)
  await identify(phone, '封面验证')
  assert.equal(await host.locator('#try').count(), 0)
  await phone.waitForSelector('#songs .row')
  assert.equal(await phone.isVisible('[data-mode=lyrics]'), false)
  assert.equal(await host.textContent('#line'), '等待点歌')
  for (const q of ['彩虹 伴奏', '泡沫', 'Yesterday']) {
    await phone.fill('#search', q)
    await phone.press('#search', 'Enter')
    await phone.waitForFunction(
      () => !document.querySelector('#searchStatus').textContent.startsWith('正在搜索')
    )
    const art = await phone.locator('#songs .row').evaluateAll(async (rows) =>
      Promise.all(
        rows.slice(0, 8).map(async (row) => {
          const img = row.querySelector('img')
          if (!img) return null
          img.loading = 'eager'
          try {
            await img.decode()
          } catch {
            return null
          }
          const r = img.getBoundingClientRect(),
            box = row.getBoundingClientRect()
          return {
            src: img.src,
            label: row.querySelector('small').textContent,
            visible:
              r.width > 0 &&
              r.height > 0 &&
              r.left >= box.left &&
              r.right <= box.right &&
              r.top >= box.top &&
              r.bottom <= box.bottom,
            width: img.naturalWidth,
            height: img.naturalHeight,
          }
        })
      )
    )
    console.log(
      q,
      await phone.textContent('#searchStatus'),
      art.filter(Boolean).map((x) => [new URL(x.src).hostname, x.width, x.height, x.visible])
    )
    await phone.screenshot({ path: 'test-results/cover-' + q + '.png' })
    for (const a of art.filter(Boolean)) {
      assert.ok(a.visible && hits.includes(a.src))
      assert.ok(a.label.includes(a.src.includes('qpic.cn') ? 'QQ 音乐' : 'YouTube'))
    }
    if (q === '彩虹 伴奏') {
      assert.match(await phone.locator('#songs .row').first().textContent(), /彩虹（卡拉 OK）伴奏/)
      assert.ok(art[0]?.src.includes('ytimg.com') && art[0].width >= 200)
      await phone.click('[data-mode=karaoke]')
      await phone.getByText('彩虹（卡拉 OK）', { exact: true }).waitFor()
      assert.equal(await phone.getByText('彩虹', { exact: true }).count(), 0)
      await phone.click('[data-mode=original]')
      assert.equal(await phone.getByText('彩虹（卡拉 OK）', { exact: true }).count(), 0)
      assert.ok((await phone.getByText('彩虹', { exact: true }).count()) >= 1)
      await phone.click('[data-mode=all]')
    }
    if (q === 'Yesterday')
      assert.ok(
        art.some((a) => a?.src.includes('ytimg.com') && a.width >= 200),
        'YouTube cover'
      )
    else
      assert.ok(
        art.some((a) => a?.src.includes('qpic.cn') && a.width >= 280),
        'QQ cover'
      )
  }
  await phone.click('#recommend')
  for (const [type, count] of [
    ['歌曲', 12],
    ['歌手', 12],
  ]) {
    await phone.locator('.pickTabs').getByText(type, { exact: true }).click()
    await phone.waitForFunction(
      (n) =>
        [...document.querySelectorAll('.pickArt img')].filter((i) => i.naturalWidth === 150)
          .length === n,
      count
    )
    await phone.screenshot({
      path: 'test-results/real-picks-' + type + '.png',
      mask: [phone.locator('#phoneRoom')],
      animations: 'disabled',
    })
  }
  assert.deepEqual(failures, [])
} finally {
  try {
    await host.click('#settings', { timeout: 2000 })
    await host.click('#end')
    await host.click('#returnHome')
    await host.waitForSelector('#createRoom')
  } finally {
    await browser.close()
  }
}
