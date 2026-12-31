import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { build } from 'esbuild'
import { mkdir, readFile, writeFile, cp, rm } from 'node:fs/promises'
import { japaneseDictionary } from './japanese.mjs'
import { deployment, hostCheckShell } from './deployment.mjs'
import { assetHeaders, seoTags, guideSeoTags, robotsTxt, sitemapXml } from './seo.mjs'
import { llmsTxt } from './llms.mjs'
import { routes } from '../frontend/routes.js'
import { homeCopy, renderHome } from '../frontend/home/copy.js'
import { guideCopy } from '../frontend/guide/platforms.js'
import { renderGuide } from '../frontend/guide/render.js'

const bundle = async (entry, define = {}) =>
  (
    await build({
      entryPoints: [entry],
      define,
      bundle: true,
      write: false,
      minify: true,
      platform: 'browser',
      target: 'es2022',
      legalComments: 'inline',
    })
  ).outputFiles[0].text

const site = deployment(process.env)
const worker = await bundle('backend/room/worker.js')
const catalog = JSON.parse(await readFile('frontend/room/songbook.json', 'utf8'))
const pickSamples = (titles) =>
  titles.map((title) => {
    const group = catalog.find((g) =>
      g.songs.some(([name, id]) => name === title && id.startsWith('yt:'))
    )
    const [, id] = group.songs.find(([name, id]) => name === title && id.startsWith('yt:'))
    return { id, title, artist: group.artist }
  })
const samples = {
  zh: pickSamples(['告白气球', '光年之外', '江南', '遇见']),
  en: pickSamples(['Shape of You', 'Hello', 'Blank Space', 'Yellow']),
}
const client = await build({
  entryPoints: ['frontend/main.js'],
  charset: 'utf8',
  define: {
    JAPANESE_READINGS: JSON.stringify(japaneseDictionary()),
    ROOM_WORKER: JSON.stringify(worker),
    PREVIEW_SONGS: JSON.stringify(samples),
  },
  bundle: true,
  splitting: true,
  metafile: true,
  format: 'esm',
  outdir: 'dist',
  entryNames: '[name]-[hash]',
  chunkNames: '[name]-[hash]',
  minify: true,
  platform: 'browser',
  target: 'es2022',
  legalComments: 'inline',
  write: false,
})
const modules = new Map(client.outputFiles.map((file) => [basename(file.path), file.contents]))
const named = (prefix) => {
  const name = [...modules.keys()].find((name) => name.startsWith(prefix + '-'))
  if (!name) throw Error('Missing module ' + prefix)
  return name
}
const main = named('main')
// Previously opened pages and their release checks still request the original
// filenames. New pages and every import in their graph use immutable names.
modules.set('main.js', 'import "./' + main + '"')
modules.set('app.js', 'export * from "./' + named('app') + '"')
modules.set('chunk.js', modules.get(named('chunk')))
const brand =
  'data:image/svg+xml,' + encodeURIComponent((await readFile('frontend/brand.svg', 'utf8')).trim())
const inlinePng = async (path) =>
  'data:image/png;base64,' + (await readFile(path)).toString('base64')
const readTemplate = async (path) => (await readFile(path, 'utf8')).replace('./brand.svg', brand)
const homeTemplate = (await readTemplate('frontend/home/index.html'))
  .replace('./youtube.png', await inlinePng('frontend/home/youtube.png'))
  .replace('./apple-music.png', await inlinePng('frontend/home/apple-music.png'))
  .replace('./spotify.png', await inlinePng('frontend/home/spotify.png'))
const stage = await readFile('frontend/room/stage.html', 'utf8')
const template = await readTemplate('frontend/index.html')
const shell = hostCheckShell(
  site
    ? template.replace("connect-src 'self'", "connect-src 'self' wss://" + site.hostname)
    : template,
  site?.config.vars.KTV_TURNSTILE === '1'
)
const css =
  (await readFile('frontend/style.css', 'utf8')) +
  '\n' +
  (await readFile('frontend/home/style.css', 'utf8'))

// The live module can replace styles, search data and presentation code.
// Changes to any other client input, the room worker or markup need a new document.
const hotInputs = new Set([
  'frontend/room/presentation.js',
  'frontend/room/search.js',
  'frontend/room/songbook.json',
])
const runtimeHash = createHash('sha256')
  .update(shell)
  .update(stage)
  .update(homeTemplate)
  .update(worker)
  .update(JSON.stringify(samples))
for (const input of Object.keys(client.metafile.inputs).sort()) {
  if (!input.startsWith('<define:') && !hotInputs.has(input))
    runtimeHash.update(input).update(await readFile(input))
}
const runtime = runtimeHash.digest('hex').slice(0, 20)

function buildPage(lang, indexable = true) {
  return renderHome(
    shell.replace('<!--HOME-->', () => homeTemplate),
    lang
  )
    .replace('<!--SEO-->', () =>
      seoTags({ lang, copy: homeCopy[lang] || homeCopy.zh, site, indexable })
    )
    .replace('./main.js', './' + main)
    .replace('<!--ROOM-->', () => stage)
    .replace('/*STYLE*/', () => css)
}

