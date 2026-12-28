import { chromium } from 'playwright'
import { server } from '../scripts/serve.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import jsQR from 'jsqr'
const errors = []
const srv = server().listen(0, '127.0.0.1')
await once(srv, 'listening')
const url = process.env.TEST_SITE || 'http://127.0.0.1:' + srv.address().port + '/'
const browsers = []
const pages = []
async function page(phone = false) {
  const browser = await chromium.launch()
  browsers.push(browser)
  const p = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  })
  pages.push(p)
  p.setDefaultTimeout(10000)
  p.on('pageerror', (err) => {
    console.log('JS error', err.message)
    errors.push(err)
  })
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 210))
  })
  return p
}
async function decode(p) {
  await p.waitForSelector('#code:visible')
  const { data, w } = await p
    .locator('#code')
    .evaluate((c) => ({ data: c.toDataURL().split(',')[1], w: c.width }))
  const { PNG } = await import('pngjs')
  const f = PNG.sync.read(Buffer.from(data, 'base64'))
  const qr = jsQR(f.data, w, w)
  assert(qr, 'unreadable QR')
  return qr.data
}
await mkdir('test-results', { recursive: true })
try {
  const host = await page()
  await host.goto(url)
  await host.waitForTimeout(550)
  await host.screenshot({ path: 'test-results/stage.png' })
  await host.click('#library')
  await host.setInputFiles('#files', [
    {
      name: '本地 - 蓝色海面.mp3',
      mimeType: 'audio/mpeg',
      buffer: await readFile('public/night.mp3'),
    },
    {
      name: '本地 - 蓝色海面.lrc',
      mimeType: 'text/plain',
      buffer: Buffer.from('[00:00.00]潮汐\n[00:02.00]浪花'),
    },
  ])
  await host.getByText('蓝色海面', { exact: true }).waitFor()
  await host.click('#close')
  async function pair(admin = false) {
    if (admin) {
      await host.click('#settings')
      await host.click('#admin')
    } else await host.click('#invite')
    const offer = await decode(host)
    console.log('offer QR chars:', offer.length)
    if (!admin) await host.screenshot({ path: 'test-results/invite.png' })
    const phone = await page(true)
    await phone.goto(offer.startsWith('http') ? offer : url + '#join=' + offer)
    const answer = await decode(phone)
    console.log('answer QR chars:', answer.length)
    if (admin) {
      await host.locator('#manual').evaluate((el) => (el.open = true))
      await host.fill('#input', answer)
      await host.click('#accept')
    } else {
      // Pass actual QR pixels to the host's video scanner via a synthetic camera.
      const src = await phone.locator('#code').evaluate((c) => c.toDataURL())
      await host.evaluate(async (data) => {
        const img = new Image()
        img.src = data
        await img.decode()
        navigator.mediaDevices.getUserMedia = async () => {
          const camera = document.createElement('canvas')
          camera.width = 960
          camera.height = 540
          const ctx = camera.getContext('2d')
          ctx.drawImage(img, 260, 50, 440, 440)
          const stream = camera.captureStream(10)
          const id = setInterval(() => {
            if (stream.active) ctx.drawImage(img, 260, 50, 440, 440)
            else clearInterval(id)
          }, 90)
          return stream
        }
      }, src)
      await host.click('#scan')
    }
    await phone.getByText('已直连', { exact: true }).waitFor({ timeout: 16000 })
    return phone
  }
  const phone = await pair()
  const admin = await pair(true)
  await host.getByText('2 人在线').waitFor()
  srv.close()
  for (const p of pages) await p.route('**/*', (r) => r.abort())
  console.log('Stopped HTTP server, blocking new requests')
  await phone.getByRole('button', { name: '点歌 晚风来信' }).click()
  await host.waitForFunction(() => document.querySelector('#audio').currentTime > 0)
  await admin.getByText('晚风来信 · 来自', { exact: false }).waitFor()
  await admin.getByRole('button', { name: '点歌 蓝色海面' }).click()
  await host.waitForFunction(() => document.querySelector('#amount').textContent === '1')
  await phone.waitForTimeout(2800)
  await phone.screenshot({ path: 'test-results/phone.png' })
  await phone.click('#pending')
  assert.equal(await phone.locator('button[title="撤回"]').count(), 0)
  await admin.locator('[data-cmd=next]').click()
  await host.getByText('潮汐', { exact: true }).waitFor()
  await host.getByText('浪花', { exact: true }).first().waitFor()
  await host.waitForFunction(() => document.querySelector('#line').textContent === '浪花')
  await admin.locator('[data-cmd=play]').click()
  await host.waitForFunction(() => document.querySelector('#audio').paused)
  await host.click('#play')
  await host.locator('#audio').evaluate((a) => (a.currentTime = a.duration - 0.2))
  await host.waitForFunction(() => document.querySelector('#next').disabled)
  assert.deepEqual(errors, [])
  console.log(
    'Passed: two guests, QR pairing, offline queue, playback, LRC, remote control and end'
  )
} catch (err) {
  for (const p of pages) console.error((await p.locator('body').innerText()).slice(0, 440))
  throw err
} finally {
  srv.close()
  await Promise.all(browsers.map((b) => b.close()))
}
