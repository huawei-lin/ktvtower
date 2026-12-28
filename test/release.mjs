import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

export const checkUpdate = (page) => page.evaluate(() => window.dispatchEvent(new Event('online')))

// Simulate a second deployment, using the actual built scripts and a distinct CSS marker.
export async function stageRelease(page, { interrupt = false, auto = false } = {}) {
  const current = JSON.parse(readFileSync('dist/version.json'))
  const version = 'ab'.repeat(10)
  const html = readFileSync('dist/index.html', 'utf8')
    .replace(current.version, version)
    .replace('</style>', ':root{--test-release:ready}</style>')
  let corrupt = interrupt
  await page.route('**/version.json', (r) => r.fulfill({ json: { ...current, version } }))
  await page.route('**/', (r) =>
    r.request().resourceType() === 'fetch'
      ? r.fulfill({ body: html, contentType: 'text/html' })
      : r.fallback()
  )
  let unblock
  const gate = new Promise((resolve) => {
    unblock = resolve
  })
  await page.route('**/live-' + version + '.js', async (r) => {
    await gate
    await r.fulfill({
      body: readFileSync('dist/live-' + current.version + '.js', 'utf8').replace(
        current.version,
        version
      ),
      contentType: 'text/javascript',
    })
  })
  if (interrupt) {
    const app = '**/' + Object.keys(current.files).find((name) => name.startsWith('app-'))
    await page.route(app, (r) =>
      corrupt ? r.fulfill({ body: 'partial', contentType: 'text/javascript' }) : r.fallback()
    )
    await Promise.all([page.waitForResponse(app), checkUpdate(page)])
    await page.waitForTimeout(200)
    assert.equal(await page.isVisible('#upgrade'), false)
    corrupt = false
  }
  await Promise.all([page.waitForRequest('**/live-' + version + '.js'), checkUpdate(page)])
  assert.equal(await page.isVisible('#upgrade'), false)
  unblock()
  if (auto) {
    await page.waitForFunction(
      () =>
        getComputedStyle(document.documentElement).getPropertyValue('--test-release') === 'ready'
    )
    assert.equal(await page.isVisible('#upgrade'), false)
    return
  }
  await page.waitForSelector('#upgrade:visible')
  assert.equal(await page.locator('#update button').count(), 1)
  assert.equal(await page.textContent('#upgrade'), '重新加载')
  await Promise.all([page.waitForResponse('**/version.json'), checkUpdate(page)])
  assert.equal(await page.isVisible('#upgrade'), true)
}

export async function applyRelease(page) {
  const doc = await page.evaluateHandle(() => document)
  await page.click('#upgrade')
  await page.waitForSelector('#update', { state: 'hidden' })
  assert.ok(await page.evaluate((prev) => prev === document, doc))
  assert.equal(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--test-release')
    ),
    'ready'
  )
  assert.equal(await page.isVisible('#panel'), false)
  await doc.dispose()
}
