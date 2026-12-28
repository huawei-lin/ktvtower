import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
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
const app = await bundle('frontend/app.js', { ROOM_WORKER: JSON.stringify(worker) })
const html = await readFile('frontend/index.html', 'utf8')
const css = await readFile('frontend/style.css', 'utf8')
const mp3 = await readFile('public/night.mp3', 'base64')
await mkdir('dist', { recursive: true })
await writeFile(
  'dist/index.html',
  html
    .replace('/*STYLE*/', () => css)
    .replace('/*APP*/', () => app)
    .replace('DEMO_AUDIO', () => mp3)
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
