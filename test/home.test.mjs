import { configFor } from './deployment-fixture.mjs'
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
  const prod = configFor('production')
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
    const config = configFor(name)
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

test('homepage explains room retention and search caches in both languages', () => {
  const template = readFileSync('frontend/home/index.html', 'utf8')
  for (const [lang, features, link, sections] of [
    [
      'zh',
      ['免安装', '免注册', '一键开唱'],
      '房间数据零留存 · 隐私说明',
      [
        /加密.*昵称.*歌单.*互动/,
        /72 小时.*昵称.*当前标签页/,
        /关键词.*不关联.*24 小时.*6 小时/,
        /统计.*限流.*不含房间号、昵称、搜索词或邀请链接.*Cloudflare.*IP.*LRCLIB/,
        /选填.*开发者邮箱.*邀请链接/,
      ],
    ],
    [
      'en',
      ['No install', 'No sign-up', 'One-click karaoke'],
      'Zero Room Data Retention · Privacy',
      [
        /encrypted.*nicknames.*queues.*reactions/,
        /72 hours.*nickname.*current tab/,
        /keyword.*without linking.*24 hours.*6 hours/,
        /count connections.*exclude.*queries and invitations.*Cloudflare.*IP.*LRCLIB/,
        /choose.*nickname.*invite link/,
      ],
    ],
  ]) {
    const html = renderHome(template, lang)
    assert.deepEqual(homeCopy[lang].eyebrow, features)
    assert.ok(html.includes(link))
    const privacy = html.split('<details id="privacy">')[1].split('</details>')[0]
    const parts = [...privacy.matchAll(/<h3>([^<]+)<\/h3>\s*<p>([^<]+)<\/p>/g)]
    assert.equal(parts.length, sections.length)
    parts.forEach(([, , text], i) => assert.match(text, sections[i]))
  }
})

test('both shell languages render metadata and update controls directly from copy', () => {
  const template = readFileSync('frontend/index.html', 'utf8')
  for (const [lang, copy] of Object.entries(homeCopy)) {
    const html = renderHome(template, lang)
    assert.doesNotMatch(html, /\{\{.*?\}\}/)
    assert.ok(html.includes(`<html lang="${copy.htmlLang}">`))
    assert.ok(html.includes(`content="${copy.description}"`))
    assert.ok(html.includes(`<title>${copy.title}</title>`))
    assert.ok(html.includes(`<span>${copy.updateReady}</span>`))
    assert.ok(html.includes(`title="${copy.reloadTitle}">${copy.reload}</button>`))
  }
})
