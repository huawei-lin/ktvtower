import { checkPlaybackLayout } from './viewports.mjs'
import assert from 'node:assert/strict'
import { openPlayer } from './phone.mjs'

export async function checkDanmaku(host, connect, phone, second, other) {
  const third = await connect('互动丙')
  await Promise.all([openPlayer(phone), openPlayer(third)])
  const phones = [phone, second, third]
  const input = phone.locator('#commentText')
  const send = phone.locator('#sendComment')
  await input.fill('   ')
  assert.ok(await send.isDisabled())
  await input.fill('🌹'.repeat(31))
  assert.ok(await send.isDisabled())
  await input.fill('🌹'.repeat(30))
  assert.ok(await send.isEnabled())
  await input.fill('再来一首！')
  await phone.tap('#reactions [data-action=flower]')
  assert.equal(await input.inputValue(), '再来一首！🌹')
  assert.equal(await phone.textContent('#commentCount'), '6 / 30')
  assert.equal(await host.locator('#audience, #danmaku').count(), 0)
  await second.fill('#commentText', '<b>合唱</b>🔥')
  await third.fill('#commentText', '太稳了👏')
  await Promise.all([send.tap(), second.press('#commentText', 'Enter')])
  const items = host.locator('#danmaku > div')
  await items.nth(1).waitFor()
  await third.tap('#sendComment')
  await third.getByText('已排队，等待上屏').waitFor()
  assert.ok(await third.isDisabled('#sendComment'))
  assert.equal(await items.count(), 2)
  const x = (item) => item.evaluate((el) => el.getBoundingClientRect().left)
  const start = await x(items.first())
  await host.waitForTimeout(200)
  assert.ok((await x(items.first())) < start - 8)
  assert.equal(await host.locator('#danmaku b').count(), 0)
  assert.deepEqual(
    (await items.allTextContents()).sort(),
    ['互动甲再来一首！🌹', '互动乙<b>合唱</b>🔥'].sort()
  )
  await third.fill('#commentText', '下一条')
  await items.nth(2).waitFor()
  await third.getByText(/已上屏/).waitFor()
  assert.equal(await third.inputValue('#commentText'), '下一条')
  const rects = await items.evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect().toJSON())
  )
  assert.ok(rects[1].top > rects[0].bottom)
  assert.ok(rects[2].left > rects.find((r) => r.top === rects[2].top).right + 15)
  assert.equal(await other.locator('#danmaku').count(), 0)
  for (const p of [host, ...phones]) {
    assert.equal(
      await p.evaluate(() =>
        JSON.stringify([localStorage, sessionStorage]).includes('再来一首！🌹')
      ),
      false
    )
  }
  await host.screenshot({
    path: 'test-results/danmaku.png',
    mask: [host.locator('#pin,#roomNumber')],
  })
  await second.tap('#reactions button[data-action=heart]')
  await host.waitForSelector('#audience[data-kind=heart]')
  await host.mouse.move(200, 80)
  await host.click('#settings')
  await host.uncheck('#allowInteractions')
  for (const p of phones) {
    await p.getByText('房主已关闭互动').waitFor()
    assert.ok(await p.isVisible('#commentForm'))
    assert.ok(await p.isDisabled('#commentText'))
    assert.ok(await p.isDisabled('#sendComment'))
    assert.equal(await p.locator('#reactions button:visible:disabled').count(), 6)
    assert.equal(await p.inputValue('#commentText'), '')
  }
  assert.equal(await items.count(), 0)
  assert.equal(await host.locator('#audience').count(), 0)
  await checkPlaybackLayout(phone, 'host-disabled')
  await phone.locator('#panel').screenshot({
    path: 'test-results/interaction-off.png',
    mask: [phone.locator('#phoneRoom')],
    maskColor: '#503558',
  })
  await host.check('#allowInteractions')
  await host.click('#close')
  await phone.waitForSelector('#commentText:enabled')
  assert.equal(await third.inputValue('#commentText'), '')
  await host.waitForTimeout(3100)
  const sounds = await host.evaluate(() => window.effects.length)
  await input.tap()
  for (let i = 0; i < 3; i++) await phone.tap('#reactions [data-action=clap]')
  assert.equal(await input.inputValue(), '👏👏👏')
  await send.tap()
  await host.waitForSelector('#audience[data-kind=clap]')
  assert.equal(await host.locator('#audience span').count(), 40)
  assert.equal(await items.first().textContent(), '互动甲👏👏👏')
  await second.fill('#commentText', '👏'.repeat(6))
  await second.click('#sendComment')
  await second.getByText('已排队，等待上屏').waitFor()
  await second.getByText(/已上屏/).waitFor()
  assert.equal(await host.locator('#audience span').count(), 60)
  assert.equal(await items.last().textContent(), '互动乙' + '👏'.repeat(6))
  await host.waitForSelector('#audience', { state: 'detached' })
  assert.equal(await host.evaluate(() => window.effects.length), sounds + 2)
  await phone.fill('#commentText', '只在本曲')
  await phone.press('#commentText', 'Enter')
  await items.filter({ hasText: '只在本曲' }).waitFor()
  await host.mouse.move(200, 80)
  await host.click('#settings')
  await host.click('#localSkip')
  await host.waitForSelector('#danmaku', { state: 'detached' })
  await second.waitForSelector('#commentForm', { state: 'hidden' })
  await third.close()
  console.log(
    'Passed: mixed emoji comments, two scrolling lanes, spacing, toggle, track cleanup and isolation'
  )
}
