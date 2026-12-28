import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { build } from 'esbuild'
import { mkdir, readFile, writeFile, cp } from 'node:fs/promises'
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

const worker = await bundle('backend/room/worker.js')
const samples = []
const catalog = JSON.parse(await readFile('frontend/room/songbook.json', 'utf8'))
for (const title of ['告白气球', '光年之外', '江南', '遇见']) {
  const group = catalog.find((g) =>
    g.songs.some(([name, id]) => name === title && id.startsWith('yt:'))
  )
  const [, id] = group.songs.find(([name, id]) => name === title && id.startsWith('yt:'))
  samples.push({ id, title, artist: group.artist })
}
const client = await build({
  entryPoints: ['frontend/main.js'],
  define: { ROOM_WORKER: JSON.stringify(worker), PREVIEW_SONGS: JSON.stringify(samples) },
  bundle: true,
  splitting: true,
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
const shell = await readFile('frontend/index.html', 'utf8')
const css =
  (await readFile('frontend/style.css', 'utf8')) +
  '\n' +
  (await readFile('frontend/home/style.css', 'utf8'))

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
      '<span>' + zh.updateReady + '</span><button id="upgrade" title="' + zh.reloadTitle + '">' + zh.reload + '</button>',
      '<span>' + t.updateReady + '</span><button id="upgrade" title="' + t.reloadTitle + '">' + t.reload + '</button>'
    )
    .replace('./main.js', './' + main)
    .replace('<!--HOME-->', () => renderHome(homeTemplate, lang))
    .replace('<!--ROOM-->', () => stage)
    .replace('/*STYLE*/', () => css)
}

const zhPage = buildPage('zh')
const enPage = buildPage('en')
const hash = createHash('sha256').update(zhPage).update(enPage)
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
  'tesseract.js/LICENSE.md',
  'tesseract.js-core/LICENSE',
  'tesseract.js/dist/worker.min.js.LICENSE.txt',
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
  zhPage.replace('<html lang="zh-CN">', '<html lang="zh-CN" data-version="' + version + '">') +
    creditComment
)
await writeFile(
  'dist/en.html',
  enPage.replace('<html lang="en">', '<html lang="en" data-version="' + version + '">') +
    creditComment
)
// Serve the same shell on direct navigation or refresh of either clean URL.
for (const route of ['screen', 'remote']) await cp('dist/index.html', 'dist/' + route + '.html')
await writeFile('dist/_headers', await readFile('public/_headers'))

// Language data and the WASM engine load only after capture consent.
await mkdir('dist/ocr', {recursive:true})
for(const lang of ['chi_sim','chi_tra']){
  const file=lang+'.traineddata.gz'
  await cp('node_modules/@tesseract.js-data/'+lang+'/4.0.0_best_int/'+file,'dist/ocr/'+file)
}
await cp('node_modules/tesseract.js/dist/worker.min.js','dist/ocr/worker.min.js')
await cp('node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js','dist/ocr/core.wasm.js')
await cp('public/music', 'dist/music', { recursive: true })

await writeFile('dist/version.json', JSON.stringify({ version, schema: 1, files }))
