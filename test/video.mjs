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
const browsers = []
const pages = []
async function page(phone = false) {
  const browser = await chromium.launch()
  browsers.push(browser)
  const context = await browser.newContext({
    ignoreHTTPSErrors: new URL(url).hostname === '127.0.0.1',
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  })
  const p = await context.newPage()
  pages.push(p)
  await observe(p)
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
async function decode(p, selector = '#code') {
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
await mkdir('test-results', { recursive: true })
try {
  const host = await page()
  const phone = await page(true)
  const origin = new URL(url).origin
  const fake = `<!doctype html><meta charset="utf-8"><body style="background:#101020;color:white;display:grid;min-height:90vh;place-items:center">MV · 测试播放器
  <script>
    function emit(event,info){parent.postMessage(JSON.stringify({event,info}),new URL(location.href).searchParams.get('origin'))}
    onmessage=message=>{
      const {event,func}=JSON.parse(message.data)
      if(event==='listening')emit('initialDelivery',{playerState:1,currentTime:18})
      if(func==='pauseVideo')emit('onStateChange',2)
      if(func==='playVideo')emit('onStateChange',1)
    }
  </script>`
  for (const p of pages)
    await p.route('**/*', (route) => {
      const request = route.request(),
        target = new URL(request.url())
      if (target.origin === origin) {
        if (target.pathname === '/api/title') return route.fulfill({ json: { title: '测试 MV' } })
        if (target.pathname === '/api/b23')
          return route.fulfill({ json: { id: 'bv:BV1test00001:2' } })
        if (target.pathname === '/api/sources') return route.fulfill({ json: { jamendo: true } })
        if (target.pathname === '/api/jamendo') {
          const track = { id: 'jm:123', title: '示例曲目 · 测试歌手' }
          if (target.searchParams.has('id')) {
            if (p !== host) errors.push('only host should request playback')
            track.stream = 'https://test.jamendo.com/sample.mp3'
          }
          return route.fulfill({ json: { tracks: [track] } })
        }
        return route.continue()
      }
      if (['www.youtube-nocookie.com', 'player.bilibili.com'].includes(target.hostname)) {
        if (p !== host || request.headers().referer !== origin + '/')
          errors.push('unexpected referrer or client')
        return route.fulfill({ contentType: 'text/html', body: fake })
      }
      if (target.href === 'https://test.jamendo.com/sample.mp3')
        return route.fulfill({ path: 'dist/music/dawn.mp3', contentType: 'audio/mpeg' })
      return route.abort()
    })
  await host.goto(url)
  await host.click('#createRoom')
  await host.waitForSelector('#roomNumber:visible')
  if (process.env.TEST_SITE) await phone.goto(await decode(host, '#pinCode'))
  else {
    await host.click('#invite')
    const offer = await decode(host)
    await phone.goto(offer.startsWith('http') ? offer : url + '#join=' + offer)
    const answer = await decode(phone)
    await host.locator('#manual').evaluate((el) => (el.open = true))
    await host.fill('#input', answer)
    await host.click('#accept')
  }
  await phone.getByText('已直连', { exact: true }).waitFor({ timeout: 22000 })
  await phone.waitForSelector('#songs .row')
  await phone.click('#nickname')
  await phone.fill('#name', '合唱测试')
  await phone.click('#save')
  await phone.getByText('合唱测试', { exact: true }).waitFor()
  await phone.click('#pending')
  await phone.getByRole('button', { name: '去点歌' }).click()
  await phone.click('[data-mode=mv]')
  await phone.click('#more')
  assert.ok((await phone.locator('#songs .row').count()) > 18)
  await phone.fill('#search', '无匹配曲名1234')
  await phone.getByText(/没找到这首歌/).waitFor()
  await phone.click('[data-mode=singer]')
  await phone.getByRole('button', { name: '周杰伦', exact: true }).click()
  assert.equal(await phone.inputValue('#search'), '周杰伦')
  await phone.fill('#search', 'zjl qt')
  assert.equal(await phone.locator('#songs .row').count(), 2)
  const yt = phone.getByRole('button', { name: /点歌 晴天 .*YouTube/ })
  await yt.click()
  await host.locator('#title').filter({ hasText: '晴天 · 周杰伦' }).waitFor()
  await phone.locator('#songs .add:disabled').first().waitFor()
  assert.equal(await yt.isDisabled(), true)
  await host.getByText('YouTube · MV 播放中').waitFor()
  await phone.locator('[data-cmd=play]').click()
  await phone.getByText('已暂停', { exact: true }).waitFor()
  await phone.locator('[data-cmd=play]').click()
  await phone.getByText('YouTube · MV 播放中').waitFor()
  await phone.fill('#search', '林俊傑 修煉愛情')
  await phone.getByRole('button', { name: /点歌 修炼爱情 .*哔哩哔哩/ }).click()
  await host.locator('#upNext').filter({ hasText: '修炼爱情' }).waitFor()
  await phone.fill('#search', '')
  await phone.click('[data-mode=lyrics]')
  assert.equal(await phone.locator('#songs .row').count(), 3)
  await phone.getByRole('button', { name: '点歌 星光' }).click()
  await phone.getByText('已点 2').waitFor()
  await phone.click('#pending')
  await phone.getByRole('button', { name: '撤回' }).last().click()
  await phone.getByText('已点 1').waitFor()
  await phone.click('#sung')
  await phone.getByText('唱完的歌会出现在这里').waitFor()
  await phone.click('#pick')
  await phone.getByRole('button', { name: '点歌 星光' }).click()
  await phone.getByText('已点 2').waitFor()
  await phone.click('[data-mode=all]')
  await phone.fill('#search', '示例')
  await phone.click('#onlineSearch')
  await phone
    .context()
    .route('https://www.jamendo.com/track/**', (r) => r.fulfill({ body: 'licence' }))
  const [licence] = await Promise.all([phone.waitForEvent('popup'), phone.click('#songs a')])
  assert.equal(new URL(licence.url()).pathname, '/track/123')
  await licence.close()
  await phone.getByRole('button', { name: /点歌 示例曲目/ }).click()
  await phone.getByText('已点 3').waitFor()
  await host.screenshot({ path: 'test-results/video.png' })
  if (process.env.TEST_SITE)
    assert.ok(
      await host.evaluate(
        () =>
          document.querySelector('iframe').getBoundingClientRect().right <
          document.querySelector('#pin').getBoundingClientRect().left
      )
    )
  assert.equal(
    await host.evaluate(() => localStorage.getItem('ktvtower.host.v1').includes('si=private')),
    false
  )
  await host.reload()
  await host.waitForSelector('#hint:visible')
  assert.equal(await host.locator('iframe').count(), 0)
  await host.click('#hint')
  await host.getByText('YouTube · MV 播放中').waitFor()
  const frame = host.frames().find((f) => f.url().startsWith('https://www.youtube-nocookie.com/'))
  assert.equal(new URL(frame.url()).searchParams.get('start'), '18')
  await frame.evaluate(() => emit('onAutoplayBlocked'))
  await host.getByText('请在大屏视频中点击播放').waitFor()
  await frame.evaluate(() => emit('onError', 101))
  await host.getByText(/此视频无法嵌入/).waitFor()
  await frame.evaluate(() => emit('onStateChange', 0))
  await host.getByText(/结束后请手动切歌/).waitFor()
  const bv = new URL(await host.getAttribute('#videoFrame iframe', 'src'))
  assert.equal(bv.hostname, 'player.bilibili.com')
  assert.equal(bv.searchParams.get('p'), '1')
  await host.waitForTimeout(950)
  await host.click('#videoNext')
  await host.locator('#title').filter({ hasText: '星光' }).waitFor()
  assert.equal(await host.locator('iframe').count(), 0)
  await host.waitForSelector('#lyricBox:visible')
  await host.waitForTimeout(950)
  await host.click('#settings')
  await host.click('#localSkip')
  await host.locator('#title').filter({ hasText: '示例曲目' }).waitFor()
  await host.waitForFunction(() => document.querySelector('audio').currentTime > 0)
  assert.equal(
    await host.evaluate(() => localStorage.getItem('ktvtower.host.v1').includes('sample.mp3')),
    false
  )
  assert.deepEqual(errors, [])
  console.log(
    'Passed: mobile MV queue, simulated YouTube controls, room restore, manual Bilibili skip and return to lyrics, optional simulated Jamendo'
  )
} finally {
  for (const b of browsers) await b.close()
  srv.close()
}
