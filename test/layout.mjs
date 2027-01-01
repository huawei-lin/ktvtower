import { phoneLimit } from '../shared/limits.js'
import { sizes } from './viewports.mjs'
import { mockCatalog } from './silence.mjs'
import { mockArt } from './phone.mjs'
import { observe } from './controls.mjs'
import { chromium } from 'playwright'
import { server } from '../scripts/serve.mjs'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const srv = server().listen(0, '127.0.0.1')
await once(srv, 'listening')
const url = process.env.TEST_SITE || 'http://127.0.0.1:' + srv.address().port + '/'
const browser = await chromium.launch()
const p = await browser.newPage({ ignoreHTTPSErrors: new URL(url).hostname === '127.0.0.1' })
await observe(p)
await mockArt(p)
const failures = []
const snap = async (label) =>
  p.screenshot({ path: 'test-results/' + label + '.png', mask: [p.locator('#pinCode')] })
async function inspect(area, selectors) {
  const errors = await p.evaluate(
    ([area, selectors]) => {
      const problems = []
      const root = document.querySelector(area)
      if (root.scrollWidth > root.clientWidth + 1)
        problems.push('overflow ' + area + ': ' + root.scrollWidth)
      for (const el of root.querySelectorAll(selectors)) {
        if (!el.getClientRects().length) continue
        el.scrollIntoView({ block: 'center' })
        const r = el.getBoundingClientRect()
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        const name = el.id || el.className || el.tagName
        if (!el.contains(top) && getComputedStyle(el).pointerEvents !== 'none')
          problems.push('covered ' + name + ' by ' + (top?.id || top?.className || top?.tagName))
        if (
          r.left < -1 ||
          r.right > innerWidth + 1 ||
          (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0)
        )
          problems.push('clipped ' + name)
      }
      return problems
    },
    [area, selectors]
  )
  for (const e of errors) failures.push(p.viewportSize().width + ' ' + e)
}
async function checkIntro(english) {
  assert.equal(
    await p.title(),
    english
      ? 'KTV Tower - Free Online Karaoke with Friends'
      : 'KTV Tower - 免费在线卡拉 OK，和朋友一起唱'
  )
  const description = await p.getAttribute('meta[name="description"]', 'content')
  assert.ok(description.includes(english ? `${phoneLimit} phones` : `${phoneLimit} 部手机`))
  assert.equal(
    (await p.textContent('.pitch h1')).trim(),
    english ? 'Karaoke with friends, anytime, anywhere' : '随时随地，一起卡拉 OK'
  )
  assert.equal(await p.locator('.pitch p').count(), 0)
  assert.equal(
    (await p.textContent('.roomCapacity')).trim(),
    english
      ? `Invite friends · Up to ${phoneLimit} phones per room`
      : `邀请朋友一起唱，最多可连接 ${phoneLimit} 部手机`
  )
  assert.ok(await p.isVisible('.roomCapacity svg'))
  assert.deepEqual(
    await p.locator('.singSteps span').allTextContents(),
    english
      ? ['Create a room', 'Scan to join', 'Queue songs', 'Sing together']
      : ['电脑建房', '扫码加入', '手机点歌', '大屏开唱']
  )
  assert.deepEqual(
    await p
      .locator('.singSteps svg')
      .evaluateAll((icons) => icons.map((el) => el.getAttribute('data-lucide'))),
    ['monitor', 'qr-code', 'smartphone', 'mic-vocal']
  )
}

