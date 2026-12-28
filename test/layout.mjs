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
const sizes = [
  [320, 568],
  [360, 640],
  [390, 844],
  [430, 932],
  [667, 375],
  [768, 1024],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
]
const snap = async (label) => p.screenshot({ path: 'test-results/' + label + '.png' })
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
try {
  await mkdir('test-results', { recursive: true })
  await p.goto(url)
  p.setDefaultTimeout(7000)
  assert.equal(await p.textContent('#homeHint'), '建议用电脑创建房间，手机扫码或打开邀请链接加入')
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
  assert.ok((await p.getAttribute('#demoMV', 'src')).includes('G97_rOdHcnY'))
  await p.getByRole('button', { name: '预览 星光' }).click()
  assert.equal(await p.isVisible('#demoMV'), false)
  for (const heading of await p.locator('#faq summary').all()) {
    await heading.click()
    assert.ok(await heading.evaluate((e) => e.parentElement.open))
    await heading.click()
    assert.ok(!(await heading.evaluate((e) => e.parentElement.open)))
  }
  await p.click('.privacyLink')
  assert.ok(await p.locator('#privacy').evaluate((el) => el.open))
  await p.evaluate(() => document.querySelectorAll('details').forEach((el) => (el.open = true)))
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height })
    await p.evaluate(() => (document.querySelector('#update').hidden = false))
    await inspect(
      'body',
      '#update, #update button,.pitch > :not(.homeActions),#home button,#home .homeBar a,.demoWords > *,figcaption,#guide p,#faq summary,#faq p,.homeBottom a'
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
    assert.equal(await p.locator('#joinRoom,#raw').count(), 0)
    assert.equal(await p.locator('.homeActions button').count(), 1)
  }
  await p.setViewportSize({ width: 320, height: 568 })
  await p.click('#createRoom')
  await p.waitForSelector('#roomNumber:visible')
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height })
    await p.mouse.move(20, 12)
    await inspect('body', 'header button,#first button,#hint,#info')
    if ([320, 667].includes(width)) await snap('stage-' + width)
    await p.click('#settings')
    await p.click('#platforms summary')
    await inspect('#panel', 'h2, h3, .help, button, label, #platforms summary, #lxSite')
    await p.click('#platforms summary')
    if (width === 320) {
      await p.waitForTimeout(300)
      await p.evaluate(() => (document.querySelector('#panel').scrollTop = 0))
      await snap('settings-small')
    }
    await p.click('#end')
    await inspect('#panel', 'h2,.help,button')
    await p.click('#cancelEnd')
    await p.click('#invite')
    await p.waitForSelector(process.env.TEST_SITE ? '#roomLink:visible' : '#code:visible')
    const disclosure = p.locator('#panel details:not([open]) summary')
    if (await disclosure.count()) await disclosure.click()
    await inspect('#panel', 'h2, #status, #summary, button, .help, summary')
    await p.click('#close')
  }
  await p.click('#online')
  assert.equal(await p.locator('#replaceRoom,#join').count(), 0)
  await p.click('#manage')
  await p.getByText('还没有手机加入').waitFor()
  await p.click('#close')
  await p.click('#info')
  await p.waitForSelector('#end')
  await p.keyboard.press('Escape')
  assert.equal(await p.isVisible('#panel'), false)
  await p.click('#settings')
  await p.click('#fullscreen')
  await p.waitForFunction(() => !!document.fullscreenElement)
  await p.click('#fullscreen')
  await p.waitForFunction(() => !document.fullscreenElement)
  await p.click('#close')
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
    await p.click('#panel summary')
    await p.click('#toggle')
    await p.waitForSelector('#pin', { state: 'hidden' })
    await p.click('#panel summary')
    await p.click('#toggle')
    await p.waitForSelector('#roomLink:visible')
    await p.click('#close')
    await p.click('#pin')
    await p.waitForSelector('#roomLink:visible')
    await p.click('#close')
    await p.click('#settings')
    await p.click('#dialogQR')
    await p.click('#other')
  }
  await p.waitForSelector('#code:visible')
  const first = await p.inputValue('#output')
  await p.click('#refresh')
  await p.waitForSelector('#code:visible')
  assert.ok(first !== (await p.inputValue('#output')))
  if (!(await p.isVisible('#copy'))) await p.click('#manual summary')
  await p.click('#copy')
  await p.waitForSelector('#toast:visible')
  await p.fill('#input', 'invalid')
  await p.click('#accept')
  assert.equal(await p.isVisible('#panel'), true)
  await p.click('#close')
  await p.click('#try')
  await p.waitForFunction(() => !document.querySelector('audio').paused)
  await p.click('#seek')
  await p.waitForFunction(() => document.querySelector('audio').currentTime > 10)
  await p.click('#settings')
  await p.click('#volume')
  assert.ok(await p.evaluate(() => document.querySelector('audio').volume < 0.7))
  await p.click('#early')
  assert.match(await p.textContent('#offset'), /提前/)
  await p.click('#reset')
  assert.equal(await p.textContent('#offset'), '原始时间')
  await p.click('#late')
  assert.match(await p.textContent('#offset'), /延后/)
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
