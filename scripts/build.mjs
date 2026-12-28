import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { build } from 'esbuild'
import { mkdir, readFile, writeFile, cp } from 'node:fs/promises'
import { deployment } from './deployment.mjs'
import { routes } from '../frontend/routes.js'
import { homeCopy, renderHome } from '../frontend/home/copy.js'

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
  define: { ROOM_WORKER: JSON.stringify(worker), PREVIEW_SONGS: JSON.stringify(samples) },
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
const homeTemplate = await readFile('frontend/home/index.html', 'utf8')
const stage = await readFile('frontend/room/stage.html', 'utf8')
const template = await readFile('frontend/index.html', 'utf8')
const shell = site
  ? template.replace("connect-src 'self'", "connect-src 'self' wss://" + site.hostname)
  : template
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

function buildPage(lang) {
  const t = homeCopy[lang]
  const zh = homeCopy.zh
  return shell
    .replace('<html lang="zh-CN">', '<html lang="' + t.htmlLang + '">')
    .replace(
      '<meta name="description" content="' + zh.description + '">',
      '<meta name="description" content="' + t.description + '">'
    )
    .replace('<title>' + zh.title + '</title>', '<title>' + t.title + '</title>')
    .replace(
      '<span>' +
        zh.updateReady +
        '</span><button id="upgrade" title="' +
        zh.reloadTitle +
        '">' +
        zh.reload +
        '</button>',
      '<span>' +
        t.updateReady +
        '</span><button id="upgrade" title="' +
        t.reloadTitle +
        '">' +
        t.reload +
        '</button>'
    )
    .replace('./main.js', './' + main)
    .replace('<!--HOME-->', () => renderHome(homeTemplate, lang))
    .replace('<!--ROOM-->', () => stage)
    .replace('/*STYLE*/', () => css)
}

const zhPage = buildPage('zh')
const enPage = buildPage('en')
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
const licenses = [
  '../LICENSE',
  'lucide/LICENSE',
  'chinese-conv/LICENSE',
  'chinese-conv/LICENSE-tongwen-dict',
  'qrcode/license',
  'dijkstrajs/LICENSE.md',
]
const credits = await Promise.all(
  licenses.map(async (path) => path + '\n' + (await readFile('node_modules/' + path, 'utf8')))
)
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

// Serve the same shell on direct navigation or refresh of either clean URL.
for (const route of [routes.screen, routes.remote])
  await cp('dist/index.html', 'dist' + route + '.html')
await writeFile('dist/_headers', await readFile('public/_headers'))

await cp('public/music', 'dist/music', { recursive: true })
await cp('public/effects', 'dist/effects', { recursive: true })

await writeFile('dist/version.json', JSON.stringify({ version, runtime, schema: 2, files }))
