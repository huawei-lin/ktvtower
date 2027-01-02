import { configFor } from './deployment-fixture.mjs'
import test from 'node:test'
import { routes, invitationUrl } from '../frontend/routes.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { providers } from '../shared/media.js'
import { phoneLimit } from '../shared/limits.js'
import { roomSettings } from '../frontend/room/settings.js'
import { homeCopy, renderHome } from '../frontend/home/copy.js'
import { assetHeaders, seoTags, robotsTxt, sitemapXml } from '../scripts/seo.mjs'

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
  assert.equal(homeCopy.zh.resumePhoneRoom, '恢复房间')
  assert.equal(homeCopy.en.resumePhoneRoom, 'Resume room')
  assert.doesNotMatch(homeCopy.zh.resumePhoneRoom + homeCopy.en.resumePhoneRoom, /->|→/)
})

test('GitHub opens in English while the website opens in Chinese', () => {
  const en = readFileSync('README.md', 'utf8')
  const zh = readFileSync('README.zh.md', 'utf8')
  assert.match(en, /^## Quick Start$/m)
  assert.match(zh, /^## 开始唱歌$/m)
  assert.equal(homeCopy.zh.path, '/')
  assert.equal(homeCopy.en.path, '/en')
})

test('production config and docs omit workers.dev backup address and link bilingual READMEs', () => {
  const prod = configFor('production')
  assert.equal(prod.workers_dev, false)
  const shell = readFileSync('frontend/index.html', 'utf8')
  assert.doesNotMatch(shell, /workers\.dev/)
  const zhReadme = readFileSync('README.zh.md', 'utf8')
  const enReadme = readFileSync('README.md', 'utf8')
  const homeCopySrc = readFileSync('frontend/home/copy.js', 'utf8')
  assert.doesNotMatch(
    zhReadme,
    /备用地址|workers\.dev|双向扫码|LX Music|关闭房间记忆|仅限局域网|试唱/
  )
  assert.doesNotMatch(enReadme, /backup|workers\.dev|two-way|LX Music|room memory|LAN-only/i)
  assert.doesNotMatch(homeCopySrc, /关闭房间记忆|Turning off room memory|双向扫码|LX Music/i)
  assert.match(zhReadme, /\[English\]\(README\.md\)/)
  assert.match(enReadme, /\[中文\]\(README\.zh\.md\)/)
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
        /1 小时.*昵称.*当前标签页/,
        /关键词.*不关联.*24 小时.*6 小时/,
        /统计.*时长.*限流.*不含房间号、昵称、歌名、搜索词或邀请链接.*Cloudflare.*IP.*LRCLIB/,
        /选填.*开发者邮箱.*邀请链接/,
      ],
    ],
    [
      'en',
      ['No install', 'No sign-up', 'One-click karaoke'],
      'Zero Room Data Retention · Privacy',
      [
        /encrypted.*nicknames.*queues.*reactions/,
        /1 hour.*nickname.*current tab/,
        /keyword.*without linking.*24 hours.*6 hours/,
        /durations for connections.*exclude.*song titles, queries and invitations.*Cloudflare.*IP.*LRCLIB/,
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

test('both source guides and FAQs match the providers selectable on the screen', () => {
  const controls = [
    ...roomSettings(true).matchAll(
      />([^<>]+)<input type="checkbox" id="source[A-Z]+" value="(\w+)"/g
    ),
  ]
  const names = new Map(controls.map(([, name, id]) => [id, name.trim()]))
  assert.deepEqual([...names.keys()].sort(), [...providers].sort())
  for (const [file, heading, faq] of [
    ['README.zh.md', '音乐来源', homeCopy.zh.faq],
    ['README.md', 'Music Sources', homeCopy.en.faq],
  ]) {
    const readme = readFileSync(file, 'utf8')
    const sources = readme.split('## ' + heading + '\n')[1].split('\n## ')[0]
    const listed = [...sources.matchAll(/^- \*\*([^*]+)\*\*/gm)].map(([, label]) =>
      label.split(/[（(]/)[0].trim()
    )
    assert.deepEqual(listed.sort(), [...names.values()].sort(), file)
    const answer = faq
      .find((item) => /音乐平台|music platforms/i.test(item.summary))
      .paragraphs.join(' ')
    for (const name of names.values()) assert.ok(answer.includes(name), name)
    assert.doesNotMatch(sources + answer, /QQ\s*(?:音乐|Music)|腾讯视频|v\.qq\.com/i)
    assert.match(readme, /WebSocket/)
    assert.doesNotMatch(readme, /WebRTC/i)
    assert.match(readme, /y\.gtimg\.cn/)
  }
})

test('license metadata and bilingual docs stay aligned on AGPL-3.0', () => {
  const license = readFileSync('LICENSE', 'utf8')
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
  const zhReadme = readFileSync('README.zh.md', 'utf8')
  const enReadme = readFileSync('README.md', 'utf8')
  assert.match(license, /GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3, 19 November 2007/)
  assert.equal(pkg.license, 'AGPL-3.0-only')
  assert.equal(lock.packages[''].license, 'AGPL-3.0-only')
  assert.match(zhReadme, /AGPL-3\.0 许可/)
  assert.match(enReadme, /AGPL-3\.0 License/)
  assert.doesNotMatch(zhReadme, /MIT 许可/)
  assert.doesNotMatch(enReadme, /MIT License/)
})

test('both languages identify one KTV Tower website and keep the localized application metadata', () => {
  const site = { hostname: 'sing.example.org' }
  const root = 'https://sing.example.org/'
  for (const lang of ['zh', 'en']) {
    const copy = homeCopy[lang]
    const tags = seoTags({ lang, copy, site })
    const entities = [
      ...tags.matchAll(/<script type="application\/ld\+json">([^]*?)<\/script>/g),
    ].map(([, json]) => JSON.parse(json))
    const websites = entities.filter((entry) => entry['@type'] === 'WebSite')
    assert.equal(websites.length, 1)
    assert.equal(websites[0]['@context'], 'https://schema.org')
    assert.equal(websites[0].name, 'KTV Tower')
    assert.equal(websites[0].url, root)
    const app = entities.find((entry) => entry['@type'] === 'WebApplication')
    assert.equal(app.name, websites[0].name)
    assert.equal(app.url, new URL(copy.path, root).href)
    assert.equal(app.inLanguage, copy.htmlLang)
    assert.equal(app.description, copy.description)
    assert.ok(tags.includes('property="og:site_name" content="KTV Tower"'))
    for (const key of ['title', 'description']) {
      assert.ok(tags.includes(`property="og:${key}" content="${copy[key]}"`))
      assert.ok(tags.includes(`name="twitter:${key}" content="${copy[key]}"`))
    }
    assert.ok(
      copy.description.includes(lang === 'zh' ? `${phoneLimit} 部手机` : `${phoneLimit} phones`)
    )
    assert.doesNotMatch(seoTags({ lang, copy }), /application\/ld\+json/)
  }
})

test('SEO metadata indexes production homepages, hides room routes and blocks test-site indexing', () => {
  assert.match(homeCopy.en.title, /Karaoke/i)
  assert.match(homeCopy.en.description, /karaoke/i)
  assert.match(homeCopy.zh.title, /KTV/)
  const prod = {
    hostname: 'ktvtower.example.org',
    config: { vars: { FEEDBACK_TEST: '0' } },
  }
  const stage = {
    hostname: 'test.ktvtower.example.org',
    config: { vars: { FEEDBACK_TEST: '1' } },
  }
  const zhProd = seoTags({ lang: 'zh', copy: homeCopy.zh, site: prod, indexable: true })
  const enProd = seoTags({ lang: 'en', copy: homeCopy.en, site: prod, indexable: true })
  assert.match(zhProd, /rel="canonical" href="https:\/\/ktvtower\.example\.org\/"/)
  assert.match(enProd, /rel="canonical" href="https:\/\/ktvtower\.example\.org\/en"/)
  assert.match(zhProd, /hreflang="zh-CN" href="https:\/\/ktvtower\.example\.org\/"/)
  assert.match(zhProd, /hreflang="en" href="https:\/\/ktvtower\.example\.org\/en"/)
  assert.match(zhProd, /property="og:image" content="https:\/\/ktvtower\.example\.org\/og-zh\.png"/)
  assert.match(enProd, /property="og:image" content="https:\/\/ktvtower\.example\.org\/og-en\.png"/)
  assert.match(enProd, /application\/ld\+json.*"@type":"WebApplication"/)
  assert.equal(
    seoTags({ lang: 'zh', copy: homeCopy.zh, site: prod, indexable: false }),
    '<meta name="robots" content="noindex, nofollow" />'
  )
  assert.equal(
    seoTags({ lang: 'zh', copy: homeCopy.zh, site: stage, indexable: true }),
    '<meta name="robots" content="noindex, nofollow" />'
  )
  assert.match(robotsTxt(prod), /Disallow: \/screen\nDisallow: \/remote/)
  assert.match(robotsTxt(prod), /Sitemap: https:\/\/ktvtower\.example\.org\/sitemap\.xml/)
  const headers = readFileSync('public/_headers', 'utf8')
  assert.equal(assetHeaders(headers), headers)
  assert.equal(assetHeaders(headers, prod), headers)
  assert.doesNotMatch(headers, /noindex/i)
  assert.match(assetHeaders(headers, stage), /^\/\*\n  X-Robots-Tag: noindex, nofollow\n/)
  assert.match(assetHeaders(headers, stage), /Referrer-Policy: no-referrer/)
  // Crawlers must be able to fetch the pages to observe noindex.
  assert.equal(robotsTxt(stage), 'User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /pair/\n')
  for (const lang of ['zh', 'en']) {
    for (const indexable of [true, false]) {
      assert.equal(
        seoTags({ lang, copy: homeCopy[lang], site: stage, indexable }),
        '<meta name="robots" content="noindex, nofollow" />'
      )
    }
  }
  assert.match(sitemapXml(prod), /<loc>https:\/\/ktvtower\.example\.org\/<\/loc>/)
  assert.match(sitemapXml(prod), /<loc>https:\/\/ktvtower\.example\.org\/en<\/loc>/)
  assert.equal(sitemapXml(stage), null)
  assert.equal(sitemapXml(null), null)
})
