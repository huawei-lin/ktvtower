import { test } from 'node:test'
import assert from 'node:assert/strict'
import { media, validArtwork, frameURL } from '../shared/media.js'
import { mediaRequest } from '../backend/services/media.js'
import { resetAppleCache } from '../backend/services/apple.js'
import { Room } from '../backend/room/room.js'
import { searchSongs } from '../frontend/room/search.js'
import { signature } from '../frontend/room/lrclib.js'

async function generateTestKeyPair() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  let binary = ''
  for (let i = 0; i < pkcs8.length; i++) binary += String.fromCharCode(pkcs8[i])
  const b64 = btoa(binary)
    .match(/.{1,64}/g)
    .join('\n')
  const pem = '-----BEGIN PRIVATE KEY-----\n' + b64 + '\n-----END PRIVATE KEY-----'
  return { pem, publicKey: pair.publicKey }
}

function decodeBase64Url(input) {
  const pad = '='.repeat((4 - (input.length % 4)) % 4)
  const raw = atob(input.replaceAll('-', '+').replaceAll('_', '/') + pad)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

test('Apple Music IDs and mzstatic artwork URLs are strictly validated', () => {
  assert.deepEqual(media('am:535824738', '晴天'), {
    id: 'am:535824738',
    provider: 'am',
    artist: 'Apple Music',
    title: '晴天',
    lyrics: false,
  })
  assert.equal(media('am:0'), undefined)
  assert.equal(media('am:abc'), undefined)
  assert.throws(() => frameURL('am:535824738', 'https://example.org'))
  assert.equal(
    validArtwork('https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/aa/bb/160x160bb.jpg'),
    true
  )
  assert.equal(validArtwork('https://example.org/image/thumb/a.jpg'), false)
  assert.equal(validArtwork('https://is1-ssl.mzstatic.com/image/thumb/a.jpg?token=secret'), false)
  assert.deepEqual(signature(media('am:535824738', '晴天 · 周杰伦')), {
    title: '晴天',
    artist: '周杰伦',
  })
  assert.equal(signature(media('am:535824738', '晴天')), undefined)

  const room = new Room()
  room.connect('a', false)
  room.apply('a', { op: 'name', value: '小林' })
  const cover = 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/aa/bb/160x160bb.jpg'
  assert.equal(
    room.apply('a', { op: 'add', id: 'am:535824738', value: '晴天 · 周杰伦', artwork: cover }),
    undefined
  )
  assert.equal(
    room.apply('a', {
      op: 'add',
      id: 'am:535824739',
      value: '七里香 · 周杰伦',
      artwork: 'https://evil.example.org/a.jpg',
    }),
    undefined
  )
  const snap = room.snapshot()
  assert.equal(snap.tracks.find((t) => t.id === 'am:535824738').artwork, cover)
  assert.equal(snap.tracks.find((t) => t.id === 'am:535824739').artwork, undefined)
  const merged = searchSongs(snap.tracks, '晴天', 'all', [
    {
      ...media('am:535824738', '晴天'),
      artist: '周杰伦',
      label: '晴天 · 周杰伦',
      artwork: cover,
    },
  ]).find((t) => t.id === 'am:535824738')
  assert.equal(merged.artwork, cover)
  assert.equal(merged.title, '晴天')
  assert.equal(merged.artist, '周杰伦')
})

test('Apple developer token signs valid ES256 JWT bound to public origin and caches search results', async (t) => {
  resetAppleCache()
  const { pem, publicKey } = await generateTestKeyPair()
  const env = {
    APPLE_TEAM_ID: 'TESTTEAM01',
    APPLE_KEY_ID: 'TESTKEY001',
    APPLE_PRIVATE_KEY: pem,
  }
  const sources = await mediaRequest(new Request('https://ktvtower.huaweilin.dev/api/sources'), env)
  assert.deepEqual(await sources.json(), { jamendo: false, youtube: false, apple: true })

  const tokenResp = await mediaRequest(
    new Request('https://ktvtower.huaweilin.dev/api/apple/token'),
    env
  )
  assert.equal(tokenResp.status, 200)
  assert.equal(tokenResp.headers.get('Cache-Control'), 'no-store')
  const { token, expires } = await tokenResp.json()
  assert.ok(expires > Date.now() + 5 * 60 * 60 * 1000)
  const [h, p, s] = token.split('.')
  const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(h)))
  const payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(p)))
  assert.deepEqual(header, { alg: 'ES256', kid: 'TESTKEY001' })
  assert.equal(payload.iss, 'TESTTEAM01')
  assert.deepEqual(payload.origin, [
    'https://ktvtower.huaweilin.dev',
    'https://authorize.music.apple.com',
  ])
  const valid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    publicKey,
    decodeBase64Url(s),
    new TextEncoder().encode(h + '.' + p)
  )
  assert.equal(valid, true)

  const localTokenResp = await mediaRequest(
    new Request('https://127.0.0.1:8848/api/apple/token'),
    env
  )
  const localPayload = JSON.parse(
    new TextDecoder().decode(decodeBase64Url((await localTokenResp.json()).token.split('.')[1]))
  )
  assert.equal(localPayload.origin, undefined)

  let calls = 0
  const langs = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++
    const u = new URL(url)
    assert.equal(u.hostname, 'api.music.apple.com')
    assert.equal(u.pathname, '/v1/catalog/cn/search')
    langs.push(u.searchParams.get('l'))
    assert.ok(options.headers.Authorization.startsWith('Bearer '))
    assert.equal(options.redirect, 'manual')
    if (u.searchParams.get('term').startsWith('RateLimited'))
      return new Response('', { status: 429 })
    return Response.json({
      results: {
        songs: {
          data: [
            {
              id: '535824738',
              attributes: {
                name: '晴天',
                artistName: '周杰伦',
                durationInMillis: 269747,
                artwork: {
                  url: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/45/8a/{w}x{h}bb.jpg',
                },
              },
            },
            {
              id: '999999',
              attributes: {
                name: 'Unsafe Art',
                artistName: 'Artist',
                artwork: { url: 'https://evil.example.org/{w}x{h}.jpg' },
              },
            },
          ],
        },
      },
    })
  })

  const search = (q, storefront = 'cn', lang) =>
    mediaRequest(
      new Request('https://ktvtower.huaweilin.dev/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q, enabled: ['am'], storefront, ...(lang ? { lang } : {}) }),
      }),
      env
    )

  const first = await search('晴天')
  assert.equal(first.status, 200)
  assert.ok(langs.every((l) => l === 'zh-Hans-CN'))
  const body = await first.json()
  assert.equal(body.tracks.length, 2)
  assert.equal(body.tracks[0].id, 'am:535824738')
  assert.equal(body.tracks[0].artist, '周杰伦')
  assert.equal(body.tracks[0].duration, 270)
  assert.equal(
    body.tracks[0].artwork,
    'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/45/8a/160x160bb.jpg'
  )
  assert.equal(body.tracks[1].artwork, undefined)
  const callsAfterFirst = calls
  assert.equal((await search('  晴天 ')).status, 200)
  assert.equal(calls, callsAfterFirst)
  assert.equal((await search('晴天', 'cn', 'en-US')).status, 200)
  assert.ok(calls > callsAfterFirst)
  assert.equal(langs.at(-1), 'en-US')

  assert.equal((await search('RateLimited')).status, 502)
  const callsAfter429 = calls
  assert.equal((await search('AnotherAfter429')).status, 502)
  assert.equal(calls, callsAfter429)
  assert.equal((await search('晴天')).status, 200)
  assert.equal(calls, callsAfter429)
  resetAppleCache()
})
