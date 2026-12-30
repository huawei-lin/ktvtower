import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { observe } from './controls.mjs'
import { mockArt } from './phone.mjs'
import { mockCatalog } from './silence.mjs'
import { sizes } from './viewports.mjs'
import { hostCheckShell } from '../scripts/deployment.mjs'

import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, readFile, writeFile, cp, rm } from 'node:fs/promises'
import { server } from '../scripts/serve.mjs'

// Serve the opt-in shell over a real local connection. Intercepting the
// top-level navigation gives Chromium a different network address space.
const dir = await mkdtemp(join(tmpdir(), 'ktv-check-'))
await cp('dist', dir, { recursive: true })
for (const file of ['index.html', 'en.html', 'screen.html']) {
  const path = join(dir, file)
  await writeFile(path, hostCheckShell(await readFile(path, 'utf8'), true))
}
const srv = server({ dir }).listen(0, '127.0.0.1')
await once(srv, 'listening')
const url = 'http://127.0.0.1:' + srv.address().port + '/'
const browser = await chromium.launch()
const widget = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
const fixture = `window.turnstile={
  render(el,options) {
    window.challenge=options
    const frame = document.createElement('div')
    frame.style.cssText = 'color:white;background:#282828;min-width:300px;height:65px;display:grid;place-items:center'
    frame.textContent = 'Turnstile · Test'
    el.append(frame)
    return 'test'
  },
  remove(){ window.challenge=undefined }
}`
async function layout(p, language) {
  await p.waitForFunction(() => document.querySelector('#hostCheck')?.getAnimations().length === 0)
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height })
    const fits = await p.locator('#hostCheck').evaluate((dialog) => {
      const rect = dialog.getBoundingClientRect()
      return (
        rect.left >= 0 &&
        rect.right <= innerWidth &&
        dialog.scrollWidth <= dialog.clientWidth + 1 &&
        [...dialog.querySelectorAll('button:not([hidden])')].every((b) => {
          b.scrollIntoView({ block: 'center', behavior: 'instant' })
          const r = b.getBoundingClientRect()
          return (
            r.width >= 44 &&
            r.height >= 44 &&
            b.scrollWidth <= b.clientWidth + 1 &&
            b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
          )
        })
      )
    })
    assert.ok(fits, language + ' host dialog ' + width + 'x' + height)
    if (width === 320)
      await p.locator('#hostCheck').screenshot({ path: 'test-results/check-' + language + '.png' })
  }
  await p.setViewportSize({ width: 1280, height: 720 })
}
try {
  for (const lang of ['zh', 'en']) {
    const p = await browser.newPage()
    await observe(p)
    await mockArt(p)
    await mockCatalog(p)
    p.setDefaultTimeout(7000)
    const home = url + (lang === 'en' ? 'en' : '')
    let checks = 0,
      scripts = 0,
      sockets = 0,
      mode = 'challenge'
    p.on('websocket', () => sockets++)
    await p.route(widget, (route) => {
      scripts++
      return mode === 'offline'
        ? route.abort()
        : route.fulfill({ body: fixture, contentType: 'text/javascript' })
    })
    await p.route('**/api/host-access', (route) => {
      const req = route.request()
      const data = req.postDataJSON()
      assert.equal(req.method(), 'POST')
      assert.deepEqual(Object.keys(data).sort(), ['renew', 'room', 'token'])
      assert.ok(/^[a-f0-9]{32}$/.test(data.room))
      checks++
      if (mode === 'busy') return route.fulfill({ status: 429, headers: { 'Retry-After': '121' } })
      if (mode === 'allow' || data.token === 'pass')
        return route.fulfill({ json: { allowed: true } })
      return route.fulfill({ status: 403, json: { sitekey: 'fixture', binding: 'test' } })
    })
    await p.goto(home)
    assert.equal(scripts, 0)
    assert.equal(checks, 0)
    mode = 'busy'
    await p.click('#createRoom')
    await p.locator('#checkHint').filter({ hasText: '3' }).waitFor()
    await layout(p, lang + '-busy')
    await p.click('#cancelCheck')
    assert.equal(scripts, 0)
    mode = 'offline'
    await p.click('#createRoom')
    await p.waitForSelector('#retryCheck:visible')
    await layout(p, lang + '-error')
    mode = 'challenge'
    await p.click('#retryCheck')
    await p.waitForFunction(() => !!window.challenge)
    assert.equal(await p.evaluate(() => window.challenge.action), 'create_room')
    assert.equal(await p.evaluate(() => window.challenge.language), lang === 'en' ? 'en' : 'zh-cn')
    await layout(p, lang + '-challenge')
    await p.evaluate(() => {
      window.stale = window.challenge.callback
    })
    await p.keyboard.press('Escape')
    await p.waitForSelector('#hostCheck', { state: 'detached' })
    await p.evaluate(() => window.stale('pass'))
    assert.equal(sockets, 0)
    assert.ok(await p.evaluate(() => !localStorage.getItem('ktvtower.host.v1')))
    await p.click('#createRoom')
    await p.waitForFunction(() => !!window.challenge)
    await p.evaluate(() => window.challenge['expired-callback']())
    await p.click('#retryCheck')
    await p.waitForFunction(() => !!window.challenge)
    const before = checks
    await p.evaluate(() => {
      const send = window.challenge.callback
      send('pass')
      send('pass')
    })
    await p.waitForSelector('#pinCode:visible')
    assert.equal(checks, before + 1)
    assert.equal(sockets, 1)
    assert.equal(scripts, 2)
    await p.click('#pin')
    await p.locator('#panel summary').click()
    await p.evaluate(() => {
      window.previousRoom = JSON.parse(localStorage.getItem('ktvtower.host.v1')).token
    })
    await p.click('#rotate')
    await p.waitForFunction(() => !!window.challenge)
    await p.click('#cancelCheck')
    assert.ok(
      await p.evaluate(
        () => window.previousRoom === JSON.parse(localStorage.getItem('ktvtower.host.v1')).token
      )
    )
    assert.equal(sockets, 1)
    mode = 'allow'
    await p.click('#rotate')
    await p.waitForFunction(
      () => window.previousRoom !== JSON.parse(localStorage.getItem('ktvtower.host.v1')).token
    )
    await p.waitForSelector('#roomLink:visible')
    await p.click('#close')
    await p.click('#settings')
    await p.evaluate(() => {
      window.previousRoom = JSON.parse(localStorage.getItem('ktvtower.host.v1')).token
    })
    mode = 'challenge'
    await p.click('#settingsRotate')
    await p.click('#confirmRotate')
    await p.waitForFunction(() => !!window.challenge)
    await p.click('#cancelCheck')
    await p.waitForSelector('#settingsRotate:visible')
    assert.ok(
      await p.evaluate(
        () => window.previousRoom === JSON.parse(localStorage.getItem('ktvtower.host.v1')).token
      )
    )
    await p.click('#settingsRotate')
    const prior = checks
    await p.evaluate(() => {
      document.getElementById('confirmRotate').click()
      document.getElementById('confirmRotate').click()
    })
    await p.waitForFunction(() => !!window.challenge)
    assert.equal(checks, prior + 1)
    await p.evaluate(() => window.challenge.callback('pass'))
    await p.waitForFunction(
      () => window.previousRoom !== JSON.parse(localStorage.getItem('ktvtower.host.v1')).token
    )
    assert.equal(checks, prior + 2)
    await p.waitForSelector('#settingsRotate:visible')
    await p.waitForSelector('#pinCode:visible')
    await p.click('#end')
    await p.click('#returnHome')
    await p.waitForSelector('#createRoom:visible')
    assert.equal(scripts, 2)
    await p.close()
  }
  console.log(
    'Passed: opt-in host checks, limits, retry, cancel, expiry, stale callbacks, rotation, two languages and ten sizes'
  )
} finally {
  await browser.close()
  srv.close()
  await rm(dir, { recursive: true, force: true })
}
