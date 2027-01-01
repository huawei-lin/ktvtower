import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { observe } from './controls.mjs'
import { identify, mockArt } from './phone.mjs'
import { mockCatalog } from './silence.mjs'
import { sizes } from './viewports.mjs'

const site = process.env.TEST_SITE || 'https://127.0.0.1:8848/'
const browser = await chromium.launch()

try {
  // 1. Homepage supported music platform badges reflect /api/sources in both languages.
  const homeCtx = await browser.newContext({ ignoreHTTPSErrors: true })
  const homePage = await homeCtx.newPage()
  await observe(homePage)
  await mockArt(homePage)
  let sourceFlags = { apple: true }
  await homePage.route('**/api/sources', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(sourceFlags),
    })
  )
  await homePage.goto(site)
  await homePage.waitForSelector('#homeYoutube:visible')
  await homePage.waitForSelector('#homeApple:visible')
  assert.equal(await homePage.locator('#homeSpotify,#homeJamendo').count(), 0)
  assert.ok(
    await homePage.evaluate(() =>
      [...document.querySelectorAll('.supportedMusic img')].every(
        (img) => img.complete && img.naturalWidth > 0
      )
    ),
    'Homepage platform icons should load cleanly'
  )
  assert.equal(
    await homePage.locator('.supportedMusic a').count(),
    0,
    'Homepage platform badges should not be clickable links'
  )
  await homePage.goto(new URL('/en', site).href)
  await homePage.waitForSelector('#homeApple:visible')
  assert.equal((await homePage.textContent('#homeApple')).trim(), 'Apple Music')
  sourceFlags = { apple: false }
  await homePage.goto(site)
  await homePage.waitForSelector('#homeYoutube:visible')
  await homePage.waitForTimeout(200)
  assert.equal(await homePage.isVisible('#homeApple'), false)
  await homeCtx.close()

  // 2. Guide page works completely without JavaScript.
  const noJsCtx = await browser.newContext({ ignoreHTTPSErrors: true, javaScriptEnabled: false })
  const noJsPage = await noJsCtx.newPage()
  await noJsPage.goto(new URL('/music-guide', site).href)
  assert.equal(await noJsPage.locator('.platformCard').count(), 2)
  for (const id of ['youtube', 'apple']) {
    assert.ok((await noJsPage.textContent('#prompt-' + id)).length > 40, id)
  }
  const llmsResp = await noJsPage.request.get(new URL('/llms.txt', site).href)
  assert.equal(llmsResp.status(), 200)
  assert.match(llmsResp.headers()['content-type'], /text\/plain/)
  const llmsText = await llmsResp.text()
  assert.match(llmsText, /\/music-guide#youtube/)
  assert.match(llmsText, /dialog#panel\[open\]/)
  await noJsCtx.close()

  // 3. Guide page interactive flows (clipboard success, clipboard failure fallback,
  //    hash-preserving language switch, keyboard focus, responsive viewports).
  const guideCtx = await browser.newContext({ ignoreHTTPSErrors: true })
  const guide = await guideCtx.newPage()
  await observe(guide)
  await guide.goto(new URL('/music-guide#apple', site).href)
  assert.equal(await guide.getAttribute('[data-guide-nav="apple"]', 'aria-current'), 'location')
  assert.equal(await guide.getAttribute('#guideLangSwitch', 'href'), '/music-guide-en#apple')

  // Clipboard success path
  await guide.evaluate(() => {
    window.__copied = ''
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.__copied = text
        },
      },
    })
  })
  const appleCopy = guide.getByRole('button', { name: '复制提示词 · Apple Music' })
  await appleCopy.focus()
  await guide.keyboard.press('Enter')
  await guide.locator('#status-apple:visible').waitFor()
  const copiedText = await guide.evaluate(() => window.__copied)
  assert.match(copiedText, /Apple Music/)
  assert.doesNotMatch(copiedText, /#r=/)
  assert.equal(await guide.isVisible('#manual-apple'), false)

  // Clipboard failure manual-copy fallback (switch doc via sidebar first since only one doc renders at a time)
  await guide.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error('denied')
        },
      },
    })
  })
  assert.equal(await guide.isVisible('#youtube'), false)
  assert.equal(await guide.isVisible('#apple'), true)
  await guide.click('[data-guide-nav="youtube"]')
  await guide.waitForSelector('#youtube:visible')
  assert.equal(await guide.isVisible('#apple'), false)
  await guide.getByRole('button', { name: '复制提示词 · YouTube MV' }).click()
  await guide.locator('#manual-youtube:visible textarea').waitFor()
  assert.ok(
    await guide.evaluate(
      () => document.activeElement === document.querySelector('#manual-youtube textarea')
    )
  )
  assert.match(await guide.inputValue('#manual-youtube textarea'), /YouTube Data API v3/)

  // Next-doc pager switches to Apple Music and language switch preserves active platform anchor
  await guide.click('[data-guide-pager="apple"]')
  await guide.waitForSelector('#apple:visible')
  await guide.click('#guideLangSwitch')
  await guide.waitForURL(/\/music-guide-en#apple$/)
  assert.equal(await guide.getAttribute('[data-guide-nav="apple"]', 'aria-current'), 'location')
  assert.match(await guide.textContent('h1'), /Music Platform Guide/)

  // Check responsive viewports in both languages
  for (const [langPath, label] of [
    ['/music-guide', 'zh'],
    ['/music-guide-en', 'en'],
  ]) {
    await guide.goto(new URL(langPath, site).href)
    for (const [width, height] of sizes) {
      await guide.setViewportSize({ width, height })
      const metrics = await guide.evaluate(async () => {
        const imgs = [...document.querySelectorAll('.platformCard:not([hidden]) .stepFigure img')]
        for (const img of imgs) img.loading = 'eager'
        await Promise.all(
          imgs.map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise((resolve) => {
                  img.onload = img.onerror = resolve
                })
          )
        )
        const controls = [
          ...document.querySelectorAll(
            '.navList a, .platformCard:not([hidden]) .copyBtn, .platformCard:not([hidden]) .stepLinks a, .platformCard:not([hidden]) .officialLinks a, .platformCard:not([hidden]) .docPager a'
          ),
        ]
        const minTarget = Math.min(...controls.map((el) => el.getBoundingClientRect().height))
        const allImagesOk = imgs.every((img) => img.complete && img.naturalWidth > 0)
        const visibleCards = document.querySelectorAll('.platformCard:not([hidden])').length
        const active = document.querySelector('.platformCard:not([hidden])')
        const officialRect = active.querySelector('.officialLinks').getBoundingClientRect()
        const promptRect = active.querySelector('.promptCard').getBoundingClientRect()
        return {
          overflow: document.documentElement.scrollWidth - innerWidth,
          minTarget,
          allImagesOk,
          imageCount: imgs.length,
          stepLinkCount: active.querySelectorAll('.stepLinks a').length,
          visibleCards,
          officialPromptGap: promptRect.top - officialRect.bottom,
        }
      })
      assert.ok(
        metrics.overflow <= 1,
        `Guide overflow on ${label} ${width}x${height}: ${metrics.overflow}`
      )
      assert.ok(
        metrics.minTarget >= 44,
        `Guide touch target too small on ${label} ${width}x${height}: ${metrics.minTarget}`
      )
      assert.equal(metrics.visibleCards, 1, `Single doc visible on ${label} ${width}x${height}`)
      assert.ok(
        metrics.officialPromptGap >= 12,
        `Official links overlap prompt on ${label} ${width}x${height}: ${metrics.officialPromptGap}`
      )
      assert.ok(
        metrics.allImagesOk && metrics.imageCount >= 5 && metrics.stepLinkCount >= 5,
        `Guide images & step links on ${label} ${width}x${height}`
      )
      if (label === 'zh' && width === 1280)
        await guide.screenshot({ path: 'test-results/guide-desktop-zh.png' })
      if (label === 'zh' && width === 320)
        await guide.screenshot({ path: 'test-results/guide-mobile-zh.png' })
      if (label === 'en' && width === 1280)
        await guide.screenshot({ path: 'test-results/guide-desktop-en.png' })
    }
  }
  await guideCtx.close()

  // 4. End-to-end agent-accessible room flow + opening guide from Settings without interrupting playback.
  const hostCtx = await browser.newContext({ ignoreHTTPSErrors: true })
  const phoneCtx = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  const host = await hostCtx.newPage()
  const phone = await phoneCtx.newPage()
  await observe(host)
  await observe(phone)
  await mockArt(host)
  await mockArt(phone)
  await mockCatalog(host)
  await mockCatalog(phone)

  await host.goto(site)
  await host.getByRole('button', { name: '创建房间' }).click()
  await host.waitForSelector('#pin:visible')
  const qrData = await host.locator('#pinCode').evaluate((el) => el.toDataURL().split(',')[1])
  const { data, width, height } = PNG.sync.read(Buffer.from(qrData, 'base64'))
  const invite = jsQR(data, width, height).data

  await phone.goto(invite)
  await identify(phone, '代理歌手')
  assert.equal(await phone.getAttribute('#nickname', 'aria-label'), '修改昵称 · 代理歌手')
  assert.equal(await phone.getAttribute('#pick', 'aria-current'), 'page')

  // Queue three songs via accessible role + name
  await phone.getByRole('button', { name: '点歌 测试甲' }).click()
  await phone.getByRole('button', { name: '点歌 测试乙' }).click()
  await phone.getByRole('button', { name: '点歌 测试丙' }).click()
  await host.waitForFunction(() => document.querySelector('#audio').currentTime > 0.3)

  // Disambiguate repeated queue controls by song title (agent-friendly)
  await phone.getByRole('button', { name: /^播放/ }).click()
  assert.equal(await phone.getAttribute('#pending', 'aria-current'), 'page')
  assert.equal(await phone.getAttribute('#waiting', 'aria-pressed'), 'true')
  assert.equal(await phone.getAttribute('#sung', 'aria-pressed'), 'false')
  await phone.getByRole('button', { name: /置顶 测试丙 · 代理歌手/ }).click()
  await host
    .locator('#upNext')
    .filter({ hasText: /^测试丙$/ })
    .waitFor()
  await phone.getByRole('button', { name: /上移 测试乙 · 代理歌手/ }).click()
  await host
    .locator('#upNext')
    .filter({ hasText: /^测试乙$/ })
    .waitFor()
  await phone.getByRole('button', { name: /删除 测试丙 · 代理歌手/ }).click()
  await phone.getByText('已点 1').waitFor()

  // Host opens Settings and opens Music Platform Guide in a new tab during active playback
  const beforeTime = await host.evaluate(() => document.querySelector('#audio').currentTime)
  await host.getByRole('button', { name: '房间设置' }).click()
  await host.waitForSelector('#musicGuide')
  assert.equal(await host.getAttribute('#musicGuide', 'href'), '/music-guide')
  assert.equal(await host.getAttribute('#ytKeyGuideLink', 'href'), '/music-guide#youtube')

  const [guideTabZh] = await Promise.all([
    hostCtx.waitForEvent('page'),
    host.getByRole('link', { name: /音乐平台指南/ }).click(),
  ])
  await guideTabZh.waitForLoadState('domcontentloaded')
  assert.equal(new URL(guideTabZh.url()).pathname, '/music-guide')
  await guideTabZh.close()

  // Verify room playback, queue and phone connection were completely undisturbed
  await host.waitForFunction(
    (t) =>
      !document.querySelector('#audio').paused && document.querySelector('#audio').currentTime > t,
    beforeTime
  )
  assert.equal(await host.textContent('#upNext'), '测试乙')
  assert.equal(await phone.textContent('#presence'), '已连接')

  // Switch room language to English -> guide links switch to English & phone nickname aria-label updates
  await host.getByRole('button', { name: 'English' }).click()
  assert.equal(await host.getAttribute('#musicGuide', 'href'), '/music-guide-en')
  assert.equal(await host.getAttribute('#ytKeyGuideLink', 'href'), '/music-guide-en#youtube')
  await phone.waitForFunction(
    () =>
      document.querySelector('#nickname')?.getAttribute('aria-label') === 'Edit nickname · 代理歌手'
  )

  await host.click('#ytKeySummary')
  const [guideTabEn] = await Promise.all([
    hostCtx.waitForEvent('page'),
    host.getByRole('link', { name: /View the YouTube guide/ }).click(),
  ])
  await guideTabEn.waitForLoadState('domcontentloaded')
  assert.equal(new URL(guideTabEn.url()).pathname, '/music-guide-en')
  assert.equal(new URL(guideTabEn.url()).hash, '#youtube')
  await guideTabEn.close()

  // Playback still advancing in original tab
  const midTime = await host.evaluate(() => document.querySelector('#audio').currentTime)
  await host.waitForFunction(
    (t) =>
      !document.querySelector('#audio').paused && document.querySelector('#audio').currentTime > t,
    midTime
  )

  await host.getByRole('button', { name: 'End room' }).click()
  await host.getByRole('button', { name: 'End room and go home' }).click()
  await host.waitForSelector('#home:visible')
  await phoneCtx.close()
  await hostCtx.close()

  console.log(
    'Passed: homepage platform badges, bilingual guide (JS & no-JS), copy/fallback, llms.txt, responsive viewports, and agent-accessible room controls'
  )
} finally {
  await browser.close()
}
