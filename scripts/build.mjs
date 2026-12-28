import { createHash } from 'node:crypto'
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

const worker = await bundle('backend/worker.js')
const samples = JSON.parse(await readFile('public/music/catalog.json', 'utf8'))
  .slice(0, 3)
  .map(({ title, artist, lrc }) => ({
    title,
    genre: artist.split(' · ').pop(),
    words: lrc
      .split('\n')
      .slice(0, 3)
      .map((line) => line.replace(/^\[.*?\]/, '')),
  }))
const app = await bundle('frontend/app.js', {
  ROOM_WORKER: JSON.stringify(worker),
  PREVIEW_SONGS: JSON.stringify(samples),
})
const home = await readFile('frontend/home.html', 'utf8')
const html = (await readFile('frontend/index.html', 'utf8')).replace('<!--HOME-->', () => home)
const css =
  (await readFile('frontend/style.css', 'utf8')) +
  '\n' +
  (await readFile('frontend/home.css', 'utf8'))
const page = html.replace('/*STYLE*/', () => css).replace('/*APP*/', () => app)
const version = createHash('sha256').update(page).digest('hex').slice(0, 20)
await mkdir('dist', { recursive: true })
await writeFile('dist/version.json', JSON.stringify({ version }))
await writeFile(
  'dist/index.html',
  page.replace('<html lang="zh-CN">', '<html lang="zh-CN" data-version="' + version + '">')
)
const licenses = [
  '../LICENSE',
  'lucide/LICENSE',
  'qrcode/license',
  'dijkstrajs/LICENSE.md',
  'jsqr/LICENSE',
  'fflate/LICENSE',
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
