import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import WebSocket from 'ws'
import { loadEnv, normalizePublicOrigin, injectPublicCsp, server } from '../scripts/serve.mjs'
import { extractTryCloudflareUrl, installHint, openCommand } from '../scripts/tunnel.mjs'
import { random } from '../shared/sealed.js'

test('loadEnv parses optional .env files without overriding existing process variables', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ktv-env-'))
  try {
    const file = join(dir, '.env')
    writeFileSync(
      file,
      [
        '# Comment line',
        'YOUTUBE_API_KEY=yt-from-file',
        'JAMENDO_CLIENT_ID="jm-quoted"',
        "SINGLE='single-val'",
        'APPLE_PRIVATE_KEY="LINE1\\nLINE2"',
        'ALREADY_SET=ignored',
      ].join('\n')
    )
    const env = loadEnv(file, { ALREADY_SET: 'kept' })
    assert.equal(env.YOUTUBE_API_KEY, 'yt-from-file')
    assert.equal(env.JAMENDO_CLIENT_ID, 'jm-quoted')
    assert.equal(env.SINGLE, 'single-val')
    assert.equal(env.APPLE_PRIVATE_KEY, 'LINE1\nLINE2')
    assert.equal(env.ALREADY_SET, 'kept')
    assert.deepEqual(loadEnv(join(dir, 'missing.env'), { A: '1' }), { A: '1' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('public origin normalization, CSP injection, and trycloudflare helpers work across platforms', () => {
  assert.equal(normalizePublicOrigin(''), null)
  assert.equal(normalizePublicOrigin('https://ktv.example.com/screen'), 'https://ktv.example.com')
  assert.throws(() => normalizePublicOrigin('ftp://ktv.example.com'))
  assert.throws(() => normalizePublicOrigin('not-a-url'))

  const sample = 'content="connect-src \'self\' https://lrclib.net"'
  const injected = injectPublicCsp(sample, 'https://demo.trycloudflare.com')
  assert.equal(
    injected,
    'content="connect-src \'self\' wss://demo.trycloudflare.com https://lrclib.net"'
  )
  assert.equal(injectPublicCsp(injected, 'https://demo.trycloudflare.com'), injected)
  assert.equal(injectPublicCsp(sample, 'http://127.0.0.1:5173'), sample)

  assert.equal(
    extractTryCloudflareUrl('INF |  https://warm-sky-1234.trycloudflare.com  |'),
    'https://warm-sky-1234.trycloudflare.com'
  )
  assert.equal(extractTryCloudflareUrl('https://example.com'), null)
  assert.match(installHint('darwin'), /brew install cloudflared/)
  assert.match(installHint('win32'), /winget install/)
  assert.match(installHint('linux'), /cloudflare\.com/)
  assert.deepEqual(openCommand('darwin', 'https://a.trycloudflare.com'), [
    'open',
    ['https://a.trycloudflare.com'],
  ])
  assert.deepEqual(openCommand('linux', 'https://a.trycloudflare.com'), [
    'xdg-open',
    ['https://a.trycloudflare.com'],
  ])
  assert.deepEqual(openCommand('win32', 'https://a.trycloudflare.com'), [
    'cmd',
    ['/c', 'start', '', 'https://a.trycloudflare.com'],
  ])
})

test('self-hosted server exposes APIs, injects wss CSP, and validates publicOrigin on WebSocket upgrade', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ktv-dist-'))
  mkdirSync(join(dir, 'music'))
  mkdirSync(join(dir, 'effects'))
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><meta http-equiv="Content-Security-Policy" content="connect-src \'self\' https://lrclib.net">'
  )
  let publicOrigin = 'https://party-demo.trycloudflare.com'
  const app = server({
    dir,
    api: true,
    env: { YOUTUBE_API_KEY: 'demo-key' },
    getPublicOrigin: () => publicOrigin,
  })
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    await new Promise((resolve) => app.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  })
  const { port } = app.address()
  const base = `http://127.0.0.1:${port}`

  const home = await fetch(base + '/')
  assert.equal(home.status, 200)
  const html = await home.text()
  assert.ok(html.includes("connect-src 'self' wss://party-demo.trycloudflare.com"))

  const sources = await (await fetch(base + '/api/sources')).json()
  assert.deepEqual(sources, { jamendo: false, youtube: true, apple: false, spotify: false })

  const ev = await fetch(base + '/api/event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'room_create' }),
  })
  assert.equal(ev.status, 204)

  const fb = await fetch(base + '/api/feedback', { method: 'POST' })
  assert.equal(fb.status, 503)

  const room = random(16)
  const allowed = new WebSocket(`ws://127.0.0.1:${port}/pair/${room}/host`, {
    headers: { Origin: publicOrigin },
  })
  await new Promise((resolve, reject) => {
    allowed.once('open', resolve)
    allowed.once('error', reject)
  })
  allowed.close()

  const rejected = new WebSocket(`ws://127.0.0.1:${port}/pair/${room}/host`, {
    headers: { Origin: 'https://untrusted.example' },
  })
  await assert.rejects(
    new Promise((resolve, reject) => {
      rejected.once('open', resolve)
      rejected.once('error', reject)
    })
  )
})
