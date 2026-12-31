// Local preview and self-hosted Node server using the same HTTP and API paths as production.
import http from 'node:http'
import { localPair } from './local-pair.mjs'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { mediaRequest } from '../backend/services/media.js'

const MAX_API_BODY = 4096

export function loadEnv(file = '.env', base = process.env) {
  const env = { ...base }
  if (!existsSync(file)) return env
  const text = readFileSync(file, 'utf8')
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || key in env) continue
    let value = line.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      const doubleQuoted = value.startsWith('"')
      value = value.slice(1, -1)
      if (doubleQuoted) value = value.replaceAll('\\n', '\n')
    }
    env[key] = value
  }
  return env
}

export function normalizePublicOrigin(raw) {
  if (!raw) return null
  let url
  try {
    url = new URL(String(raw).trim())
  } catch {
    throw Error('Invalid KTV_PUBLIC_URL: expected an http:// or https:// URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw Error('Invalid KTV_PUBLIC_URL: expected an http:// or https:// URL')
  return url.origin
}

export function injectPublicCsp(html, publicOrigin) {
  if (!publicOrigin || !publicOrigin.startsWith('https://')) return html
  const host = new URL(publicOrigin).host
  const target = "connect-src 'self' wss://" + host
  if (html.includes(target)) return html
  return html.replace("connect-src 'self'", target)
}

async function readBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_API_BODY) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function handleApi(req, res, origin, env) {
  const url = new URL(req.url, origin)
  if (url.pathname === '/api/event') return res.writeHead(req.method === 'POST' ? 204 : 405).end()
  if (url.pathname === '/api/feedback') return res.writeHead(503).end()
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    headers.set(key, Array.isArray(value) ? value.join(', ') : value)
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const body = hasBody ? await readBody(req) : undefined
  if (body === null) return res.writeHead(413).end()
  const webRequest = new Request(url, {
    method: req.method,
    headers,
    body: hasBody ? body : undefined,
  })
  const response = await mediaRequest(webRequest, env)
  const outHeaders = {}
  response.headers.forEach((value, key) => {
    outHeaders[key] = value
  })
  const payload = Buffer.from(await response.arrayBuffer())
  res.writeHead(response.status, outHeaders).end(payload)
}

export function server(options = {}) {
  const env = options.env || {}
  const api = Boolean(options.api)
  const dir = options.dir || 'dist'
  const resolvePublicOrigin = () =>
    normalizePublicOrigin(
      typeof options.getPublicOrigin === 'function'
        ? options.getPublicOrigin()
        : options.publicOrigin
    )
  const modules = new Set(
    readdirSync(dir)
      .filter((f) => f.endsWith('.js'))
      .map((f) => '/' + f)
  )
  const music = new Set(readdirSync(dir + '/music').map((f) => '/music/' + f))
  const effects = new Set(readdirSync(dir + '/effects').map((f) => '/effects/' + f))
  const guideImages = new Set(
    existsSync(dir + '/guide') ? readdirSync(dir + '/guide').map((f) => '/guide/' + f) : []
  )
  return localPair(
    http.createServer((req, res) => {
      const publicOrigin = resolvePublicOrigin()
      const requestOrigin = publicOrigin || 'http://' + (req.headers.host || '127.0.0.1')
      const url = new URL(req.url, requestOrigin)
      if (url.pathname === '/en/') return res.writeHead(302, { Location: '/en' }).end()
      if (url.pathname === '/music-guide/')
        return res.writeHead(302, { Location: '/music-guide' }).end()
      if (url.pathname === '/music-guide-en/')
        return res.writeHead(302, { Location: '/music-guide-en' }).end()
      if (url.pathname.startsWith('/api/')) {
        if (api) {
          handleApi(req, res, requestOrigin, env).catch(() => {
            if (!res.headersSent) res.writeHead(502).end()
          })
          return
        }
        if (url.pathname === '/api/sources')
          return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"jamendo":false}')
        if (req.method === 'POST' && url.pathname === '/api/event') return res.writeHead(204).end()
        return res.writeHead(404).end()
      }
      const path =
        url.pathname === '/en'
          ? '/en.html'
          : url.pathname === '/'
            ? '/index.html'
            : url.pathname === '/screen'
              ? '/screen.html'
              : url.pathname === '/remote'
                ? '/remote.html'
                : url.pathname === '/music-guide'
                  ? '/music-guide.html'
                  : url.pathname === '/music-guide-en'
                    ? '/music-guide-en.html'
                    : url.pathname === '/spotify-callback'
                      ? '/spotify-callback.html'
                      : url.pathname
      if (
        path !== '/index.html' &&
        path !== '/en.html' &&
        path !== '/screen.html' &&
        path !== '/remote.html' &&
        path !== '/music-guide.html' &&
        path !== '/music-guide-en.html' &&
        path !== '/spotify-callback.html' &&
        path !== '/version.json' &&
        path !== '/LICENSE.txt' &&
        path !== '/llms.txt' &&
        path !== '/robots.txt' &&
        path !== '/sitemap.xml' &&
        path !== '/og-zh.png' &&
        path !== '/og-en.png' &&
        !music.has(path) &&
        !effects.has(path) &&
        !guideImages.has(path) &&
        !modules.has(path)
      )
        return res.writeHead(404).end()
      let bytes = readFileSync(dir + path)
      const isHtml = path.endsWith('.html')
      if (isHtml && publicOrigin?.startsWith('https://'))
        bytes = Buffer.from(injectPublicCsp(bytes.toString('utf8'), publicOrigin))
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
    }),
    { getPublicOrigin: resolvePublicOrigin }
  )
}

if (import.meta.main) {
  const env = loadEnv()
  const host = env.HOST || '127.0.0.1'
  const port = Number(env.PORT || 5173)
  const publicOrigin = normalizePublicOrigin(env.KTV_PUBLIC_URL)
  server({ env, api: true, publicOrigin }).listen(port, host, () => {
    console.log(`KTV Tower listening on http://${host}:${port}`)
    if (publicOrigin) console.log(`Public origin: ${publicOrigin}`)
  })
}
