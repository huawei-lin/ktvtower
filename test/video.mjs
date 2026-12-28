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
  const queries = []
  let simulateMissing = false
  for (const p of pages)
    await p.route('**/*', (route) => {
      const request = route.request(),
        target = new URL(request.url())
      if (target.origin === origin) {
        if (target.pathname === '/api/search') {
          const { q, enabled } = request.postDataJSON()
          if (
            p !== host ||
            request.method() !== 'POST' ||
            target.search ||
            request.headers().referer
          )
            errors.push('unexpected search client or referrer')
          queries.push(q)
          const tracks =
            q === '示例'
              ? [{ id: 'jm:123', title: '示例曲目 · 测试歌手' }]
              : q === '综合测试' && enabled.includes('qq')
                ? [
                    {
                      id: simulateMissing ? 'qq:TestVideo03' : 'qq:TestVideo01',
                      title: q,
                      artist: '测试歌手',
                    },
                  ]
                : []
          return route.fulfill({ json: { tracks } })
        }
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
      if (['i.ytimg.com', 'puui.qpic.cn'].includes(target.hostname)) {
        if (request.headers().referer) errors.push('unexpected cover referrer')
        if (simulateMissing && target.hostname === 'puui.qpic.cn') {
          if (target.pathname.includes('vpic_cover')) return route.fulfill({ status: 404 })
          return route.fulfill({
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="213" height="120"></svg>',
          })
        }
        return route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"></svg>',
        })
      }
      if (
        ['vocadb.net', 'zh.wikipedia.org', 'en.wikipedia.org', 'www.youtube.com'].includes(
          target.hostname
        )
      ) {
        if (p !== host) errors.push('phone searched')
        const reply = (json) =>
          route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': '*' } })
        if (target.hostname === 'vocadb.net')
          return reply({
            items:
              target.searchParams.get('query') === '综合测试'
                ? [
                    {
                      name: '综合测试',
                      artistString: '原创',
                      pvs: [{ service: 'Bilibili', pvId: 'BV1test00001' }],
                    },
                  ]
                : [],
          })
        if (target.hostname === 'www.youtube.com') return reply({ title: '综合测试 MV' })
        return reply({
          query: {
            pages: [
              {
                title: '综合测试',
                extlinks: [{ url: 'https://www.youtube.com/watch?v=TestVideo02' }],
              },
            ],
          },
        })
      }
      if (
        ['www.youtube-nocookie.com', 'player.bilibili.com', 'v.qq.com'].includes(target.hostname)
      ) {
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
  await phone.waitForSelector('#name')
  assert.equal(await phone.inputValue('#name'), '')
  await phone.fill('#name', '  ')
  await phone.click('#save')
  await phone.getByText('请填写昵称').waitFor()
  await phone.click('#close')
  await phone.getByRole('button', { name: '点歌 星光' }).click()
  await phone.getByText('确认并点歌').waitFor()
  assert.equal(await host.locator('iframe').count(), 0)
  await phone.fill('#name', '测试')
  await phone.press('#name', 'Enter')
  await host.locator('#artist').filter({ hasText: '来自 测试' }).waitFor()
  await phone.click('#lyricsTab')
  await phone.waitForFunction(
    () =>
      document.querySelector('#phoneLyrics strong').textContent ===
      document.querySelector('#mobileLine').textContent
  )
  await phone.click('#recommend')
  await phone.getByText('精选 MV').waitFor()
  await phone.click('#nickname')
  await phone.fill('#name', '合唱测试')
  await phone.click('#save')
  await phone.getByText('合唱测试', { exact: true }).waitFor()
  await phone.click('[data-cmd=next]')
  await host.locator('#first:visible').waitFor()
  assert.deepEqual(queries, [])
  await host.click('#settings')
  await host.click('#platforms summary')
  await host.context().route('https://lxmusic.toside.cn/**', (r) => r.fulfill({ body: 'LX Music' }))
  const [lx] = await Promise.all([host.waitForEvent('popup'), host.click('#lxSite')])
  assert.equal(lx.url(), 'https://lxmusic.toside.cn/')
  await lx.close()
  for (const selector of ['#sourceJM', '#sourceYT', '#sourceBV', '#sourceQQ']) {
    await host.uncheck(selector)
    await host.check(selector)
  }
  await host.uncheck('#sourceYT')
  await phone.waitForFunction(
    () => !document.querySelector('#songs').textContent.includes('YouTube')
  )
  await host.check('#sourceYT')
  await phone.waitForFunction(() =>
    document.querySelector('#songs').textContent.includes('YouTube')
  )
  await host.click('#close')
  await phone.click('#pending')
  await phone.getByRole('button', { name: '去点歌' }).click()
  await phone.click('[data-mode=mv]')
  await phone.click('#more')
  assert.ok((await phone.locator('#songs .row').count()) > 18)
  await phone.fill('#search', '无匹配曲名1234')
  await phone.getByText(/未找到匹配歌曲/).waitFor()
  assert.deepEqual(queries, ['无匹配曲名1234'])
  await phone.fill('#search', 'https://example.org')
  await phone.press('#search', 'Enter')
  await phone.getByText(/请勿输入链接/).waitFor()
  await phone.fill('#search', '综合测试')
  await phone.press('#search', 'Enter')
  await phone.waitForFunction(() => document.querySelectorAll('#songs .row').length === 3)
  for (const label of ['QQ 音乐', 'YouTube', 'VocaDB'])
    assert.ok((await phone.textContent('#songs')).includes(label))
  await phone.waitForFunction(
    () => document.querySelector('#songs img[src*="qpic.cn"]')?.naturalWidth > 0
  )
  assert.equal(
    await host.evaluate(() => localStorage.getItem('ktvtower.host.v1').includes('综合测试')),
    false
  )
  assert.equal(queries.length, 2)
  simulateMissing = true
  await phone.click('#onlineSearch')
  await phone.waitForFunction(
    () =>
      document.querySelectorAll('#songs .row').length === 3 &&
      !document.querySelector('#songs img[src*="qpic.cn"]')
  )
  await phone.locator('#songs .row').filter({ hasText: 'QQ 音乐' }).locator('canvas').waitFor()
  simulateMissing = false
  await phone.click('[data-mode=singer]')
  await phone.getByRole('button', { name: '周杰伦', exact: true }).click()
  assert.equal(await phone.inputValue('#search'), '周杰伦')
  await phone.fill('#search', 'zjl qt')
  assert.equal(await phone.locator('#songs .row').count(), 2)
  const yt = phone.getByRole('button', { name: /点歌 晴天 .*YouTube/ })
  await yt.click()
  await host.locator('#title').filter({ hasText: '晴天 · 周杰伦' }).waitFor({ state: 'attached' })
  await phone.locator('#songs .add:disabled').first().waitFor()
  assert.equal(await yt.isDisabled(), true)
  await host.waitForSelector('#videoFrame iframe')
  await host.waitForTimeout(450)
  assert.equal(await host.isVisible('#videoNote'), false)
  assert.equal(await host.locator('#videoNext').count(), 0)
  assert.equal(await host.isVisible('#invite'), false)
  await phone.locator('[data-cmd=play]').click()
  await phone.getByText('已暂停', { exact: true }).waitFor()
  await phone.locator('[data-cmd=play]').click()
  await phone.getByText('MV 歌词请查看大屏').waitFor()
  await phone.fill('#search', '林俊傑 修煉愛情')
  await phone.getByRole('button', { name: /点歌 修炼爱情 .*哔哩哔哩/ }).click()
  await host.locator('#upNext').filter({ hasText: '修炼爱情' }).waitFor({ state: 'attached' })
  await phone.fill('#search', '')
  await phone.click('[data-mode=lyrics]')
  assert.equal(await phone.locator('#songs .row').count(), 3)
  await phone.getByRole('button', { name: '点歌 星光' }).click()
  await phone.getByText('已点 2').waitFor()
  await phone.click('#pending')
  await phone.getByRole('button', { name: '撤回' }).last().click()
  await phone.getByText('已点 1').waitFor()
  await phone.click('#sung')
  await phone.locator('#songs strong').filter({ hasText: '星光' }).waitFor()
  await phone.click('#waiting')
  await phone.getByRole('button', { name: '撤回' }).waitFor()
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
  await phone.fill('#search', '综合测试')
  await phone.getByRole('button', { name: /点歌 综合测试 .*QQ 音乐/ }).click()
  await phone.getByText('已点 4').waitFor()
  await host.click('#settings')
  await host.click('#platforms summary')
  await host.uncheck('#sourceQQ')
  await host.click('#close')
  await phone.waitForFunction(
    () => !document.querySelector('#songs').textContent.includes('QQ 音乐')
  )
  await phone.getByText('已点 4').waitFor()
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [667, 375],
    [1280, 720],
    [1920, 1080],
    [1440, 900],
  ]) {
    await host.setViewportSize({ width, height })
    assert.ok(
      await host.evaluate(() => {
        const frame = document.querySelector('iframe').getBoundingClientRect()
        const rects = [
          ...document.querySelectorAll('#pin,#videoNext,#settings,#fullscreen,#videoNote,#invite'),
        ]
          .filter((el) => el.offsetWidth)
          .map((el) => el.getBoundingClientRect())
        return (
          (innerWidth > innerHeight
            ? frame.height === innerHeight &&
              frame.width >= innerWidth * (innerWidth < 800 ? 0.8 : 0.9)
            : frame.width === innerWidth) &&
          rects.every(
            (r, i) =>
              r.left >= 0 &&
              r.top >= 0 &&
              r.bottom <= innerHeight &&
              r.right <= innerWidth &&
              [frame, ...rects.slice(0, i)].every(
                (f) =>
                  r.right <= f.left || r.left >= f.right || r.bottom <= f.top || r.top >= f.bottom
              )
          )
        )
      }),
      'MV layout ' + width
    )
  }
  await host.screenshot({ path: 'test-results/video.png', mask: [host.locator('#pinCode')] })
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
  await host.waitForSelector('#videoFrame iframe')
  await host.waitForTimeout(450)
  assert.equal(await host.isVisible('#videoNote'), false)
  assert.equal(await host.locator('#videoNext').count(), 0)
  assert.equal(await host.isVisible('#invite'), false)
  const frame = host.frames().find((f) => f.url().startsWith('https://www.youtube-nocookie.com/'))
  assert.equal(new URL(frame.url()).searchParams.get('start'), '18')
  await frame.evaluate(() => emit('onAutoplayBlocked'))
  await host.getByText('请在大屏视频中点击播放').waitFor()
  await frame.evaluate(() => emit('onError', 101))
  await host.getByText(/此视频无法嵌入/).waitFor()
  await frame.evaluate(() => emit('onStateChange', 0))
  await host.waitForSelector('iframe[src*="bilibili.com"]')
  assert.equal(await host.isVisible('#videoNote'), false)
  const bv = new URL(await host.getAttribute('#videoFrame iframe', 'src'))
  assert.equal(bv.hostname, 'player.bilibili.com')
  assert.equal(bv.searchParams.get('p'), '1')
  await host.waitForTimeout(950)
  await host.click('#settings')
  await host.click('#localSkip')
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
  await host.click('#settings')
  await host.click('#platforms summary')
  assert.equal(await host.isChecked('#sourceQQ'), false)
  await host.waitForTimeout(950)
  await host.click('#localSkip')
  await host.waitForSelector('iframe[src*="v.qq.com"]')
  assert.equal(
    new URL(await host.getAttribute('iframe', 'src')).searchParams.get('vid'),
    'TestVideo01'
  )
  await host.waitForTimeout(950)
  await host.click('#settings')
  await host.click('#localSkip')
  await host.waitForSelector('#first:visible')
  assert.deepEqual(errors, [])
  console.log(
    'Passed: mobile MV queue, simulated YouTube controls, room restore, manual Bilibili skip and return to lyrics, optional simulated Jamendo'
  )
} finally {
  for (const b of browsers) await b.close()
  srv.close()
}
