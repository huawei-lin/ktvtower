import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { build } from 'esbuild'
import { mkdir, readFile, writeFile, cp } from 'node:fs/promises'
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
  chunkNames: '[name]',
  minify: true,
  platform: 'browser',
  target: 'es2022',
  legalComments: 'inline',
  write: false,
})
const home = await readFile('frontend/home/index.html', 'utf8')
const stage = await readFile('frontend/room/stage.html', 'utf8')
const html = (await readFile('frontend/index.html', 'utf8'))
  .replace('<!--HOME-->', () => home)
  .replace('<!--ROOM-->', () => stage)
const css =
  (await readFile('frontend/style.css', 'utf8')) +
  '\n' +
  (await readFile('frontend/home/style.css', 'utf8'))
const page = html.replace('/*STYLE*/', () => css)
const hash = createHash('sha256').update(page)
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
for (const file of client.outputFiles) await writeFile(file.path, file.contents)
const files = Object.fromEntries(
  client.outputFiles.map((file) => [
    basename(file.path),
    createHash('sha256').update(file.contents).digest('hex'),
  ])
)
await writeFile(
  'dist/live-' + version + '.js',
  'export const release = "' + version + '";\n' + new TextDecoder().decode(live)
)
await writeFile(
  'dist/index.html',
  page.replace('<html lang="zh-CN">', '<html lang="zh-CN" data-version="' + version + '">')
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
await writeFile(
  'dist/index.html',
  '\n<!--\n' + credits.join('\n\n').replaceAll('--', '- -') + '\n-->\n',
  { flag: 'a' }
)
await writeFile('dist/_headers', await readFile('public/_headers'))

await cp('public/music', 'dist/music', { recursive: true })

await writeFile('dist/version.json', JSON.stringify({ version, schema: 1, files }))
