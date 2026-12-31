import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

export const checkUpdate = (page) => page.evaluate(() => window.dispatchEvent(new Event('online')))

// An older poll may still be in flight. The client coalesces overlapping checks.
// Stop waking it as soon as the new manifest is requested, before asset validation.
async function requestManifest(page, respond, options) {
  const requested = Promise.withResolvers()
  let seen = false
  await page.route(
    '**/version.json',
    (route) => {
      seen = true
      requested.resolve()
      return respond(route)
    },
    options
  )
  for (let attempt = 0; !seen && attempt < 30; attempt++) {
    await checkUpdate(page)
    await Promise.race([requested.promise, delay(100)])
  }
  assert.ok(seen, 'the browser requested the staged manifest')
}

export async function stageDuringPoll(page) {
  const previous = Promise.withResolvers()
  await requestManifest(
    page,
    async (route) => {
      await previous.promise
      await route.continue()
    },
    { times: 1 }
  )
  await Promise.all([stageRelease(page, { auto: true }), delay(300).then(previous.resolve)])
}

// Simulate a second deployment, using the actual built scripts and a distinct CSS marker.
export async function stageRelease(page, { interrupt = false, auto = false } = {}) {
  const current = JSON.parse(readFileSync('dist/version.json'))
  const version = 'ab'.repeat(10)
  const html = readFileSync('dist/index.html', 'utf8')
    .replace(current.version, version)
    .replace('</style>', ':root{--test-release:ready}</style>')
  let corrupt = interrupt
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
  const app = '**/' + Object.keys(current.files).find((name) => name.startsWith('app-'))
  if (interrupt) {
    await page.route(app, (r) =>
      corrupt ? r.fulfill({ body: 'partial', contentType: 'text/javascript' }) : r.fallback()
    )
  }
  // Install the routes and observers before making the release discoverable.
  const live = page.waitForRequest('**/live-' + version + '.js')
  const partial = interrupt && page.waitForResponse(app)
  await requestManifest(page, (r) => r.fulfill({ json: { ...current, version } }))
  if (interrupt) {
    await partial
    await page.waitForTimeout(200)
    assert.equal(await page.isVisible('#upgrade'), false)
    corrupt = false
    await checkUpdate(page)
  }
  await live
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
