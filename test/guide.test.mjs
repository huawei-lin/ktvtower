import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { routes } from '../frontend/routes.js'
import { guideCopy, platforms } from '../frontend/guide/platforms.js'
import { renderGuide } from '../frontend/guide/render.js'
import { guideSeoTags, sitemapXml } from '../scripts/seo.mjs'
import { llmsTxt } from '../scripts/llms.mjs'
import { server } from '../scripts/serve.mjs'

test('music platform guide data is complete, bilingual, and backed by local screenshots', () => {
  const ids = platforms.map((p) => p.id)
  assert.deepEqual(ids, ['youtube', 'apple'])
  assert.deepEqual(
    platforms.filter((p) => p.inRoom).map((p) => p.id),
    ['youtube', 'apple']
  )
  assert.deepEqual(
    platforms.filter((p) => !p.inRoom).map((p) => p.id),
    []
  )
  for (const platform of platforms) {
    assert.ok(platform.links.length >= 1, platform.id)
    for (const [zhLabel, enLabel, href] of platform.links) {
      assert.ok(zhLabel && enLabel)
      assert.match(href, /^https:\/\//)
    }
    for (const lang of ['zh', 'en']) {
      const content = platform[lang]
      assert.ok(content.lead.length > 20, `${platform.id}.${lang}.lead`)
      assert.ok(content.steps.length >= 3, `${platform.id}.${lang}.steps`)
      assert.ok(content.trouble.length > 20, `${platform.id}.${lang}.trouble`)
      assert.ok(content.prompt.length > 40, `${platform.id}.${lang}.prompt`)
      for (const step of content.steps) {
        assert.ok(step.title && step.body)
        if (step.links) {
          assert.ok(step.links.length >= 1)
          for (const [label, href] of step.links) {
            assert.ok(label)
            assert.match(href, /^https:\/\//)
          }
        }
        if (step.image) {
          assert.ok(
            existsSync(join('frontend/guide/images', step.image)),
            'Missing guide image: ' + step.image
          )
          assert.ok(step.alt && step.caption)
        }
      }
    }
  }
})

test('static guide HTML renders full bilingual content without JavaScript and enforces strict CSP', () => {
  const css = readFileSync('frontend/guide/style.css', 'utf8')
  const prod = { hostname: 'ktvtower.example.org', config: { vars: { FEEDBACK_TEST: '0' } } }
  const stage = { hostname: 'test.ktvtower.example.org', config: { vars: { FEEDBACK_TEST: '1' } } }
  for (const lang of ['zh', 'en']) {
    const html = renderGuide({
      lang,
      brand: 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E',
      css,
      script: 'guide-abc123.js',
      seo: guideSeoTags({ lang, copy: guideCopy[lang], site: prod }),
    })
    assert.doesNotMatch(html, /\{\{.*?\}\}/)
    assert.match(html, new RegExp(`<html lang="${guideCopy[lang].htmlLang}">`))
    assert.match(html, /rel="alternate" type="text\/plain" href="\/llms\.txt"/)
    assert.match(html, /default-src 'none'; img-src 'self' data:/)
    assert.match(html, /<script type="module" src="\.\/guide-abc123\.js"><\/script>/)
    assert.match(html, /class="homeBar"/)
    assert.match(html, /console\.cloud\.google\.com\/projectcreate/)
    assert.match(html, /console\.cloud\.google\.com\/apis\/library\/youtube\.googleapis\.com/)
    assert.match(html, /console\.cloud\.google\.com\/apis\/credentials/)
    assert.match(html, /console\.cloud\.google\.com\/apis\/api\/youtube\.googleapis\.com\/quotas/)
    assert.doesNotMatch(html, /#r=/)
    for (const platform of platforms) {
      assert.ok(html.includes(`id="${platform.id}"`), platform.id)
      assert.ok(html.includes(`id="prompt-${platform.id}"`), platform.id)
      assert.ok(html.includes(`data-cmd="copyPrompt" data-platform="${platform.id}"`), platform.id)
      assert.ok(html.includes(platform[lang].steps[0].title), platform.id)
    }
    const stageSeo = guideSeoTags({ lang, copy: guideCopy[lang], site: stage })
    assert.equal(stageSeo, '<meta name="robots" content="noindex, nofollow" />')
  }
  const map = sitemapXml(prod)
  assert.match(map, /<loc>https:\/\/ktvtower\.example\.org\/music-guide<\/loc>/)
  assert.match(map, /<loc>https:\/\/ktvtower\.example\.org\/music-guide-en<\/loc>/)
  assert.equal(sitemapXml(stage), null)
})

test('llms.txt documents public routes, all platforms, interactive controls, and security boundaries', () => {
  const localDoc = llmsTxt()
  assert.match(localDoc, /\/music-guide#youtube/)
  assert.match(localDoc, /\/music-guide-en#apple/)
  assert.match(localDoc, /dialog#panel\[open\]/)
  assert.match(localDoc, /#createRoom/)
  assert.match(localDoc, /#commentText/)
  assert.match(localDoc, /human user|Human-in-the-Loop/)
  const prodDoc = llmsTxt({ hostname: 'sing.example.org' })
  assert.match(prodDoc, /https:\/\/sing\.example\.org\/music-guide#apple/)
  assert.match(prodDoc, /https:\/\/sing\.example\.org\/en/)
  assert.doesNotMatch(prodDoc, /#r=[A-Za-z0-9]/)
})

test('self-hosted server serves bilingual guide routes, redirects, llms.txt, and guide images', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ktv-guide-'))
  mkdirSync(join(dir, 'music'))
  mkdirSync(join(dir, 'effects'))
  mkdirSync(join(dir, 'guide'))
  writeFileSync(join(dir, 'music-guide.html'), '<!doctype html><title>zh</title>')
  writeFileSync(join(dir, 'music-guide-en.html'), '<!doctype html><title>en</title>')
  writeFileSync(join(dir, 'llms.txt'), '# KTV Tower\n')
  writeFileSync(join(dir, 'guide', 'sample.png'), Buffer.from([137, 80, 78, 71]))
  const app = server({ dir })
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    await new Promise((resolve) => app.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  })
  const base = `http://127.0.0.1:${app.address().port}`
  const zh = await fetch(base + routes.guide)
  assert.equal(zh.status, 200)
  assert.match(zh.headers.get('content-type'), /text\/html/)
  assert.match(await zh.text(), /<title>zh<\/title>/)
  const en = await fetch(base + routes.guideEnglish)
  assert.equal(en.status, 200)
  assert.match(await en.text(), /<title>en<\/title>/)
  const redir = await fetch(base + routes.guide + '/', { redirect: 'manual' })
  assert.equal(redir.status, 302)
  assert.equal(redir.headers.get('location'), routes.guide)
  const llms = await fetch(base + '/llms.txt')
  assert.equal(llms.status, 200)
  assert.match(llms.headers.get('content-type'), /text\/plain/)
  assert.match(await llms.text(), /# KTV Tower/)
  const img = await fetch(base + '/guide/sample.png')
  assert.equal(img.status, 200)
  assert.equal(img.headers.get('content-type'), 'image/png')
})