const zhPage = buildPage('zh')
const enPage = buildPage('en')
const roomPage = buildPage('zh', false)
const hash = createHash('sha256').update(zhPage).update(enPage).update(runtime)
for (const file of client.outputFiles) hash.update(file.contents)
const live = (
  await build({
    entryPoints: ['frontend/room/presentation.js'],
    bundle: true,
    format: 'esm',
    minify: true,
    target: 'es2022',
    write: false,
  })
).outputFiles[0].contents
hash.update(live)
const version = hash.digest('hex').slice(0, 20)
await mkdir('dist', { recursive: true })
const files = {}
for (const [name, bytes] of modules) {
  await writeFile('dist/' + name, bytes)
  files[name] = createHash('sha256').update(bytes).digest('hex')
}
await writeFile(
  'dist/live-' + version + '.js',
  'export const release = "' + version + '";\n' + new TextDecoder().decode(live)
)
const ownLicense = [
  'KTV Tower',
  'Copyright (c) 2026 Huawei Lin',
  'Licensed under the GNU Affero General Public License v3.0 (AGPL-3.0-only).',
  'Full license text: /LICENSE.txt',
  'Source code: https://github.com/huawei-lin/ktvtower',
].join('\n')
const licenses = [
  'lucide/LICENSE',
  'chinese-conv/LICENSE',
  'chinese-conv/LICENSE-tongwen-dict',
  'qrcode/license',
  'dijkstrajs/LICENSE.md',
  'to-jyutping/LICENSE',
  'wanakana/LICENSE',
  'mecab-ipadic-seed/LICENSE.txt',
  'mecab-ipadic-seed/NOTICE.md',
]
const credits = [
  ownLicense,
  ...(await Promise.all(
    licenses.map(async (path) => path + '\n' + (await readFile('node_modules/' + path, 'utf8')))
  )),
]
const creditComment = '\n<!--\n' + credits.join('\n\n').replaceAll('--', '- -') + '\n-->\n'
await writeFile(
  'dist/index.html',
  zhPage.replace(
    '<html lang="zh-CN">',
    '<html lang="zh-CN" data-version="' + version + '" data-runtime="' + runtime + '">'
  ) + creditComment
)
await writeFile(
  'dist' + routes.english + '.html',
  enPage.replace(
    '<html lang="en">',
    '<html lang="en" data-version="' + version + '" data-runtime="' + runtime + '">'
  ) + creditComment
)
if (site)
  await writeFile(site.filename, JSON.stringify(site.config, null, 2) + '\n', { mode: 0o600 })

// Serve the same shell on direct navigation or refresh of either clean URL,
// marked noindex so room paths never compete with the landing pages.
const roomDoc =
  roomPage.replace(
    '<html lang="zh-CN">',
    '<html lang="zh-CN" data-version="' + version + '" data-runtime="' + runtime + '">'
  ) + creditComment
for (const route of [routes.screen, routes.remote])
  await writeFile('dist' + route + '.html', roomDoc)
await writeFile('dist/_headers', assetHeaders(await readFile('public/_headers', 'utf8'), site))
await writeFile('dist/robots.txt', robotsTxt(site))
const sitemap = sitemapXml(site)
if (sitemap) await writeFile('dist/sitemap.xml', sitemap)
else await rm('dist/sitemap.xml', { force: true })
await cp('docs/home.png', 'dist/og-zh.png')
await cp('docs/home-en.png', 'dist/og-en.png')

const guideClient = (
  await build({
    entryPoints: ['frontend/guide/client.js'],
    charset: 'utf8',
    bundle: true,
    format: 'esm',
    outdir: 'dist',
    entryNames: 'guide-[hash]',
    minify: true,
    platform: 'browser',
    target: 'es2022',
    legalComments: 'inline',
    write: false,
  })
).outputFiles[0]
const guideScript = basename(guideClient.path)
const guideCss = await readFile('frontend/guide/style.css', 'utf8')
await writeFile('dist/' + guideScript, guideClient.contents)
await writeFile(
  'dist' + routes.guide + '.html',
  renderGuide({
    lang: 'zh',
    brand,
    css: guideCss,
    script: guideScript,
    seo: guideSeoTags({ lang: 'zh', copy: guideCopy.zh, site }),
  }) + creditComment
)
await writeFile(
  'dist' + routes.guideEnglish + '.html',
  renderGuide({
    lang: 'en',
    brand,
    css: guideCss,
    script: guideScript,
    seo: guideSeoTags({ lang: 'en', copy: guideCopy.en, site }),
  }) + creditComment
)
await writeFile('dist/llms.txt', llmsTxt(site))
await cp('frontend/guide/images', 'dist/guide', { recursive: true })

const spotifyCb = (
  await build({
    entryPoints: ['frontend/spotify-callback.js'],
    charset: 'utf8',
    bundle: true,
    format: 'esm',
    outdir: 'dist',
    entryNames: 'spotify-callback-[hash]',
    minify: true,
    platform: 'browser',
    target: 'es2022',
    legalComments: 'inline',
    write: false,
  })
).outputFiles[0]
const spotifyCbScript = basename(spotifyCb.path)
await writeFile('dist/' + spotifyCbScript, spotifyCb.contents)
await writeFile(
  'dist' + routes.spotifyCallback + '.html',
  `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="referrer" content="no-referrer" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
    />
    <title>Spotify · KTV Tower</title>
    <style>
      body {
        margin: 0;
        min-height: 100dvh;
        display: grid;
        place-items: center;
        background: #0e0c21;
        color: #f7f5ff;
        font: 15px/1.6 system-ui, sans-serif;
        padding: 24px;
        text-align: center;
      }
    </style>
  </head>
  <body>
    <p>已完成授权，可关闭此窗口。<br />Authorization finished. You may close this window.</p>
    <script type="module" src="./${spotifyCbScript}"></script>
  </body>
</html>
`
)

await cp('LICENSE', 'dist/LICENSE.txt')
await cp('public/music', 'dist/music', { recursive: true })
await cp('public/effects', 'dist/effects', { recursive: true })

// Changing the host handshake requires a fresh document and matching CSP.
const schema = site?.config.vars.KTV_TURNSTILE === '1' ? 4 : 3
await writeFile('dist/version.json', JSON.stringify({ version, runtime, schema, files }))
