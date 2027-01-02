import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { mockCatalog } from './silence.mjs'
import { identify, mockArt } from './phone.mjs'

const url = process.env.TEST_SITE || 'https://127.0.0.1:8848/'
const ignoreHTTPSErrors = new URL(url).hostname === '127.0.0.1'
const profile = await mkdtemp(join(tmpdir(), 'ktvtower-guest-'))
const browser = await chromium.launch()
const host = await browser.newPage({ ignoreHTTPSErrors })
await mockCatalog(host)
await mockArt(host)
host.setDefaultTimeout(18000)
let context
async function openPhone(invitation) {
  context ||= await chromium.launchPersistentContext(profile, {
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(18000)
  await mockCatalog(page)
  await mockArt(page)
  await page.goto(invitation)
  return page
}
async function create() {
  await host.click('#createRoom')
  await host.waitForSelector('#pinCode:visible')
  const image = await host.locator('#pinCode').evaluate((c) => c.toDataURL().split(',')[1])
  const { data, width, height } = PNG.sync.read(Buffer.from(image, 'base64'))
  return jsQR(data, width, height).data
}
async function end() {
  await host.mouse.move(180, 80)
  await host.click('#settings')
  await host.click('#end')
  await host.click('#returnHome')
  await host.waitForSelector('#createRoom')
}
try {
  await host.goto(url)
  const invite = await create()
  const first = await openPhone(invite)
  await identify(first, '初次加入')
  await first.click('#nickname')
  await first.fill('#name', '修改后')
  await first.click('#save')
  await first.locator('#nickname span').filter({ hasText: '修改后' }).waitFor()
  await host.click('#settings')
  await host.click('#manage')
  await host.getByRole('button', { name: /设为管理员 修改后/ }).click()
  await host.click('#close')
  await first.click('#pending')
  await first.waitForSelector('#phoneManage')
  await context.close()
  context = undefined
  await host.waitForFunction(() => !document.querySelector('#presence').textContent)
  const reopened = await openPhone(invite)
  await reopened.locator('#nickname span').filter({ hasText: '修改后' }).waitFor()
  assert.ok(await reopened.isHidden('#name'))
  await reopened.tap('#pending')
  assert.equal(await reopened.locator('#phoneManage').count(), 0)
  const takenOver = await openPhone(invite)
  await takenOver.locator('#nickname span').filter({ hasText: '修改后' }).waitFor()
  assert.ok(await takenOver.isHidden('#name'))
  await reopened.getByText('已在另一个页面连接').waitFor()
  await takenOver.tap('#pending')
  assert.equal(await takenOver.locator('#phoneManage').count(), 0)
  // Another device/browser using the same nickname is still rejected as a duplicate.
  const otherCtx = await browser.newContext({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors,
  })
  const duplicate = await otherCtx.newPage()
  duplicate.setDefaultTimeout(18000)
  await mockCatalog(duplicate)
  await mockArt(duplicate)
  await duplicate.goto(invite)
  await duplicate.waitForSelector('#name')
  await duplicate.fill('#name', '修改后')
  await duplicate.click('#save')
  await duplicate.getByText('昵称已被使用，请更换昵称').waitFor()
  assert.equal(await duplicate.inputValue('#name'), '修改后')
  assert.equal(await takenOver.textContent('#presence'), '已连接')
  await otherCtx.close()
  await end()
  await takenOver.getByText('房间已结束').waitFor()
  const next = await openPhone(await create())
  await next.locator('#nickname span').filter({ hasText: '修改后' }).waitFor()
  assert.deepEqual(await next.evaluate(() => ({ ...localStorage })), {
    'ktvtower.nickname.v1': '修改后',
  })
  assert.ok(await next.isHidden('#name'))
  console.log(
    'Passed: browser exit and relaunch, rename, duplicate protection, separate rooms and no administrator transfer'
  )
} finally {
  await context?.close()
  if (await host.isVisible('#settings')) await end()
  await browser.close()
  await rm(profile, { recursive: true, force: true })
}