async function checkIntroLayout(width, english) {
  const lines = await p
    .locator('.pitch h1')
    .evaluate((el) => Math.round(el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight)))
  assert.equal(lines, english || width <= 760 ? 2 : 1, 'headline lines at width ' + width)
  const badgesFit = await p
    .locator('.eyebrow span')
    .evaluateAll((labels) =>
      labels.every((el) => el.offsetHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1)
    )
  assert.ok(badgesFit, 'intro labels must fit on one line at width ' + width)
  const aligned = await p.locator('.singSteps li').evaluateAll((steps) => {
    const rects = steps.map((el) => el.getBoundingClientRect())
    return steps.every((el, i) => {
      const box = rects[i]
      const label = el.querySelector('span').getBoundingClientRect()
      const icon = el.querySelector('svg').getBoundingClientRect()
      return (
        box.top === rects[0].top &&
        (!i || box.left >= rects[i - 1].right - 1) &&
        icon.width > 0 &&
        icon.bottom <= label.top &&
        label.left >= box.left - 1 &&
        label.right <= box.right + 1
      )
    })
  })
  assert.ok(aligned, 'four aligned steps at width ' + width)
}
try {
  await mkdir('test-results', { recursive: true })
  await p.goto(url)
  p.setDefaultTimeout(7000)
  assert.equal(await p.getAttribute('html', 'lang'), 'zh-CN')
  await checkIntro(false)
  assert.equal(await p.textContent('#langSwitch'), 'English')
  assert.equal(await p.getAttribute('#langSwitch', 'href'), '/en')
  await Promise.all([p.waitForURL('**/en'), p.click('#langSwitch')])
  assert.equal(await p.getAttribute('html', 'lang'), 'en')
  await checkIntro(true)
  assert.equal(await p.textContent('#langSwitch'), '中文')
  assert.equal(await p.getAttribute('#langSwitch', 'href'), '/')
  assert.equal(
    await p.textContent('#homeHint'),
    'Create a room on desktop; join on phones via QR code or invite link'
  )
  await p.reload()
  assert.equal(new URL(p.url()).pathname, '/en')
  assert.equal(await p.getAttribute('html', 'lang'), 'en')
  await checkIntro(true)
  await p.goto(url + 'en/')
  assert.equal(new URL(p.url()).pathname, '/en')
  assert.equal(await p.getAttribute('html', 'lang'), 'en')
  await checkIntro(true)
  await p.setViewportSize({ width: 1440, height: 900 })
  await snap('home-en')
  await p.setViewportSize({ width: 390, height: 844 })
  await snap('mobile-home-en')
  await p.setViewportSize({ width: 1280, height: 720 })
  for (const hash of ['#guide', '#faq', '#home']) {
    await p.click('a[href="' + hash + '"]')
    assert.equal(new URL(p.url()).hash, hash)
  }
  await p.waitForSelector('#demoMV:visible')
  assert.equal(await p.textContent('#demoTitle'), 'Shape of You')
  assert.ok((await p.getAttribute('#demoMV', 'src')).includes('JGwWNGJdvx8'))
  await p.getByRole('button', { name: 'Preview Yellow' }).click()
  await p.waitForSelector('#demoMV:visible')
  assert.equal(await p.textContent('#demoTitle'), 'Yellow')
  assert.ok((await p.getAttribute('#demoMV', 'src')).includes('yKNxeF4KMsY'))
  await p.click('.privacyLink')
  assert.ok(await p.locator('#privacy').evaluate((el) => el.open))
  assert.equal(new URL(p.url()).hash, '#privacy')
  await p.reload()
  await p.waitForSelector('#privacy[open]')
  assert.equal(await p.locator('#privacy h3').count(), 5)
  await p.locator('#privacy summary').press('Enter')
  assert.ok(await p.isHidden('#privacy p'))
  await p.locator('.privacyLink').press('Enter')
  await p.waitForSelector('#privacy[open]')
  await p.evaluate(() => document.querySelectorAll('details').forEach((el) => (el.open = true)))
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height })
    await p.evaluate(() => (document.querySelector('#update').hidden = false))
    await inspect(
      'body',
      '#update, #update button,.pitch > :not(.homeActions),#home button,#home .homeBar a,.demoWords > *,figcaption,#guide p,#faq summary,#privacy h3,#faq p,.homeBottom a'
    )
    await p.evaluate(() => (document.querySelector('#update').hidden = true))
    assert.ok(
      await p.evaluate(() => {
        const bottom = document.querySelector('.pitch').getBoundingClientRect().bottom
        return ['.phoneDemo', '.screenDemo', 'figcaption'].every(
          (s) => document.querySelector(s).getBoundingClientRect().top >= bottom
        )
      }),
      'English demo overlaps the pitch at width ' + width
    )
    await checkIntroLayout(width, true)
  }
  await p.setViewportSize({ width: 1280, height: 720 })
  await Promise.all([p.waitForURL(url), p.click('#langSwitch')])
  assert.equal(await p.getAttribute('html', 'lang'), 'zh-CN')
  await checkIntro(false)
  assert.equal(await p.textContent('#homeHint'), '电脑创建房间，手机扫码或通过邀请链接加入')
  await p.context().route('https://github.com/**', (r) => r.fulfill({ body: 'GitHub' }))
  const [repository] = await Promise.all([p.waitForEvent('popup'), p.click('.source')])
  assert.equal(new URL(repository.url()).pathname, '/huawei-lin/ktvtower')
  await repository.close()
  for (const hash of ['#guide', '#faq', '#home']) {
    await p.click('a[href="' + hash + '"]')
    assert.equal(new URL(p.url()).hash, hash)
  }
  for (const b of await p.locator('#demoSongs button').all()) {
    await b.click()
    assert.equal(await b.getAttribute('aria-pressed'), 'true')
    assert.equal(await b.locator('b').textContent(), await p.textContent('#demoTitle'))
  }
  await p.waitForSelector('#demoMV:visible')
  assert.ok((await p.getAttribute('#demoMV', 'src')).includes('m4nu_F_9dWU'))
  await p.getByRole('button', { name: '预览 江南' }).click()
  await p.waitForSelector('#demoMV:visible')
  assert.ok((await p.getAttribute('#demoMV', 'src')).includes('G97_rOdHcnY'))
  for (const heading of await p.locator('#faq summary').all()) {
    await heading.click()
    assert.ok(await heading.evaluate((e) => e.parentElement.open))
    await heading.click()
    assert.ok(!(await heading.evaluate((e) => e.parentElement.open)))
  }
  await p.click('.privacyLink')
  assert.ok(await p.locator('#privacy').evaluate((el) => el.open))
  assert.equal(new URL(p.url()).hash, '#privacy')
  await p.reload()
  await p.waitForSelector('#privacy[open]')
  assert.equal(await p.locator('#privacy h3').count(), 5)
  await p.locator('#privacy summary').press('Enter')
  assert.ok(await p.isHidden('#privacy p'))
  await p.locator('.privacyLink').press('Enter')
  await p.waitForSelector('#privacy[open]')
  await p.evaluate(() => document.querySelectorAll('details').forEach((el) => (el.open = true)))
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height })
    await p.evaluate(() => (document.querySelector('#update').hidden = false))
    await inspect(
      'body',
      '#update, #update button,.pitch > :not(.homeActions),#home button,#home .homeBar a,.demoWords > *,figcaption,#guide p,#faq summary,#privacy h3,#faq p,.homeBottom a'
    )
    await p.evaluate(() => (document.querySelector('#update').hidden = true))
    assert.ok(
      await p.evaluate(() => {
        const bottom = document.querySelector('.pitch').getBoundingClientRect().bottom
        return ['.phoneDemo', '.screenDemo', 'figcaption'].every(
          (s) => document.querySelector(s).getBoundingClientRect().top >= bottom
        )
      }),
      'demo overlaps the pitch at width ' + width
    )
    await checkIntroLayout(width, false)
    assert.equal(await p.locator('#joinRoom,#raw').count(), 0)
    assert.equal(await p.locator('.homeActions button').count(), 1)
  }
  for (const userAgent of [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148',
    'Mozilla/5.0 (Linux; Android 14) Chrome/132.0 Mobile Safari/537.36',
  ]) {
    const mobile = await browser.newPage({
      userAgent,
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 },
      ignoreHTTPSErrors: new URL(url).hostname === '127.0.0.1',
    })
    await mockArt(mobile)
    await mobile.goto(url)
    await mobile.waitForSelector('#homeHint.phoneHint:visible')
    const connections = []
    mobile.on('websocket', () => connections.push('socket'))
    mobile.on('worker', () => connections.push('worker'))
    for (const lang of ['zh', 'en']) {
      if (lang === 'en')
        await Promise.all([mobile.waitForURL('**/en'), mobile.click('#langSwitch')])
      const create = mobile.locator('#createRoom')
      await create.waitFor()
      assert.ok(await create.isEnabled())
      assert.equal((await create.textContent()).trim(), lang === 'zh' ? '创建房间' : 'Create Room')
      assert.equal(await mobile.locator('#homeHint strong').count(), 0)
      for (const [width, height] of [
        [390, 844],
        [844, 390],
        [320, 568],
      ]) {
        await mobile.setViewportSize({ width, height })
        await create.tap()
        await mobile
          .locator('#homeHint strong')
          .filter({ hasText: lang === 'zh' ? '只能在大屏设备上创建房间' : 'large-screen device' })
          .waitFor()
        await mobile.waitForFunction(() => {
          const rect = document.querySelector('#homeHint').getBoundingClientRect()
          return (
            rect.top >= -1 &&
            rect.bottom <= innerHeight + 1 &&
            document.documentElement.scrollWidth <= innerWidth
          )
        })
        assert.ok(
          await mobile.evaluate(() => {
            const hint = document.getElementById('homeHint')
            const light = (rgb) =>
              rgb
                .match(/\d+/g)
                .slice(0, 3)
                .reduce((sum, n, i) => {
                  const v = n / 255
                  return (
                    sum +
                    [0.2126, 0.7152, 0.0722][i] *
                      (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
                  )
                }, 0)
            const bg = light(getComputedStyle(hint).backgroundColor)
            return [hint, hint.querySelector('strong')].every((node) => {
              const fg = light(getComputedStyle(node).color)
              return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05) >= 4.5
            })
          })
        )
        assert.equal(await mobile.isVisible('#stage'), false)
        assert.ok(await mobile.evaluate(() => !localStorage.getItem('ktvtower.host.v1')))
        if (width === 390) await mobile.screenshot({ path: 'test-results/create-' + lang + '.png' })
      }
    }
    assert.deepEqual(connections, [])
    await Promise.all([mobile.waitForURL(url), mobile.click('#langSwitch')])
    assert.equal(await mobile.getAttribute('html', 'lang'), 'zh-CN')
    await mobile.goto(url + '#r=invalid')
    await mobile.click('#phoneHome')
    await mobile.waitForSelector('#homeHint.phoneHint:visible')
    await mobile.close()
  }
  // iPad mini (744x1133) and unfolded foldables (680x840) can create rooms;
  // folded foldables (360x840) remain blocked until unfolded.
  const tablet = await browser.newPage({
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    hasTouch: true,
    isMobile: true,
    viewport: { width: 744, height: 1133 },
    ignoreHTTPSErrors: new URL(url).hostname === '127.0.0.1',
  })
  await mockArt(tablet)
  await tablet.goto(url)
  assert.equal(await tablet.locator('#homeHint.phoneHint').count(), 0)
  await tablet.click('#createRoom')
  await tablet.waitForSelector('#roomNumber:visible')
  await tablet.click('#settings')
  await tablet.click('#end')
  await tablet.click('#returnHome')
  await tablet.waitForSelector('#createRoom:visible')
  await tablet.close()

  const foldable = await browser.newPage({
    userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/132.0 Mobile Safari/537.36',
    hasTouch: true,
    isMobile: true,
    viewport: { width: 360, height: 840 },
    ignoreHTTPSErrors: new URL(url).hostname === '127.0.0.1',
  })
  await mockArt(foldable)
  await foldable.goto(url)
  await foldable.waitForSelector('#homeHint.phoneHint:visible')
  await foldable.locator('#createRoom').tap()
  await foldable.locator('#homeHint strong').waitFor()
  await foldable.setViewportSize({ width: 680, height: 840 })
  await foldable.waitForFunction(() => !document.querySelector('#homeHint.phoneHint'))
  await foldable.locator('#createRoom').tap()
  await foldable.waitForSelector('#roomNumber:visible')
  await foldable.click('#settings')
  await foldable.click('#end')
  await foldable.click('#returnHome')
  await foldable.waitForSelector('#createRoom:visible')
  await foldable.close()
  await p.setViewportSize({ width: 320, height: 568 })
  await p.click('#createRoom')
  await p.waitForSelector('#roomNumber:visible')
  await p.waitForSelector('#onboarding:visible')
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height })
    await p.mouse.move(20, 12)
    await inspect('body', 'header button,#onboarding button,#hint,#info')
    await p.evaluate(() => (document.querySelector('#update').hidden = false))
    await inspect('body', 'header button,#onboarding button,#hint,#info')
    await p.evaluate(() => (document.querySelector('#update').hidden = true))
    if ([320, 667, 1440].includes(width)) await snap('stage-' + width)
    await p.click('#settings')
    await inspect('#panel', 'h2, h3, .help, button, label')
    for (const lang of ['en', 'zh']) {
      await p.click(lang === 'en' ? '#roomEn' : '#roomZh')
      const change = p.locator('#settingsRotate')
      assert.equal(
        (await change.textContent()).trim(),
        lang === 'en' ? 'Replace QR code' : '更换二维码'
      )
      await inspect('#panel', '#settingsRotate, #rotateHint')
      await change.press('Enter')
      assert.ok(await p.locator('#cancelRotate').evaluate((el) => document.activeElement === el))
      await inspect('#panel', '#rotateQuestion, #rotateWarning, #rotateConfirm button')
      assert.ok(
        await p
          .locator('#rotateConfirm button')
          .evaluateAll(
            (buttons) =>
              buttons.length === 2 &&
              buttons.every((b) => b.offsetWidth >= 44 && b.offsetHeight >= 44)
          )
      )
      assert.equal(
        await p.locator('#rotateQuestion').textContent(),
        lang === 'en' ? 'Replace the QR code?' : '确认更换二维码？'
      )
      if ([320, 1280].includes(width))
        await p
          .locator('#rotateConfirm')
          .screenshot({ path: 'test-results/qr-confirm-' + lang + '-' + width + '.png' })
      await p.locator('#cancelRotate').press('Escape')
      assert.ok(await change.evaluate((el) => document.activeElement === el))
      assert.ok(await p.isVisible('#panel'))
    }
    assert.ok(
      await p.evaluate(() =>
        ['shared', 'allowNew', 'lrclib'].every((id) => {
          const box = document.getElementById(id)
          const caption = document.getElementById(box.getAttribute('aria-labelledby'))
          const help = document.getElementById(box.getAttribute('aria-describedby'))
          const gap = help.getBoundingClientRect().top - caption.getBoundingClientRect().bottom
          return (
            box.parentElement.contains(help) &&
            gap >= 0 &&
            gap <= 9 &&
            help.textContent.trim() &&
            (id !== 'allowNew' || getComputedStyle(box.parentElement).borderTopWidth === '1px')
          )
        })
      )
    )

    assert.ok(
      await p.evaluate(() =>
        [...document.querySelectorAll('#panel input[type=checkbox]')]
          .filter((el) => el.offsetWidth)
          .every((el) => {
            const r = el.getBoundingClientRect(),
              label = el.parentElement.getBoundingClientRect()
            return (
              r.width >= 18 &&
              r.width <= 24 &&
              Math.abs(label.right - r.right) < 2 &&
              Math.abs(label.top + label.height / 2 - r.top - r.height / 2) < 2
            )
          })
      )
    )
    if (width === 320) {
      await p.waitForTimeout(300)
      await p.evaluate(() => (document.querySelector('#panel').scrollTop = 0))
      await snap('settings-small')
    }
    await p.click('#end')
    await inspect('#panel', 'h2,.help,button')
    await p.click('#cancelEnd')
    await p.click('#invite')
    await p.waitForSelector('#roomLink:visible')
    assert.equal((await p.textContent('#invite')).trim(), '邀请成员')
    const disclosure = p.locator('#panel details:not([open]) summary')
    if (await disclosure.count()) await disclosure.click()
    await inspect('#panel', 'h2, #status, #summary, button, .help, summary')
    await p.click('#close')
  }
  await p.click('#online')
  assert.equal(await p.locator('#replaceRoom,#join').count(), 0)
  await p.click('#manage')
  await p.getByText('暂无在线成员').waitFor()
  await p.click('#close')
  await p.click('#settings')
  await p.waitForSelector('#end')
  await p.keyboard.press('Escape')
  assert.equal(await p.isVisible('#panel'), false)
  await p.click('header #screenMode')
  await p.waitForSelector('#screenMode[aria-label="退出全屏"]')
  assert.ok(await p.evaluate(() => document.fullscreenElement === document.documentElement))
  await p.click('#screenMode')
  await p.waitForSelector('#screenMode[aria-label="全屏"]')
  assert.ok(await p.evaluate(() => !document.fullscreenElement))
  await p.click('#settings')
  assert.equal(await p.locator('#fullscreen,#remember,#lxPlay').count(), 0)
  assert.doesNotMatch(
    await p.textContent('#panel'),
    /大屏显示|在本机记住房间|LX Music|仅使用自有或已获授权的音乐/
  )
  assert.match(
    await p.textContent('#platforms'),
    /YouTube API Key、Apple Music 与 Spotify 登录信息仅保存在本机浏览器/
  )
  await p.click('#ytKeySummary')
  await p.fill('#ytKey', 'short')
  await p.click('#saveYtKey')
  await p.getByText(/密钥格式无效/).waitFor()
  await p.fill('#ytKey', 'test-youtube-key-1234567890')
  await p.click('#saveYtKey')
  await p.locator('#ytKeySummary').filter({ hasText: '扩展 YouTube 搜索（已启用）' }).waitFor()
  await p.click('#clearYtKey')
  await p.locator('#ytKeySummary').filter({ hasText: '扩展 YouTube 搜索（可选）' }).waitFor()
  await p.click('#close')
  await p.setViewportSize({ width: 1280, height: 720 })
  await p.waitForSelector('#onboarding:visible')
  await p.click('#guideSettings')
  await p.waitForSelector('#platforms')
  await p.click('#close')
  assert.ok(await p.locator('#guideStepSettings').evaluate((el) => el.classList.contains('done')))
  await p.click('#guideFullscreen')
  await p.waitForSelector('#screenMode[aria-label="退出全屏"]')
  assert.ok(await p.locator('#guideStepScreen').evaluate((el) => el.classList.contains('done')))
  await p.click('#guideFullscreen')
  await p.waitForSelector('#screenMode[aria-label="全屏"]')
  await p.evaluate(() => {
    window.__copiedInvite = ''
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.__copiedInvite = text
        },
      },
    })
  })
  await p.click('#guideCopy')
  await p.waitForFunction(() => window.__copiedInvite.includes('#r='))
  await p.click('#collapseGuide')
  await p.waitForSelector('#onboarding', { state: 'hidden' })
  await p.waitForSelector('#first:visible')
  await p.waitForSelector('#showGuide:visible')
  await p.click('#showGuide')
  await p.waitForSelector('#onboarding:visible')
  await p.click('#collapseGuide')
  await p.waitForSelector('#first:visible')
  await p.click('#settings')
  await p.click('#openGuide')
  await p.waitForSelector('#onboarding:visible')
  await p.click('#collapseGuide')
  await p.waitForSelector('#first:visible')
  await p.click('#enlarge')
  if (process.env.TEST_SITE) {
    await p.waitForSelector('#roomLink:visible')
    await p.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async () => {
            throw Error('denied')
          },
        },
      })
    )
    await p.click('#copyLink')
    await p.getByText(/复制失败/).waitFor()
    assert.ok((await p.inputValue('#shareText')).startsWith(url + 'remote#r='))
    await p.click('#close')
    await p.click('#pin')
    await p.waitForSelector('#roomLink:visible')
    await p.click('#close')
    await p.click('#settings')
    await p.click('#dialogQR')
  }
  await p.waitForSelector('#roomLink:visible')
  assert.equal(await p.locator('#other,#toggle,#camera').count(), 0)
  await p.click('#close')
  assert.equal(await p.locator('#try').count(), 0)
  assert.equal(await p.textContent('#line'), '等待点歌')
  assert.equal(await p.isVisible('footer'), false)
  await mockCatalog(p)
  await p.addInitScript(() => {
    const key = 'ktvtower.host.v1'
    const room = JSON.parse(localStorage.getItem(key))
    if (!room) return
    room.playlist = { queue: [], history: [], current: { id: 'silence0', name: '测试' } }
    localStorage.setItem(key, JSON.stringify(room))
  })
  await p.reload()
  await p.click('#hint')
  await p.waitForFunction(() => !document.querySelector('audio').paused)
  await p.click('#seek')
  await p.waitForFunction(() => document.querySelector('audio').currentTime > 10)
  await p.click('#info')
  await p.click('#openGuide')
  await p.waitForSelector('#guideDialogCapacity:visible')
  assert.ok(await p.locator('audio').evaluate((a) => !a.paused))
  await p.click('#close')
  await p.click('#info')
  await p.click('#volume')
  assert.ok(await p.evaluate(() => document.querySelector('audio').volume < 0.7))
  assert.equal(await p.locator('#early,#reset,#late,#ocrToggle,#mvLyrics').count(), 0)
  assert.doesNotMatch(await p.textContent('#panel'), /校准本曲|本曲歌词时间|自动校准/)
  await p.click('#localPlay')
  await p.waitForFunction(() => document.querySelector('audio').paused)
  await p.click('#localRestart')
  await p.waitForFunction(
    () => document.querySelector('audio').currentTime < 2 && !document.querySelector('audio').paused
  )
  await p.click('#close')
  await p.evaluate(() => document.activeElement.blur())
  await p.keyboard.press('Space')
  await p.waitForFunction(() => document.querySelector('audio').paused)
  await p.click('#settings')
  await p.click('#end')
  await p.click('#returnHome')
  await p.waitForSelector('#createRoom')
  await p.reload()
  await p.waitForSelector('#createRoom')
  assert.equal(await p.isVisible('#stage'), false)
  assert.deepEqual(failures, [])
  console.log(
    'Passed: landing, privacy, updates, invite-only entry, stage, settings, invitations across ' +
      sizes.length +
      ' viewports'
  )
} finally {
  await browser.close()
  srv.close()
}
