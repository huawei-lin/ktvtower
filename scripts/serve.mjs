// Development only. The audio and catalog use the same HTTP paths as production.
import http from 'node:http'
import { localPair } from './local-pair.mjs'
import { readFileSync, readdirSync } from 'node:fs'
export function server() {
  const modules = new Set(
    readdirSync('dist')
      .filter((f) => f.endsWith('.js'))
      .map((f) => '/' + f)
  )
  const music = new Set(readdirSync('dist/music').map((f) => '/music/' + f))
  const effects = new Set(readdirSync('dist/effects').map((f) => '/effects/' + f))
  return localPair(
    http.createServer((req, res) => {
      if (req.url === '/en/') return res.writeHead(302, { Location: '/en' }).end()
      const path =
        req.url === '/en'
          ? '/en.html'
          : req.url === '/'
            ? '/index.html'
            : req.url === '/screen'
              ? '/screen.html'
              : req.url === '/remote'
                ? '/remote.html'
                : req.url
      if (path === '/api/sources')
        return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"jamendo":false}')
      if (req.method === 'POST' && path === '/api/event') return res.writeHead(204).end()
      if (
        path !== '/index.html' &&
        path !== '/en.html' &&
        path !== '/screen.html' &&
        path !== '/remote.html' &&
        path !== '/version.json' &&
        path !== '/LICENSE.txt' &&
        path !== '/robots.txt' &&
        path !== '/sitemap.xml' &&
        path !== '/og-zh.png' &&
        path !== '/og-en.png' &&
        !music.has(path) &&
        !effects.has(path) &&
        !modules.has(path)
      )
        return res.writeHead(404).end()
      const bytes = readFileSync('dist' + path)
      const type = modules.has(path)
        ? 'text/javascript'
        : effects.has(path)
          ? 'audio/wav'
          : path.endsWith('.mp3')
            ? 'audio/mpeg'
            : path.endsWith('.png')
              ? 'image/png'
              : path.endsWith('.json')
                ? 'application/json'
                : path.endsWith('.xml')
                  ? 'application/xml; charset=utf-8'
                  : path.endsWith('.txt')
                    ? 'text/plain; charset=utf-8'
                    : 'text/html; charset=utf-8'
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '')
      const start = range ? Number(range[1]) : 0
      const end = range?.[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1
      if (start > end) return res.writeHead(416).end()
      if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + bytes.length)
      res
        .writeHead(range ? 206 : 200, {
          'Content-Length': end - start + 1,
          'Content-Type': type,
          'Accept-Ranges': 'bytes',
        })
        .end(bytes.subarray(start, end + 1))
    })
  )
}
if (import.meta.main) {
  const port = Number(process.env.PORT || 5173)
  server().listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port))
}
