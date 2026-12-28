import test from 'node:test'
import { routes, invitationUrl } from '../frontend/routes.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { homeCopy, renderHome } from '../frontend/home/copy.js'

test('bilingual homepage copy renders cleanly without missing tokens', () => {
  const template = readFileSync('frontend/home/index.html', 'utf8')
  const zh = renderHome(template, 'zh')
  const en = renderHome(template, 'en')
  assert.doesNotMatch(zh, /\{\{.*?\}\}/)
  assert.doesNotMatch(en, /\{\{.*?\}\}/)
  assert.equal(homeCopy.zh.path, '/')
  assert.equal(homeCopy.en.path, '/en')
  assert.equal(homeCopy.zh.langHref, '/en')
  assert.equal(homeCopy.en.langHref, '/')
  assert.equal(homeCopy.zh.guideSteps.length, homeCopy.en.guideSteps.length)
  assert.equal(homeCopy.zh.faq.length, homeCopy.en.faq.length)
  homeCopy.zh.faq.forEach((item, i) => {
    assert.equal(item.paragraphs.length, homeCopy.en.faq[i].paragraphs.length)
  })
  assert.match(zh, /id="langSwitch" href="\/en"/)
  assert.match(en, /id="langSwitch" href="\/"/)
})

test('production config and docs omit workers.dev backup address and link bilingual READMEs', () => {
  const prod = JSON.parse(readFileSync('wrangler.production.jsonc', 'utf8'))
  assert.equal(prod.workers_dev, false)
  const shell = readFileSync('frontend/index.html', 'utf8')
  assert.doesNotMatch(shell, /workers\.dev/)
  const zhReadme = readFileSync('README.md', 'utf8')
  const enReadme = readFileSync('README.en.md', 'utf8')
  const homeCopySrc = readFileSync('frontend/home/copy.js', 'utf8')
  assert.doesNotMatch(
    zhReadme,
    /备用地址|workers\.dev|双向扫码|LX Music|关闭房间记忆|仅限局域网|试唱/
  )
  assert.doesNotMatch(enReadme, /backup|workers\.dev|two-way|LX Music|room memory|LAN-only/i)
  assert.doesNotMatch(homeCopySrc, /关闭房间记忆|Turning off room memory|双向扫码|LX Music/i)
  assert.match(zhReadme, /\[English\]\(README\.en\.md\)/)
  assert.match(enReadme, /\[中文\]\(README\.md\)/)
  assert.doesNotMatch(zhReadme, /\[英文主页\]/)
  assert.doesNotMatch(enReadme, /\[中文主页\]/)
  assert.match(enReadme, /docs\/home-en\.png/)
  assert.match(enReadme, /docs\/phone-en\.png/)
})

test('room, language links and shared invitations stay on the serving origin', () => {
  for (const name of ['test', 'production']) {
    const config = JSON.parse(readFileSync('wrangler.' + name + '.jsonc', 'utf8'))
    const origin = 'https://' + config.routes[0].pattern
    for (const path of [...Object.values(routes), homeCopy.zh.langHref, homeCopy.en.langHref])
      assert.equal(new URL(path, origin).origin, origin)
    assert.equal(invitationUrl('sample.x', origin), origin + '/remote#r=sample.x')
    if (name === 'test') {
      assert.equal(config.main, 'backend/test-site.js')
      assert.deepEqual(config.assets.run_worker_first, Object.values(routes))
    } else assert.equal(config.assets.run_worker_first, undefined)
  }
})
