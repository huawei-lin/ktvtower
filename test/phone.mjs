import assert from 'node:assert/strict'
export async function identify(page, name) {
  await page.waitForSelector('#name:visible')
  assert.equal(await page.inputValue('#name'), '')
  await page.fill('#name', name)
  await page.click('#save')
  assert.equal(await page.textContent('#nickname span'), name)
}
export async function mockArt(page) {
  await page.route(/^https:\/\/(i\.ytimg\.com|puui\.qpic\.cn)\//, (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"></svg>',
    })
  )
}
