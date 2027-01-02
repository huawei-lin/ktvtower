import { checkPlaybackLayout, sizes as viewports } from './viewports.mjs'
import { mockMusicKit } from './music-kit.mjs'
import { openPlayer, closePlayer, expandControls } from './phone.mjs'
import { stageRelease, applyRelease } from './release.mjs'
import { mockCatalog } from './silence.mjs'
import { observe } from './controls.mjs'
import collections from '../frontend/room/recommendations.json' with { type: 'json' }
import { chromium } from 'playwright'
import { server } from '../scripts/serve.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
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
async function decode(p, selector = '#roomLink') {
  await p.waitForSelector(selector + ':visible')
  const { data, w } = await p
    .locator(selector)
    .evaluate((c) => ({ data: c.toDataURL().split(',')[1], w: c.width }))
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
    const delayed=location.pathname.endsWith('TestVideo01')
    const short=location.pathname.endsWith('BocMPQv9brE')
    window.commands=[]
    onmessage=message=>{
      const {event,func}=JSON.parse(message.data)
      if(func)commands.push(func)
      if(event==='listening'&&!delayed)emit('initialDelivery',short?{playerState:1,currentTime:0}:{playerState:1,currentTime:18,duration:240})
      if(func==='pauseVideo')emit('onStateChange',2)
      if(func==='playVideo')emit('onStateChange',1)
    }
  </script>`
  const queries = [],
    appleLangs = [],
    lyricQueries = []
  let resumeSearch, holdSearch, appleLyrics
  const recommendations = ['晴天', 'Love Story', '跳楼机', '周杰伦']
  let simulateMissing = false
  let wideCovers = false
  for (const p of pages)
    await p.route('**/*', (route) => {
      const request = route.request(),
        target = new URL(request.url())
      if (target.href === 'https://js-cdn.music.apple.com/musickit/v3/musickit.js') {
        if (p !== host) errors.push('only host should load MusicKit')
        return route.fulfill({ contentType: 'application/javascript', body: mockMusicKit })
      }
      if (target.origin === 'https://lrclib.net') {
        if (
          p !== host ||
          request.headers().referer ||
          request.headers().cookie ||
          target.pathname !== '/api/search'
        )
          errors.push('LRCLIB privacy')
        const params = Object.fromEntries(target.searchParams)
        lyricQueries.push(params)
        const json =
          params.track_name === '晴天'
            ? [
                {
                  trackName: '晴天',
                  artistName: '周杰倫',
                  duration: 240,
                  syncedLyrics:
                    '[00:01.00]测试标记 A\n[00:18.50]测试标记 B\n' +
                    Array.from(
                      { length: 80 },
                      (_, i) =>
                        '[' +
                        String(Math.floor((20 + 2 * i) / 60)).padStart(2, '0') +
                        ':' +
                        String((20 + 2 * i) % 60).padStart(2, '0') +
                        '.00]同步测试 · ' +
                        (i + 1) +
                        (i === 30 ? ' · ' + 'LongUnbrokenMarker'.repeat(3) : '')
                    ).join('\n'),
                },
              ]
            : params.track_name === '苹果测试'
              ? [
                  {
                    trackName: '苹果测试',
                    artistName: '测试歌手',
                    duration: 240,
                    syncedLyrics:
                      appleLyrics ??
                      '[00:01]第一行\n[00:02]第二行\n[00:04]第三行\n[00:06]第四行\n[00:08]第五行\n[00:09]\n' +
                        '[00:12]苹果歌词 A\n[00:18.50]苹果歌词 B\n[00:30]苹果歌词 C\n' +
                        '[00:32]第八行\n[00:34]第九行\n[00:36]第十行\n[00:38]第十一行',
                  },
                ]
              : []
        return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json })
      }
      if (target.port === '23330') errors.push('Unexpected local desktop connection')
      if (target.origin === origin) {
        if (target.pathname === '/api/search') {
          const { q, enabled, lang } = request.postDataJSON()
          if (lang) appleLangs.push(lang)
          if (
            p !== host ||
            request.method() !== 'POST' ||
            target.search ||
            request.headers().referer
          )
            errors.push('unexpected search client or referrer')
          queries.push(q)
          if (recommendations.includes(q)) {
            const tracks = [{ id: 'yt:TestVideo08', title: q + ' 线上版本', artist: '测试歌手' }]
            return holdSearch.then(() => route.fulfill({ json: { tracks } }))
          }
          const tracks =
            q === '苹果测试' && enabled.includes('am')
              ? [
                  {
                    id: 'am:535824738',
                    title: '苹果测试',
                    artist: '测试歌手',
                    duration: 240,
                    artwork:
                      'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/aa/160x160bb.jpg',
                  },
                ]
              : q === '综合测试' && enabled.includes('yt')
                ? [
                    {
                      id: simulateMissing ? 'yt:TestVideo03' : 'yt:TestVideo01',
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
        if (target.pathname === '/api/sources')
          return route.fulfill({ json: { youtube: false, apple: true } })
        if (target.pathname === '/api/apple/token') {
          if (p !== host) errors.push('only host should request apple token')
          return route.fulfill({ json: { token: 'mock-dev-token', expires: Date.now() + 3600000 } })
        }
        return route.continue()
      }
      if (['i.ytimg.com', 'y.gtimg.cn', 'is1-ssl.mzstatic.com'].includes(target.hostname)) {
        if (request.headers().referer) errors.push('unexpected cover referrer')
        if (target.hostname === 'y.gtimg.cn' && simulateMissing)
          return route.fulfill({ status: 404 })
        if (simulateMissing && target.pathname.includes('TestVideo03'))
          return route.fulfill({ status: 404 })
        const [w, h] = wideCovers && target.hostname === 'i.ytimg.com' ? [480, 360] : [120, 80]
        return route.fulfill({
          contentType: 'image/svg+xml',
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"></svg>`,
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
                      pvs: [
                        { service: 'Bilibili', pvId: 'BV1test00001' },
                        { service: 'Youtube', pvId: 'TestVideo04' },
                      ],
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
      if (['v.qq.com', 'c.y.qq.com', 'puui.qpic.cn'].includes(target.hostname))
        errors.push('retired provider request')
      if (target.hostname === 'www.youtube-nocookie.com') {
        if (p !== host || request.headers().referer !== origin + '/')
          errors.push('unexpected referrer or client')
        return route.fulfill({
          contentType: 'text/html',
          body: fake,
        })
      }
      return route.abort()
    })
  await mockCatalog(host)
  await host.goto(url)
  await host.click('#createRoom')
  await host.waitForSelector('#roomNumber:visible')
  await phone.goto(await decode(host, '#pinCode'))
  await phone.getByText('已连接', { exact: true }).waitFor({ timeout: 22000 })
  await phone.waitForSelector('#songs .row')
  await phone.waitForSelector('#name')
  assert.equal(await phone.inputValue('#name'), '')
  await phone.fill('#name', '  ')
  await phone.click('#save')
  await phone.getByText('请填写昵称').waitFor()
  await phone.click('#close')
  const checkPicks = async (count) => {
    const titles = await phone.locator('#songs strong').allTextContents()
    assert.equal(titles.length, count)
    for (const name of ['晴天', '光年之外', '稻香'])
      assert.equal(titles.filter((title) => title === name).length, 1, name)
    assert.equal(new Set(titles).size, count)
  }
  await checkPicks(18)
  await phone.getByRole('button', { name: '点歌 测试乙' }).click()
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
  // Browsing every page can outlast the silent fixture on slower runners.
  // Use the real controls to hold the track until we test skipping it.
  await host.waitForFunction(() => document.querySelector('audio').currentTime > 0)
  await openPlayer(phone)
  await expandControls(phone)
  await phone.click('[data-cmd=play]')
  await host.waitForFunction(() => document.querySelector('audio').paused)
  await phone.locator('#playLabel').filter({ hasText: '继续' }).waitFor()
  await closePlayer(phone)
  await phone.click('#recommend')
  const tabs = phone.locator('.pickTabs button')
  assert.deepEqual(await tabs.allTextContents(), ['歌曲', '歌手'])
  assert.equal(await tabs.first().getAttribute('aria-pressed'), 'true')
  assert.equal(await phone.textContent('.pickGroups [aria-pressed=true]'), 'KTV 必唱')
  assert.equal(await phone.locator('.pickNames button').count(), 12)
  assert.equal(await phone.locator('#songs .row').count(), 0)
  await phone.waitForSelector('#toast', { state: 'hidden' })
  const tab = (name) => phone.locator('.pickTabs').getByText(name, { exact: true })
  const category = (name) => phone.locator('.pickGroups').getByText(name, { exact: true })
  const deferSearch = () => {
    holdSearch = new Promise((resolve) => {
      resumeSearch = resolve
    })
  }
  const finishSearch = async (name) => {
    assert.match(await phone.textContent('#searchStatus'), /正在搜索/)
    resumeSearch()
    await phone.getByText(name + ' 线上版本', { exact: true }).waitFor()
    await phone.waitForSelector('#searchStatus', { state: 'hidden' })
    assert.equal(queries.at(-1), name)
  }
  assert.deepEqual(queries, [])
  deferSearch()
  await phone.locator('.pickNames button').filter({ hasText: '晴天' }).click()
  assert.equal(await phone.inputValue('#search'), '晴天')
  assert.equal(await phone.locator('#songs strong').getByText('晴天', { exact: true }).count(), 1)
  await finishSearch('晴天')
  assert.equal(await phone.locator('button.meta').count(), 0)
  assert.ok(await phone.isHidden('#queueCount'))
  await phone.click('#recommend')
  for (const [type, groups] of Object.entries(collections)) {
    await tab(type).click()
    assert.equal(await phone.isVisible('#songs'), false)
    for (const [label, items] of Object.entries(groups)) {
      await category(label).click()
      assert.equal(await category(label).getAttribute('aria-pressed'), 'true')
      const actual = []
      assert.equal(await phone.isVisible('.pickPager'), items.length > 12)
      assert.ok(await phone.isDisabled('#previousPicks'))
      for (let start = 0; start < items.length; start += 12) {
        if (start) await phone.click('#nextPicks')
        assert.equal(
          await phone
            .locator(
              '.pickArt[aria-hidden=true] img[alt=""][loading=lazy][referrerpolicy=no-referrer]'
            )
            .count(),
          Math.min(12, items.length - start)
        )
        actual.push(...(await phone.locator('.pickNames button').allTextContents()))
      }
      assert.deepEqual(
        actual,
        items.map((item) => (Array.isArray(item) ? item[0] + item[1] : item))
      )
      assert.ok(await phone.isDisabled('#nextPicks'))
      if (items.length > 12) {
        await phone.click('#previousPicks')
        assert.equal(
          await phone.textContent('.pickPager span'),
          Math.ceil(items.length / 12) - 1 + ' / ' + Math.ceil(items.length / 12)
        )
      }
    }
  }
  await tab('歌曲').click()
  await category('KTV 必唱').click()
  await phone.click('#nextPicks')
  const checkDecades = async () => {
    const positions = await phone
      .locator('.songGroups button')
      .evaluateAll((buttons) =>
        buttons
          .filter((b) => b.value.endsWith('年代'))
          .map((b) => [b.value, b.offsetTop, b.scrollWidth <= b.clientWidth + 1])
      )
    assert.deepEqual(
      positions.map(([name]) => name),
      ['80 年代', '90 年代', '00 年代', '10 年代', '20 年代']
    )
    assert.ok(positions.every(([, top, fits]) => top === positions[0][1] && fits))
  }
  const secondPage = await phone.locator('.pickNames button').allTextContents()
  await host.mouse.move(200, 80)
  await host.click('#settings')
  await host.click('#roomEn')
  await phone.locator('.pickGroups [aria-pressed=true]').filter({ hasText: 'Classics' }).waitFor()
  await checkDecades()
  assert.deepEqual(await tabs.allTextContents(), ['Songs', 'Artists'])
  assert.deepEqual(await phone.locator('.pickNames button').allTextContents(), secondPage)
  await phone.click('#previousPicks')
  await phone.click('#nextPicks')
  assert.deepEqual(await phone.locator('.pickNames button').allTextContents(), secondPage)
  await host.click('#roomZh')
  await phone.getByText('已连接', { exact: true }).waitFor()
  await host.click('#close')
  await phone.click('#pending')
  await phone.click('#recommend')
  assert.deepEqual(await phone.locator('.pickNames button').allTextContents(), secondPage)
  assert.deepEqual(queries, ['晴天'])
  for (const [type, label, name] of [
    ['歌曲', '英语', 'Love Story'],
    ['歌曲', '抖音神曲', '跳楼机'],
    ['歌手', '热门歌手', '周杰伦'],
  ]) {
    await tab(type).click()
    await category(label).click()
    deferSearch()
    const choice = phone.locator('.pickNames button').filter({ hasText: name })
    if (name === '跳楼机') await choice.locator('img').click()
    else await choice.press('Enter')
    assert.equal(await phone.inputValue('#search'), name)
    assert.ok(await phone.isVisible('#pick[aria-current=page]'))
    assert.ok(await phone.isVisible('[data-mode=all][aria-pressed=true]'))
    assert.ok(await phone.isVisible('#searchStatus'))
    assert.equal((await phone.locator('#songs .row').count()) > 0, name !== '跳楼机')
    await finishSearch(name)
    assert.ok(await phone.evaluate((q) => !JSON.stringify(sessionStorage).includes(q), name))
    await phone.click('#recommend')
    assert.equal(await category(label).getAttribute('aria-pressed'), 'true')
  }
  await phone.locator('.pickNames button').first().click()
  await phone.getByText('周杰伦 线上版本', { exact: true }).waitFor()
  assert.deepEqual(queries, recommendations)
  queries.length = 0
  await phone.click('#recommend')
  simulateMissing = true
  await category('港台男歌手').click()
  // Use an uncached URL so a decoded image from another category cannot mask the 404.
  await phone
    .locator('.pickArt img')
    .first()
    .evaluate((img) => {
      img.src += '?missing'
    })
  await phone.locator('.pickArt').first().locator('img').waitFor({ state: 'detached' })
  assert.equal(await phone.locator('.pickArt').first().getAttribute('data-initial'), '周')
  simulateMissing = false
  for (const [width, height] of viewports) {
    await phone.setViewportSize({ width, height })
    const [songsTab, artistsTab] = await tabs.evaluateAll((buttons) =>
      buttons.map((b) => b.getBoundingClientRect().toJSON())
    )
    assert.equal(songsTab.top, artistsTab.top)
    assert.ok(Math.abs(songsTab.width - artistsTab.width) < 1)
    const strip = await phone.locator('.pickTabs').boundingBox()
    assert.ok(artistsTab.width > strip.width * 0.45)
    assert.ok(songsTab.height >= 44 && artistsTab.height >= 44)
    assert.ok(
      await phone.locator('#mobile .tabs button').evaluateAll(
        (buttons) =>
          buttons.length === 5 &&
          buttons.every((b) => {
            const r = b.getBoundingClientRect()
            return (
              r.width >= 44 &&
              r.height >= 44 &&
              r.bottom <= innerHeight &&
              b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
            )
          })
      ),
      'bottom navigation ' + width
    )
    for (const [type, label] of [
      ['歌曲', '情歌对唱'],
      ['歌手', '欧美歌手'],
    ]) {
      await phone.evaluate(() => window.scrollTo(0, 0))
      await tab(type).click()
      await category(label).click()
      if (type === '歌曲') await checkDecades()
      assert.ok(
        await phone.evaluate(
          () =>
            document.querySelector('.pickNames button').getBoundingClientRect().bottom <=
            document.querySelector('#mobile .tabs').getBoundingClientRect().top
        ),
        type + ' first result below navigation at ' + width
      )
      if (width === 390 || width === 320) {
        await phone.mouse.move(0, 0)
        await phone.screenshot({
          path: 'test-results/picks-' + type + width + '.png',
          animations: 'disabled',
          mask: [phone.locator('#phoneRoom')],
        })
      }
      assert.ok(
        await phone
          .locator(
            '.pickTabs button, .pickGroups button, .pickPager:not([hidden]) button, .pickNames button'
          )
          .evaluateAll((buttons) =>
            buttons.every((b) => {
              b.scrollIntoView({ block: 'center' })
              const r = b.getBoundingClientRect()
              return (
                r.left >= 0 &&
                r.right <= innerWidth &&
                b.scrollWidth <= b.clientWidth + 1 &&
                b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
              )
            })
          ),
        type + ' ' + width
      )
    }
  }
  await phone.setViewportSize({ width: 390, height: 844 })
  await phone.click('#pick')
  await phone.click('[data-mode=mv]')
  await checkPicks(18)
  await phone.click('#more')
  await checkPicks(42)
  assert.equal(await phone.locator('#songs button.meta, .pickTabs').count(), 0)
  await phone.locator('#songs strong').first().click()
  assert.equal(await phone.inputValue('#search'), '')
  assert.deepEqual(queries, [])
  await phone.click('#recommend')
  assert.equal(await category('欧美歌手').getAttribute('aria-pressed'), 'true')
  assert.ok(await phone.isHidden('#queueCount'))
  assert.ok((await phone.textContent('#mobileSong')).includes('测试乙'))
  await phone.click('#nickname')
  await phone.fill('#name', '合唱测试')
  await phone.click('#save')
  await phone.getByText('合唱测试', { exact: true }).waitFor()
  const feedback = []
  const responses = [503, 429, 204, 204]
  await phone.route('**/api/feedback', async (route) => {
    const req = route.request()
    assert.equal(req.method(), 'POST')
    assert.equal(req.headers().referer, undefined)
    assert.equal(req.url(), origin + '/api/feedback')
    feedback.push(req.postDataJSON())
    await new Promise((resolve) => setTimeout(resolve, 85))
    await route.fulfill({ status: responses.shift() })
  })
  await phone.click('#feedback')
  await phone.click('#reportBug')
  await phone.fill('#feedbackText', '  ')
  assert.ok(await phone.isDisabled('#sendFeedback'))
  await phone.fill('#feedbackText', '链接 #r=invalid')
  await phone.click('#sendFeedback')
  await phone.getByText('请删除房间邀请链接后再提交。').waitFor()
  assert.equal(feedback.length, 0)
  await phone.fill('#feedbackText', '测试反馈')
  await host.mouse.move(200, 80)
  await host.click('#settings')
  await host.click('#roomEn')
  await phone.getByRole('button', { name: 'Report a bug' }).waitFor()
  assert.equal(await phone.inputValue('#feedbackText'), '测试反馈')
  assert.equal(await phone.getAttribute('#reportBug', 'aria-pressed'), 'true')
  assert.match(await phone.getAttribute('#feedbackText', 'placeholder'), /what went wrong/)
  await host.click('#roomZh')
  await phone.getByText('报告问题').waitFor()
  await host.click('#close')
  await phone.click('#suggestFeature')
  await phone.screenshot({ path: 'test-results/feedback.png' })
  await phone.locator('#sendFeedback').evaluate((b) => {
    b.click()
    b.click()
  })
  await phone.getByText('暂时无法提交，请稍后重试。').waitFor()
  assert.equal(await phone.inputValue('#feedbackText'), '测试反馈')
  await phone.click('#sendFeedback')
  await phone.getByText(/提交过于频繁/).waitFor()
  await phone.click('#sendFeedback')
  await phone.waitForSelector('#panel', { state: 'hidden' })
  await phone.click('#feedback')
  assert.equal(await phone.inputValue('#feedbackText'), '')
  await phone.click('#reportBug')
  await phone.fill('#feedbackText', '测试问题')
  assert.equal(await phone.inputValue('#feedbackName'), '')
  assert.equal(await phone.inputValue('#feedbackEmail'), '')
  await phone.fill('#feedbackName', '  测试员  ')
  await phone.fill('#feedbackEmail', 'test@@example.org')
  await phone.click('#sendFeedback')
  await phone.getByText(/请输入有效的邮箱地址/).waitFor()
  assert.equal(feedback.length, 3)
  await phone.fill('#feedbackEmail', 'test+feedback@example.org')
  await phone.click('#sendFeedback')
  await phone.waitForSelector('#panel', { state: 'hidden' })
  assert.deepEqual(feedback, [
    ...Array(3).fill({ type: 'feature', message: '测试反馈' }),
    { type: 'bug', message: '测试问题', name: '测试员', email: 'test+feedback@example.org' },
  ])
  assert.ok(await phone.isVisible('#recommend[aria-current=page]'))
  await openPlayer(phone)
  await expandControls(phone)
  assert.equal(await phone.textContent('#playLabel'), '继续')
  await phone.click('[data-cmd=play]')
  await host.waitForFunction(() => !document.querySelector('audio').paused)
  await phone.locator('#playLabel').filter({ hasText: '暂停' }).waitFor()
  await phone.click('[data-cmd=next]')
  await host.locator('#first:visible').waitFor()
  await phone.waitForSelector('#phoneTime', { state: 'hidden' })
  await closePlayer(phone)
  assert.deepEqual(queries, [])
  await host.click('#settings')
  assert.equal(await host.locator('#lxPlay,#lxSite').count(), 0)
  assert.equal(await host.textContent('#line'), '等待点歌')
  assert.equal(await host.locator('#sourceQQ,#sourceJM,#sourceSP').count(), 0)
  await host.uncheck('#sourceYT')
  await host.check('#sourceYT')
  await phone.click('#pick')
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
  await phone.getByRole('button', { name: '搜索歌曲', exact: true }).click()
  await phone.click('[data-mode=mv]')
  await phone.click('#more')
  assert.ok((await phone.locator('#songs .row').count()) > 18)
  await phone.click('[data-mode=all]')
  await phone.fill('#search', '无匹配曲名1234')
  await phone.waitForTimeout(550)
  assert.deepEqual(queries, [])
  await phone.getByText(/按回车或点「搜索」/).waitFor()
  await phone.press('#search', 'Enter')
  await phone.getByText(/未找到匹配歌曲/).waitFor()
  assert.deepEqual(queries, ['无匹配曲名1234'])
  await phone.fill('#search', 'https://example.org')
  await phone.press('#search', 'Enter')
  await phone.getByText(/请勿输入链接/).waitFor()
  await phone.fill('#search', '综合测试')
  await phone.press('#search', 'Enter')
  await phone.waitForFunction(() => document.querySelectorAll('#songs .row').length === 3)
  for (const label of ['测试歌手', 'YouTube', 'VocaDB'])
    assert.ok((await phone.textContent('#songs')).includes(label))
  await phone.waitForFunction(
    () => document.querySelector('#songs img[src*="TestVideo01"]')?.naturalWidth > 0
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
      !document.querySelector('#songs img[src*="TestVideo03"]')
  )
  const missing = phone.locator('#songs .row').filter({ hasText: '测试歌手' })
  await missing.locator('canvas').waitFor()
  await missing.locator('img').waitFor({ state: 'detached' })
  assert.equal(
    await phone.evaluate(() => {
      const land = document.querySelector('#land')
      const photoCanvases = document.querySelectorAll('#songs .songArt.photo canvas').length
      return land.width <= 480 && photoCanvases === 0
    }),
    true
  )
  simulateMissing = false
  assert.equal(await phone.locator('[data-mode=singer],#singers').count(), 0)
  await phone.fill('#search', '周杰伦')
  assert.ok((await phone.locator('#songs .row').count()) > 1)
  await phone.fill('#search', 'zjl qt')
  await phone.waitForTimeout(450)
  assert.equal(queries.length, 3)
  assert.equal(await phone.locator('#songs .row').count(), 1)
  assert.equal(await phone.locator('#songs .row').filter({ hasText: '哔哩哔哩' }).count(), 0)
  await phone.fill('#search', '彩虹 伴奏')
  await phone.click('#onlineSearch')
  await phone.waitForSelector('#searchStatus', { state: 'hidden' })
  assert.equal(queries.at(-1), '彩虹 伴奏')
  const versions = phone.locator('#songs .row')
  assert.match(await versions.first().textContent(), /彩虹（卡拉 OK）伴奏/)
  assert.equal(await versions.first().locator('.edTag.karaoke').textContent(), '伴奏')
  assert.equal(await versions.first().locator('.edTag.mv').count(), 0)
  assert.equal(
    await versions
      .first()
      .locator('small')
      .textContent()
      .then((s) => s.includes('高清') || s.includes('YouTube MV')),
    false
  )
  assert.deepEqual(
    await versions
      .first()
      .locator('.edTag.karaoke')
      .evaluate((el) => {
        const s = getComputedStyle(el)
        return [s.borderTopWidth, s.paddingTop, s.fontWeight]
      }),
    ['0px', '0px', '700']
  )
  assert.match(await versions.last().textContent(), /其他版本/)
  const queriesBeforeToggle = queries.length
  await phone.click('[data-mode=original]')
  assert.equal(await versions.count(), 1)
  assert.equal(await versions.first().locator('strong').textContent(), '彩虹')
  assert.equal(await versions.first().locator('.edTag.original').textContent(), '原唱')
  assert.equal(await versions.first().locator('.edTag.mv').textContent(), 'MV')
  await phone.click('[data-mode=mv]')
  assert.equal(await versions.count(), 1)
  assert.equal(await versions.first().locator('strong').textContent(), '彩虹')
  await phone.click('[data-mode=karaoke]')
  assert.equal(await versions.count(), 1)
  assert.equal(await versions.first().locator('strong').textContent(), '彩虹（卡拉 OK）')
  assert.equal(queries.length, queriesBeforeToggle)
  await phone.click('[data-mode=all]')
  await phone.fill('#search', '晴天伴奏')
  await phone.getByText('仅找到其他版本').waitFor()
  assert.equal(await phone.locator('#songs .row').filter({ hasText: '其他版本' }).count(), 1)
  await phone.fill('#search', 'zjl qt')
  assert.equal(await host.locator('#sourceBV').count(), 0)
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
  assert.equal(await host.locator('#mvLyrics').count(), 0)
  await phone.click('#lyricsTab')
  await phone.locator('#phoneLyrics strong').filter({ hasText: '测试标记 A' }).waitFor()
  assert.deepEqual(lyricQueries, [{ track_name: '晴天', artist_name: '周杰伦' }])
  assert.ok(
    await host.evaluate(
      () =>
        !JSON.stringify(localStorage).includes('测试标记') &&
        !document.body.textContent.includes('测试标记')
    )
  )
  for (const [width, height] of [
    [320, 568],
    [667, 375],
    [1440, 900],
  ]) {
    await host.setViewportSize({ width, height })
    assert.ok(
      await host.evaluate(() => {
        const frame = document.querySelector('iframe').getBoundingClientRect()
        return (
          frame.height > 200 &&
          frame.width === innerWidth &&
          Math.abs(frame.bottom - innerHeight) < 2
        )
      })
    )
  }
  const playingFrame = host
    .frames()
    .find((f) => f.url().startsWith('https://www.youtube-nocookie.com/'))
  const playerParams = new URL(playingFrame.url()).searchParams
  assert.equal(playerParams.get('controls'), '0')
  assert.equal(playerParams.get('disablekb'), '1')
  assert.equal(playerParams.get('iv_load_policy'), '3')
  assert.ok(await host.isHidden('#timeline'))
  await host.locator('#mvTitle').hover()
  await host.waitForSelector('body.video.quiet')
  const cursor = (selector) => host.locator(selector).evaluate((el) => getComputedStyle(el).cursor)
  assert.equal(await cursor('#mvTitle'), 'none')
  assert.equal(await cursor('#screenMode'), 'none')
  assert.equal(await cursor('#pinCode'), 'none')
  assert.ok(await host.isVisible('#mvTitle'))
  await host.locator('#screenMode').hover()
  assert.equal(await cursor('#screenMode'), 'pointer')
  await host.evaluate(() => document.activeElement.blur())
  assert.ok(await host.evaluate(() => document.activeElement === document.body))
  await host.keyboard.press('Space')
  // The cross-origin fixture records only commands sent by our page.
  const videoRect = await host.locator('#videoFrame iframe').boundingBox()
  const dragY = videoRect.y + videoRect.height - 24
  await host.mouse.move(videoRect.x + 80, dragY)
  await host.mouse.down()
  await host.mouse.move(videoRect.x + videoRect.width - 80, dragY, { steps: 8 })
  await host.mouse.up()
  assert.deepEqual(
    await playingFrame.evaluate(() =>
      window.commands.filter((c) => ['seekTo', 'pauseVideo'].includes(c))
    ),
    []
  )
  assert.ok(
    await playingFrame.evaluate(() => window.commands.includes('unloadModule')),
    'YouTube MV embeds unload CC captions by default'
  )
  const list = phone.locator('#phoneLyrics')
  const live = list.locator('strong')
  await phone.waitForSelector('#phoneLyrics.full')
  assert.equal(await list.locator('[data-line]').count(), 82)
  assert.equal(await list.locator('[data-line]').last().textContent(), '同步测试 · 80')
  const goTo = async (currentTime) =>
    playingFrame.evaluate((t) => window.emit('infoDelivery', { currentTime: t }), currentTime)
  await goTo(40)
  await live.filter({ hasText: '同步测试 · 11' }).waitFor()
  await phone.waitForTimeout(100)
  const top = await list.evaluate((el) => el.scrollTop)
  assert.ok(top > 300)
  await list.evaluate((el) => {
    window.steps = []
    el.addEventListener('scroll', () => window.steps.push(el.scrollTop))
  })
  await goTo(42)
  await live.filter({ hasText: '同步测试 · 12' }).waitFor()
  await phone.waitForTimeout(600)
  const end = await list.evaluate((el) => el.scrollTop)
  const steps = await phone.evaluate(() => window.steps)
  assert.ok(steps.filter((y) => y > top && y < end).length >= 3)
  assert.ok(steps.every((y, i) => i === 0 || y >= steps[i - 1]))
  assert.ok(
    await list.evaluate((el) => {
      const row = el.querySelector('[aria-current]')
      return Math.abs(row.offsetTop + (row.offsetHeight - el.clientHeight) / 2 - el.scrollTop) < 2
    })
  )

  const centered = () =>
    phone.waitForFunction(() => {
      const box = document.querySelector('#phoneLyrics')
      const a = box.getBoundingClientRect(),
        b = box.querySelector('[aria-current]').getBoundingClientRect()
      return Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 3
    })
  await centered()
  await phone.screenshot({ path: 'test-results/phone-lyrics.png' })
  await list.hover()
  await phone.mouse.wheel(0, 230)
  await phone.waitForTimeout(250)
  const align = phone.getByRole('button', { name: '将歌词校准到这句' })
  await align.waitFor()
  await phone.waitForFunction(() => {
    const el = document.querySelector('#phoneLyrics'),
      row = el.querySelector('[data-target]')
    return (
      row && Math.abs(row.offsetTop + (row.offsetHeight - el.clientHeight) / 2 - el.scrollTop) < 1
    )
  })
  const manual = await list.evaluate((el) => el.scrollTop)
  await goTo(44)
  await live.filter({ hasText: '同步测试 · 13' }).waitFor()
  await phone.waitForTimeout(780)
  assert.equal(await list.evaluate((el) => el.scrollTop), manual)
  await centered()
  assert.ok(await align.isHidden())
  assert.equal(await phone.textContent('#timingHint'), '拖动歌词可校准本曲')
  for (const [width, height] of [
    [320, 568],
    [667, 375],
    [390, 844],
  ]) {
    await phone.setViewportSize({ width, height })
    await centered()
    assert.ok(await list.evaluate((el) => el.scrollLeft === 0 && el.scrollWidth === el.clientWidth))
    await list.hover()
    await phone.mouse.wheel(100, 0)
    await phone.waitForTimeout(120)
    assert.equal(await list.evaluate((el) => el.scrollLeft), 0)
    assert.ok(await align.isHidden())
    assert.ok(
      await phone.evaluate(() => {
        const pane = document.querySelector('#phoneLyrics').getBoundingClientRect()
        return (
          pane.height > 90 &&
          !document.querySelector('.mini').offsetHeight &&
          pane.top >= document.querySelector('header').getBoundingClientRect().bottom &&
          pane.bottom <= document.querySelector('.tabs').getBoundingClientRect().top &&
          document.documentElement.scrollWidth <= innerWidth
        )
      })
    )
  }
  await phone.emulateMedia({ reducedMotion: 'reduce' })
  await goTo(80)
  await live.filter({ hasText: 'LongUnbrokenMarker' }).waitFor()
  await centered()
  const wrapped = list.locator('[aria-current]')
  const heightBefore = await wrapped.evaluate((el) => el.offsetHeight)
  assert.ok(heightBefore > 90)
  assert.ok(await list.evaluate((el) => el.scrollWidth === el.clientWidth))
  await goTo(82)
  await live.filter({ hasText: '同步测试 · 32' }).waitFor()
  assert.equal(
    await list.locator('[data-line="32"]').evaluate((el) => el.offsetHeight),
    heightBefore
  )
  await centered()
  await phone.emulateMedia({ reducedMotion: 'no-preference' })
  await goTo(18)
  await live.filter({ hasText: '测试标记 A' }).waitFor()
  await playingFrame.evaluate(() => window.emit('infoDelivery', { currentTime: 18.6 }))
  await phone.locator('#phoneLyrics strong').filter({ hasText: '测试标记 B' }).waitFor()
  await playingFrame.evaluate(() => window.emit('infoDelivery', { currentTime: 18 }))
  await phone.locator('#phoneLyrics strong').filter({ hasText: '测试标记 A' }).waitFor()
  await host.screenshot({ path: 'test-results/captions.png', mask: [host.locator('#pinCode')] })
  await phone.click('#advanceLine')
  await live.filter({ hasText: '测试标记 B' }).waitFor()
  await phone.click('#delayLine')
  await live.filter({ hasText: '测试标记 A' }).waitFor()
  assert.equal(await phone.locator('#pickLine, #resetLine').count(), 0)
  await openPlayer(phone)
  await expandControls(phone)
  await phone.click('[data-cmd=play]')
  await phone.getByText('已暂停', { exact: true }).waitFor()
  await closePlayer(phone)
  await centered()
  await list.locator('[data-line="1"]').click()
  assert.ok(await align.isHidden())
  assert.equal(await live.textContent(), '测试标记 A')
  async function scrollToLine(index) {
    await list.hover()
    const distance = await list.locator('[data-line="' + index + '"]').evaluate((row) => {
      const box = row.parentElement
      return row.offsetTop + (row.offsetHeight - box.clientHeight) / 2 - box.scrollTop
    })
    await phone.mouse.wheel(0, Math.round(distance) + 8)
    await phone.waitForFunction((index) => {
      const target = document.querySelector('#phoneLyrics [data-target]')
      if (target?.dataset.line !== String(index)) return false
      const row = target.getBoundingClientRect()
      const icon = document.querySelector('#alignLine').getBoundingClientRect()
      return Math.abs(row.y + row.height / 2 - icon.y - icon.height / 2) < 2
    }, index)
  }
  await scrollToLine(1)
  await phone.screenshot({ path: 'test-results/phone-calibration.png' })
  await align.click()
  await live.filter({ hasText: '测试标记 B' }).waitFor()
  await phone.click('#delayLine')
  await live.filter({ hasText: '测试标记 A' }).waitFor()
  await centered()
  await scrollToLine(13)
  const unexpectedDialog = (dialog) => {
    errors.push('Unexpected second calibration confirmation')
    return dialog.dismiss()
  }
  phone.on('dialog', unexpectedDialog)
  await align.click()
  await live.filter({ hasText: '同步测试 · 12' }).waitFor()
  phone.off('dialog', unexpectedDialog)
  assert.equal(await phone.textContent('#phoneElapsed'), '00:18')
  await centered()
  await scrollToLine(81)
  await host.mouse.move(200, 80)
  await host.click('#settings')
  await host.uncheck('#shared')
  await phone.waitForSelector('#timingTools', { state: 'hidden' })
  assert.ok(await align.isHidden())
  await host.check('#shared')
  await host.click('#close')
  await phone.waitForSelector('#timingTools:visible')
  await centered()
  await scrollToLine(0)
  await openPlayer(phone)
  await expandControls(phone)
  await phone.click('[data-cmd=play]')
  await phone.getByText('正在播放', { exact: true }).first().waitFor()
  await closePlayer(phone)
  await host.click('#settings')
  assert.equal(await host.locator('#early,#late,#offset,#ocrToggle').count(), 0)
  await host.uncheck('#lrclib')
  await live.filter({ hasText: '暂无同步歌词' }).waitFor()
  assert.ok(await phone.isHidden('#timingTools'))
  assert.ok(await align.isHidden())
  await host.check('#lrclib')
  await phone.waitForSelector('#phoneLyrics.full')
  assert.equal(lyricQueries.length, 2)
  await host.uncheck('#lrclib')
  await host.click('#close')
  await phone.click('#pick')
  await openPlayer(phone)
  await expandControls(phone)
  await phone.locator('[data-cmd=play]').click()
  await phone.getByText('已暂停', { exact: true }).waitFor()
  await phone.locator('[data-cmd=play]').click()
  await phone.locator('#mobileLine').filter({ hasText: '暂无同步歌词' }).waitFor()
  assert.equal(await phone.locator('#mobileLine.synced').count(), 0)
  await phone.waitForSelector('#phoneProgress:visible')
  assert.equal(await phone.locator('#phoneProgress').evaluate((el) => el.tagName), 'PROGRESS')
  assert.equal(await phone.textContent('#phoneElapsed'), '00:18')
  assert.equal(await phone.textContent('#phoneDuration'), '04:00')
  assert.ok(
    await phone.evaluate(() => document.querySelector('#phoneProgress').position === 18 / 240)
  )
  await closePlayer(phone)
  await phone.fill('#search', '林俊傑 她說')
  await phone.getByRole('button', { name: /点歌 她说 .*YouTube/ }).click()
  await host.locator('#upNext').filter({ hasText: '她说' }).waitFor({ state: 'attached' })
  assert.equal(await host.textContent('#mvTitle'), '晴天')
  assert.equal(await host.textContent('#mvSinger'), '合唱测试')
  assert.equal(await host.textContent('.nowTrack'), '晴天·合唱测试')
  assert.ok(await host.isVisible('#presence'))
  assert.equal(await host.textContent('#presence'), '1 人在线')
  assert.ok(
    await host.evaluate(
      () =>
        parseFloat(getComputedStyle(document.querySelector('#mvSinger')).fontSize) <
        parseFloat(getComputedStyle(document.querySelector('#mvTitle')).fontSize)
    )
  )
  assert.equal(await host.textContent('#mvNext'), '她说')
  await phone.fill('#search', '')
  await phone.click('[data-mode=lyrics]')
  assert.equal(await phone.locator('#songs .row').count(), 3)
  await phone.getByRole('button', { name: '点歌 测试乙' }).click()
  await phone.getByText('已点 2').waitFor()
  await phone.click('#pending')
  await phone.setViewportSize({ width: 320, height: 640 })
  const phoneDocument = await phone.evaluateHandle(() => document)
  await stageRelease(phone, { auto: true })
  const rows = phone.locator('#songs .row')
  assert.deepEqual(
    await rows.evaluateAll((rows) =>
      rows.map((row) => [...row.querySelectorAll('button')].map((b) => b.title))
    ),
    [['删除'], ['置顶', '上移', '删除']]
  )
  assert.ok(
    await phone.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('.queueActions button')].every(
          (b) =>
            b.textContent === '' &&
            b.querySelector('svg') &&
            b.offsetWidth >= 44 &&
            b.offsetHeight >= 44
        )
    )
  )
  await phone.screenshot({ path: 'test-results/queue.png', fullPage: true })
  assert.ok(await phone.evaluate((doc) => document === doc, phoneDocument))
  await phoneDocument.dispose()
  assert.equal(await phone.textContent('#presence'), '已连接')
  await phone.setViewportSize({ width: 390, height: 844 })
  await phone.getByRole('button', { name: '删除' }).last().click()
  await phone.getByText('已点 1').waitFor()
  await phone.click('#sung')
  await phone.locator('#songs strong').filter({ hasText: '测试乙' }).waitFor()
  await phone.click('#waiting')
  await phone.getByRole('button', { name: '删除' }).waitFor()
  await phone.click('#pick')
  await phone.getByRole('button', { name: '点歌 测试乙' }).click()
  await phone.getByText('已点 2').waitFor()
  await phone.click('[data-mode=all]')
  await phone.fill('#search', '综合测试')
  await phone.press('#search', 'Enter')
  await phone.getByRole('button', { name: /点歌 综合测试 · 测试歌手 .*YouTube/ }).click()
  await phone.getByText('已点 3').waitFor()
  // Opening the right-side host drawer during MV playback must keep the MV flush against the drawer
  // (zero double-offset gap) and keep real 480x360 YouTube cover thumbnails bounded inside rows.
  wideCovers = true
  await host.setViewportSize({ width: 1280, height: 720 })
  await host.click('#hostPickToggle')
  await host.waitForSelector('#hostDrawer:visible')
  await host.waitForSelector('#hostDrawerBody .songArt.photo img')
  await host.waitForFunction(() => {
    const img = document.querySelector('#hostDrawerBody .songArt.photo img')
    return img && img.complete && img.naturalWidth >= 480
  })
  assert.ok(
    await host.evaluate(() => {
      const cinema = document.querySelector('#cinema').getBoundingClientRect()
      const frame = document.querySelector('iframe').getBoundingClientRect()
      const drawer = document.querySelector('#hostDrawer').getBoundingClientRect()
      const img = document.querySelector('#hostDrawerBody .songArt.photo img')
      const imgRect = img.getBoundingClientRect()
      const row = img.closest('.row')
      const add = row.querySelector('button.add').getBoundingClientRect()
      return (
        Math.abs(drawer.left - cinema.right) <= 1 &&
        Math.abs(drawer.left - frame.right) <= 1 &&
        imgRect.width <= 72 &&
        imgRect.height <= 52 &&
        add.right <= drawer.right + 1 &&
        add.left >= imgRect.right
      )
    }),
    'MV stays flush against host drawer and 480x360 photo thumbnails stay bounded'
  )
  wideCovers = false
  await host.click('#hostDrawerClose')
  await host.waitForSelector('#hostDrawer', { state: 'hidden' })
  await host.waitForFunction(
    () => Math.abs(document.querySelector('iframe').getBoundingClientRect().width - innerWidth) <= 1
  )
  await host.click('#settings')
  await host.uncheck('#sourceYT')
  await host.click('#close')
  await phone.waitForFunction(
    () => !document.querySelector('#songs').textContent.includes('YouTube')
  )
  await phone.getByText('已点 3').waitFor()
  const originalFrame = await host.locator('#videoFrame iframe').elementHandle()
  await host.click('#settings')
  await host.click('#roomEn')
  await phone.getByText('Connected', { exact: true }).waitFor()
  assert.equal(await host.getAttribute('#videoInfo', 'aria-label'), 'Playback')
  await openPlayer(phone)
  await phone.locator('#reactionHint').filter({ hasText: 'YouTube player rules' }).waitFor()
  await expandControls(phone)
  await checkPlaybackLayout(phone, 'youtube')
  await closePlayer(phone)
  assert.ok(await host.evaluate((prev) => prev === document.querySelector('iframe'), originalFrame))
  await host.click('#roomZh')
  await host.click('#close')
  await phone.getByText('已连接', { exact: true }).waitFor()
  async function checkYoutube(frame) {
    await phone.locator('#reactionHint').filter({ hasText: 'YouTube' }).waitFor()
    assert.ok(await phone.isVisible('#commentForm'))
    assert.ok(await phone.isDisabled('#commentText'))
    assert.ok(await phone.isDisabled('#sendComment'))
    assert.equal(await phone.locator('#reactions button:visible:disabled').count(), 6)
    await phone.evaluate(() => {
      document.querySelector('#reactions button').click()
      document.querySelector('#commentForm').requestSubmit()
    })
    await frame.evaluate(() => {
      window.clicked = false
      document.addEventListener(
        'click',
        () => {
          window.clicked = true
        },
        { once: true }
      )
    })
    const box = await host.locator('#videoFrame iframe').boundingBox()
    await host.mouse.click(box.x + box.width / 2, box.y + box.height / 3)
    await frame.waitForFunction(() => window.clicked)
    assert.equal(await host.locator('#danmaku,#audience').count(), 0)
  }
  await openPlayer(phone)
  const inviteBefore = await decode(host, '#pinCode')
  const priorSize = host.viewportSize()
  await host.setViewportSize({ width: 1568, height: 759 })
  await host.emulateMedia({ reducedMotion: 'reduce' })
  await checkYoutube(playingFrame)
  await expandControls(phone)
  await checkPlaybackLayout(phone, 'youtube')
  await phone.locator('#panel').screenshot({
    path: 'test-results/youtube-disabled.png',
    mask: [phone.locator('#phoneRoom')],
    maskColor: '#503558',
  })
  await host.emulateMedia({ reducedMotion: 'no-preference' })
  await host.setViewportSize(priorSize)
  await host.click('#screenMode')
  await host.waitForSelector('#screenMode[title="退出全屏"]')
  await checkYoutube(playingFrame)
  await host.click('#screenMode')
  await host.waitForSelector('#screenMode[title="全屏"]')
  await playingFrame.evaluate(() => document.documentElement.requestFullscreen())
  await host.waitForSelector('#videoFrame iframe:fullscreen')
  await checkYoutube(playingFrame)
  await playingFrame.evaluate(() => document.exitFullscreen())
  await closePlayer(phone)
  await stageRelease(host)
  const sizes = [
    [320, 568],
    [390, 844],
    [667, 375],
    [1280, 720],
    [1920, 1080],
    [1440, 900],
  ]
  for (const [width, height] of sizes) {
    await host.setViewportSize({ width, height })
    if (width === 320 || width === 667)
      await host.screenshot({
        path: 'test-results/video-' + width + '.png',
        mask: [host.locator('#pinCode')],
      })
    assert.ok(
      await host.evaluate(() => {
        const frame = document.querySelector('iframe').getBoundingClientRect()
        const brand = document.querySelector('header .brand')
        const label = brand.querySelector('.brandName').getBoundingClientRect()
        const online = document.querySelector('#online').getBoundingClientRect()
        const banner = document.querySelector('#update').getBoundingClientRect()
        const button = document.querySelector('#upgrade').getBoundingClientRect()
        const rects = [
          ...document.querySelectorAll(
            '#pin,header .mark,header .brandName,#settings,#screenMode,#upgrade,#online,#videoInfo div,#invite'
          ),
        ]
          .filter((el) => el.offsetWidth)
          .map((el) => el.getBoundingClientRect())
        return (
          frame.width === innerWidth &&
          frame.height + banner.height >= innerHeight * 0.8 &&
          banner.top === document.querySelector('header').getBoundingClientRect().bottom &&
          banner.height >= 38 &&
          banner.height <= 52 &&
          banner.width === innerWidth &&
          button.top >= banner.top &&
          button.bottom <= banner.bottom &&
          Math.abs(frame.top - banner.bottom) < 0.1 &&
          Math.abs(frame.bottom - innerHeight) < 0.1 &&
          document.querySelector('header .mark').offsetWidth > 0 &&
          brand.scrollWidth <= brand.clientWidth + 1 &&
          parseFloat(getComputedStyle(brand).fontSize) > 0 &&
          online.top >= label.bottom &&
          Math.abs(label.left - online.left) < 1 &&
          brand.querySelector('.mark').offsetHeight > label.height * 1.8 &&
          document.querySelector('header .brand').textContent.trim() === 'KTV Tower' &&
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
  await applyRelease(host)
  for (const [width, height] of sizes) {
    await host.setViewportSize({ width, height })
    assert.ok(
      await host.evaluate(() => {
        const frame = document.querySelector('iframe').getBoundingClientRect()
        return (
          frame.width === innerWidth &&
          frame.height >= innerHeight * 0.8 &&
          frame.top === document.querySelector('header').getBoundingClientRect().bottom &&
          Math.abs(frame.bottom - innerHeight) < 0.1
        )
      }),
      'MV restored ' + width
    )
  }
  assert.ok(await host.evaluate((prev) => prev === document.querySelector('iframe'), originalFrame))
  assert.ok(inviteBefore === (await decode(host, '#pinCode')))
  assert.equal(await phone.textContent('#presence'), '已连接')
  assert.equal(await host.textContent('#mvTitle'), '晴天')
  await host.screenshot({ path: 'test-results/video.png', mask: [host.locator('#pinCode')] })
  if (process.env.TEST_SITE)
    assert.ok(
      await host.evaluate(
        () =>
          document.querySelector('iframe').getBoundingClientRect().top >
          document.querySelector('#pin').getBoundingClientRect().bottom
      )
    )
  assert.equal(
    await host.evaluate(() => localStorage.getItem('ktvtower.host.v1').includes('si=private')),
    false
  )
  await phone.fill('#search', '')
  await phone.getByRole('button', { name: '点歌 测试甲' }).click()
  await phone.getByText('已点 4').waitFor()
  await host.reload()
  await host.waitForSelector('#hint:visible')
  assert.equal(await host.locator('iframe').count(), 0)
  await host.click('#hint')
  await host.waitForSelector('#videoFrame iframe')
  await host.waitForTimeout(450)
  assert.equal(await host.isVisible('#videoNote'), false)
  assert.equal(await host.locator('#videoNext').count(), 0)
  assert.equal(await host.isVisible('#invite'), false)
  assert.equal(lyricQueries.length, 2)
  assert.equal(await host.isVisible('#mvLyrics'), false)
  const frame = host.frames().find((f) => f.url().startsWith('https://www.youtube-nocookie.com/'))
  assert.equal(new URL(frame.url()).searchParams.get('start'), '18')
  await frame.evaluate(() => window.emit('onAutoplayBlocked'))
  await host.getByText('请在大屏视频中点击播放').waitFor()
  await frame.evaluate(() => window.emit('onError', 101))
  await host.getByText(/此视频无法嵌入/).waitFor()
  await frame.evaluate(() => window.emit('onStateChange', 0))
  await host.waitForTimeout(200)
  assert.equal(await host.textContent('#mvTitle'), '晴天')
  await frame.evaluate(() => {
    window.emit('onStateChange', 1)
    window.emit('onStateChange', 0)
  })
  await host.waitForSelector('iframe[src*="BocMPQv9brE"]')
  assert.equal(await host.isVisible('#videoNote'), false)
  assert.equal(await host.textContent('#mvTitle'), '她说')
  const nextVideo = await host
    .locator('iframe')
    .elementHandle()
    .then((el) => el.contentFrame())
  await nextVideo.waitForFunction(() => window.commands?.includes('playVideo'))
  await nextVideo.evaluate(() => window.emit('onAutoplayBlocked'))
  await host.locator('#videoNote').filter({ hasText: '请在大屏视频中点击播放' }).waitFor()
  await nextVideo.evaluate(() => {
    window.emit('onStateChange', 1)
    window.emit('infoDelivery', { currentTime: 7 })
  })
  await openPlayer(phone)
  await expandControls(phone)
  await phone.locator('#phoneElapsed').filter({ hasText: '00:07' }).waitFor()
  assert.equal(await phone.isVisible('#phoneProgress'), false)
  await checkYoutube(nextVideo)
  await nextVideo.evaluate(() => {
    window.emit('infoDelivery', { duration: 180 })
    window.emit('infoDelivery', { currentTime: 12 })
  })
  await phone.locator('#phoneDuration').filter({ hasText: '03:00' }).waitFor()
  // Duration and timeupdate arrive in distinct postMessages and relay frames.
  await phone.locator('#phoneElapsed').filter({ hasText: '00:12' }).waitFor()
  assert.equal(await phone.textContent('#phoneElapsed'), '00:12')
  await phone.click('[data-cmd=play]')
  await phone.locator('#playLabel').filter({ hasText: '继续' }).waitFor()
  await nextVideo.evaluate(() => window.emit('onStateChange', 2))
  await host.click('#settings')
  assert.equal(await host.textContent('#localPlay'), '继续')
  await host.click('#close')
  assert.equal(await phone.textContent('#phoneElapsed'), '00:12')
  await phone.click('[data-cmd=play]')
  await phone.locator('#playLabel').filter({ hasText: '暂停' }).waitFor()
  await closePlayer(phone)
  assert.deepEqual(
    await nextVideo.evaluate(() =>
      window.commands.filter((x) => ['pauseVideo', 'playVideo'].includes(x))
    ),
    ['playVideo', 'pauseVideo', 'playVideo']
  )
  await nextVideo.evaluate(() => window.emit('onStateChange', 0))
  await host.locator('#title').filter({ hasText: '测试乙' }).waitFor()
  assert.equal(await host.locator('iframe').count(), 0)
  await host.waitForSelector('#lyricBox:visible')
  await host.click('#settings')
  assert.equal(await host.isChecked('#sourceYT'), false)
  assert.ok(await host.isHidden('#allowInteractions'))
  await openPlayer(phone)
  await phone.locator('#mobileSong').filter({ hasText: '测试乙' }).waitFor()
  assert.ok(await phone.isHidden('#interactions'))
  await closePlayer(phone)
  await host.waitForTimeout(950)
  await host.click('#localSkip')
  await host.waitForSelector('iframe[src*="TestVideo01"]')
  const delayed = await host
    .locator('iframe')
    .elementHandle()
    .then((el) => el.contentFrame())
  await delayed.waitForFunction(() => typeof window.emit === 'function')
  await host.click('#settings')
  await host.click('#localPlay')
  await host.click('#close')
  await delayed.evaluate(() => {
    window.emit('onReady')
    window.emit('onReady')
  })
  await delayed.waitForFunction(() => window.commands.includes('pauseVideo'))
  assert.deepEqual(
    await delayed.evaluate(() =>
      window.commands.filter((c) => c === 'pauseVideo' || c === 'playVideo')
    ),
    ['pauseVideo']
  )
  await delayed.evaluate(() => {
    window.emit('onStateChange', 0)
    window.emit('onStateChange', 1)
    window.emit('AD_END')
  })
  await host.evaluate(() =>
    window.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({ event: 'onStateChange', info: 0 }),
        source: window,
        origin: 'https://www.youtube-nocookie.com',
      })
    )
  )
  await host.waitForTimeout(600)
  assert.equal(await host.textContent('#mvTitle'), '综合测试')
  await delayed.evaluate(() => {
    window.emit('onError', 101)
    window.emit('onStateChange', 0)
  })
  await host.waitForSelector('#videoNote:visible')
  await host.waitForTimeout(600)
  assert.equal(await host.textContent('#mvTitle'), '综合测试')
  await delayed.evaluate(() => {
    window.emit('onStateChange', 1)
    window.emit('onStateChange', 0)
    window.emit('onStateChange', 0)
  })
  await host.locator('#title').filter({ hasText: '测试甲' }).waitFor()
  await host.waitForTimeout(950)
  await host.click('#settings')
  await host.click('#localSkip')
  await host.waitForSelector('#first:visible')
  // Exercise Apple Music host authentication, subscription gate, playback, synced lyrics and logout.
  await host.click('#settings')
  await host.check('#lrclib')
  await host.waitForSelector('#appleLogin:visible')
  assert.equal(await host.isDisabled('#sourceAM'), true)
  assert.equal(await host.isVisible('#sourceAM'), false)
  assert.equal(await host.isVisible('#appleLangRow'), false)
  await host.evaluate(() => {
    window.__applePreviewOnly = true
  })
  await host.click('#appleLogin')
  await host
    .locator('#appleStatus')
    .filter({ hasText: /需要有效的 Apple Music 订阅/ })
    .waitFor()
  assert.equal(await host.isDisabled('#sourceAM'), true)
  await host.evaluate(() => {
    window.__applePreviewOnly = false
  })
  await host.click('#appleLogin')
  await host
    .locator('#appleStatus')
    .filter({ hasText: /已登录 Apple Music（CN）/ })
    .waitFor()
  assert.equal(
    await host.evaluate(() => window.MusicKit.getInstance().lastReferrerPolicy),
    'strict-origin-when-cross-origin'
  )
  assert.equal(
    await host.evaluate(() => document.querySelector('meta[name="referrer"]')?.content),
    'no-referrer'
  )
  assert.equal(await host.isChecked('#sourceAM'), true)
  assert.equal(await host.isVisible('#sourceAM'), true)
  assert.equal(await host.isVisible('#appleLangRow'), true)
  assert.equal(await host.inputValue('#appleLang'), 'zh-Hans-CN')
  await host.selectOption('#appleLang', 'zh-Hant-TW')
  assert.equal(await host.inputValue('#appleLang'), 'zh-Hant-TW')
  await host.uncheck('#sourceAM')
  await host.check('#sourceAM')
  await host.click('#close')
  await phone.click('#pick')
  await phone.fill('#search', '苹果测试')
  await phone.press('#search', 'Enter')
  await phone.waitForFunction(
    () => document.querySelector('#songs img[src*="mzstatic.com"]')?.naturalWidth > 0
  )
  assert.equal(appleLangs.at(-1), 'zh-Hant-TW')
  await phone.getByRole('button', { name: /点歌 苹果测试 .*Apple Music/ }).click()
  await host.locator('#line').filter({ hasText: '苹果歌词 A' }).waitFor()
  await host.locator('#after').filter({ hasText: '苹果歌词 B' }).waitFor()
  assert.equal(await host.textContent('#mvTitle'), '苹果测试')
  assert.ok(await host.isVisible('#mvSinger'))
  assert.ok(await host.isVisible('#mvNext'))
  assert.ok(await host.isHidden('footer'))
  assert.ok(await host.isHidden('#cinema'))
  assert.equal(await host.locator('#before span').count(), 5)
  assert.equal(await host.textContent('#before span:last-child'), '第五行')
  assert.equal(await host.locator('#after span').count(), 5)
  await host.waitForSelector('#toast', { state: 'hidden' })
  for (const [width, height] of sizes) {
    await host.setViewportSize({ width, height })
    for (const banner of [true, false]) {
      assert.ok(
        await host.evaluate((banner) => {
          const rect = (selector) => document.querySelector(selector).getBoundingClientRect()
          document.querySelector('#update').hidden = !banner
          const area = rect('#lyricBox')
          const line = rect('#line')
          return (
            area.width === innerWidth &&
            Math.abs(area.top - rect(banner ? '#update' : 'header').bottom) < 1 &&
            Math.abs(area.bottom - innerHeight) < 1 &&
            Math.abs(line.top + line.bottom - area.top - area.bottom) < 1 &&
            rect('#before span:last-child').bottom < line.top &&
            rect('#after span:first-child').top > line.bottom &&
            rect('#pin').bottom <= area.top &&
            (innerHeight < 550 ||
              (rect('#before span').top >= area.top &&
                rect('#after span:last-child').bottom <= area.bottom))
          )
        }, banner),
        'Lyrics stage ' + width + ' banner=' + banner
      )
    }
  }
  await host.screenshot({ path: 'test-results/stage-lyrics.png', mask: [host.locator('#pinCode')] })
  await host.click('#settings')
  await host.waitForSelector('#panel #seek:visible')
  const fontSize = (selector) =>
    host.locator(selector).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  const normal = await fontSize('#line')
  const contextSize = await fontSize('#before')
  assert.equal(await host.textContent('#lyricSize'), '100%')
  await host.click('#smallerLyrics')
  await host.click('#smallerLyrics')
  assert.ok(await host.isDisabled('#smallerLyrics'))
  assert.equal(await host.textContent('#lyricSize'), '80%')
  assert.ok((await fontSize('#line')) < normal && (await fontSize('#before')) < contextSize)
  for (let n = 0; n < 6; n++) await host.click('#largerLyrics')
  assert.ok(await host.isDisabled('#largerLyrics'))
  assert.equal(await host.textContent('#lyricSize'), '140%')
  assert.ok((await fontSize('#line')) > normal && (await fontSize('#after')) > contextSize)
  assert.equal(await host.textContent('#line'), '苹果歌词 A')
  assert.equal(await host.evaluate(() => window.MusicKit.getInstance().currentPlaybackTime), 18)
  await host.click('#close')
  await host.click('#settings')
  assert.equal(await host.textContent('#lyricSize'), '140%')
  await host.uncheck('#lrclib')
  assert.equal(await host.locator('#lyricBox span').count(), 0)
  assert.equal(await host.textContent('#after'), '暂无同步歌词')
  await host.check('#lrclib')
  await host.click('#close')
  await host.locator('#line').filter({ hasText: '苹果歌词 A' }).waitFor()
  await host.evaluate(() => window.MusicKit.getInstance().__emitTime(0))
  await host.locator('#line').filter({ hasText: '前奏' }).waitFor()
  assert.equal(await host.locator('#before span').count(), 0)
  assert.equal(await host.textContent('#after span:first-child'), '第一行')
  await host.evaluate(() => window.MusicKit.getInstance().__emitTime(39))
  assert.equal(await host.locator('#after span').count(), 0)
  await host.evaluate(() => window.MusicKit.getInstance().__emitTime(18))
  assert.equal(await host.locator('footer #seek').count(), 1)
  // Cover must stay visible in search results after queuing and in history/queue views.
  await phone.waitForFunction(
    () => document.querySelector('#songs img[src*="mzstatic.com"]')?.naturalWidth > 0
  )
  await phone.click('#lyricsTab')
  await phone.locator('#phoneLyrics strong').filter({ hasText: '苹果歌词 A' }).waitFor()
  await phone.click('#advanceLine')
  await host.locator('#line').filter({ hasText: '苹果歌词 B' }).waitFor()
  await phone.locator('#phoneLyrics strong').filter({ hasText: '苹果歌词 B' }).waitFor()
  assert.equal(await host.textContent('#before span:last-child'), '苹果歌词 A')
  assert.equal(await host.textContent('#after span:first-child'), '苹果歌词 C')
  // Replacing the sheet must clear old readings on the host and on the phone.
  for (const [language, lines, sounds] of [
    [
      'yue',
      [
        '月光照住我',
        '我哋慢慢行',
        '你望住個天',
        '星光跟住我哋',
        '一齊行到海邊',
        '聽住海浪聲',
        '海風吹過',
      ],
      ['sing1', 'gwong1', 'gan1', 'zyu6', 'ngo5', 'dei6'],
    ],
    [
      'ja',
      [
        '君と二人で',
        '雨がやんだ',
        '白い雲が',
        '夜風と歩こう',
        '小さな橋を',
        '明日の空に',
        '光を描く',
      ],
      ['yokaze', 'to', 'arukō'],
    ],
  ]) {
    appleLyrics = lines.map((text, i) => '[00:' + String(12 + 2 * i) + ']' + text).join('\n')
    await host.click('#settings')
    await host.uncheck('#lrclib')
    await host.waitForSelector('#lyricBox ruby', { state: 'detached' })
    await phone.waitForSelector('#phoneLyrics ruby', { state: 'detached' })
    await host.check('#lrclib')
    await host.click('#close')
    for (const [p, selector] of [
      [host, '#line'],
      [phone, '#phoneLyrics strong'],
    ]) {
      const readings = p.locator(selector + ' rt')
      await readings.first().waitFor()
      assert.deepEqual(await readings.allTextContents(), sounds)
    }
    await host.waitForSelector('#toast', { state: 'hidden' })
    assert(
      await host.evaluate(() => {
        const rect = (s) => document.querySelector(s).getBoundingClientRect()
        return (
          rect('#before span:last-child').bottom < rect('#line').top &&
          rect('#after span:first-child').top > rect('#line').bottom
        )
      })
    )
    await host.screenshot({
      path: 'test-results/stage-' + language + '.png',
      mask: [host.locator('#pinCode')],
    })
  }
  await openPlayer(phone)
  await expandControls(phone)
  await phone.click('[data-cmd=play]')
  await phone.getByText('已暂停', { exact: true }).waitFor()
  await phone.click('[data-cmd=play]')
  await phone.getByText('正在播放', { exact: true }).first().waitFor()
  function assertMotion(a, b, kind) {
    const changes = [0, 0]
    for (let y = 0; y < a.height; y++)
      for (let x = 0; x < a.width; x++) {
        if (x > a.width * 0.33 && x < a.width * 0.67) continue
        const i = 4 * (y * a.width + x)
        if (
          Math.abs(a.data[i] - b.data[i]) +
            Math.abs(a.data[i + 1] - b.data[i + 1]) +
            Math.abs(a.data[i + 2] - b.data[i + 2]) >
          90
        )
          changes[Number(x > a.width / 2)]++
      }
    for (const pixels of changes)
      assert.ok(pixels > 150, kind + ' must paint moving particles on both sides: ' + changes)
  }

  const capture = async () => PNG.sync.read(await host.screenshot())
  for (const kind of ['six', 'cheer', 'party', 'clap']) {
    if (kind === 'party') {
      await host.click('#screenMode')
      await host.waitForSelector('#screenMode[title="退出全屏"]')
    }
    await host.emulateMedia({ reducedMotion: kind === 'six' ? 'reduce' : 'no-preference' })
    const before = await capture()
    await phone.click('#reactions button[data-action=' + kind + ']')
    await host.waitForSelector('#audience[data-kind=' + kind + '] span')
    const badge = host.locator('#danmaku [data-effect=' + kind + ']').last()
    await badge.waitFor()
    assert.ok(
      await host.evaluate(() => {
        const layer = document.querySelector('#audience')
        const rect = layer.getBoundingClientRect()
        return (
          rect.top >= document.querySelector('header').getBoundingClientRect().bottom - 1 &&
          rect.height > innerHeight * 0.5 &&
          getComputedStyle(layer).pointerEvents === 'none' &&
          layer.getAnimations({ subtree: true }).length > 1
        )
      })
    )
    await host.waitForTimeout(340)
    const first = await capture()
    await host.waitForTimeout(230)
    const second = await capture()
    assertMotion(before, first, kind)
    assertMotion(first, second, kind)
    // Wait until the center of the moving badge is inside the viewport.
    await host.waitForFunction(
      (el) => {
        const rect = el.getBoundingClientRect()
        return rect.left + rect.width / 2 < innerWidth - 5
      },
      await badge.elementHandle()
    )
    const box = await badge.boundingBox()
    const pixels = PNG.sync.read(await host.screenshot({ clip: box })).data
    let bright = 0,
      dark = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 200) bright++
      if (pixels[i] < 90) dark++
    }
    assert.ok(bright > 25 && dark > 25, 'moving reaction painted on the Apple Music stage')

    await host.waitForSelector('#audience', { state: 'detached' })
  }
  await phone.fill('#commentText', '全屏测试🔥')
  await phone.click('#sendComment')
  const bullet = host.locator('#danmaku div').filter({ hasText: '全屏测试🔥' })
  await bullet.waitFor()
  assert.ok(await bullet.evaluate((el) => getComputedStyle(el).pointerEvents === 'none'))
  const startBox = await bullet.boundingBox()
  await host.waitForTimeout(350)
  const endBox = await bullet.boundingBox()
  assert.ok(endBox.x < startBox.x && endBox.y + endBox.height < host.viewportSize().height / 2)
  await host.click('#screenMode')
  await host.waitForSelector('#screenMode[title="全屏"]')
  await phone.click('[data-cmd=restart]')
  await host.evaluate(() => window.MusicKit.getInstance().__emitEnded())
  await host.waitForSelector('#danmaku', { state: 'detached' })
  await closePlayer(phone)
  await host.waitForSelector('#first:visible')
  assert.equal(await host.locator('#lyricBox span').count(), 0)
  assert.ok(await host.isHidden('#videoInfo'))
  await phone.click('#pending')
  await phone.click('#sung')
  await phone.waitForFunction(
    () => document.querySelector('#songs img[src*="mzstatic.com"]')?.naturalWidth > 0
  )
  assert.equal(
    await host.evaluate(() => localStorage.getItem('ktvtower.host.v1').includes('mzstatic.com')),
    false
  )
  // Reload host and confirm Apple Music stays logged in without re-authenticating.
  await host.reload()
  await host.waitForSelector('#roomNumber:visible')
  await host.click('#settings')
  assert.equal(await host.textContent('#lyricSize'), '140%')
  await host.waitForSelector('#appleLogout:visible')
  assert.equal(await host.isChecked('#sourceAM'), true)
  assert.equal(await host.inputValue('#appleLang'), 'zh-Hant-TW')
  await host.click('#appleLogout')
  await host.waitForSelector('#appleLogin:visible')
  assert.equal(await host.isDisabled('#sourceAM'), true)
  assert.equal(await host.isVisible('#sourceAM'), false)
  assert.equal(await host.isVisible('#appleLangRow'), false)
  await host.click('#close')
  await host.reload()
  await host.waitForSelector('#roomNumber:visible')
  await host.click('#settings')
  await host.waitForSelector('#appleLogin:visible')
  assert.equal(await host.isDisabled('#sourceAM'), true)
  await host.click('#close')
  assert.equal(
    await host.evaluate(() => localStorage.getItem('ktvtower.host.v1').includes('mock-dev-token')),
    false
  )
  assert.deepEqual(errors, [])
  console.log(
    'Passed: mobile MV queue, simulated YouTube controls, room restore, automatic YouTube transitions and return to lyrics, and optional simulated Apple Music'
  )
} finally {
  for (const b of browsers) await b.close()
  srv.close()
}
