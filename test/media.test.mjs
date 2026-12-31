import { test } from 'node:test'
import assert from 'node:assert/strict'
import { media, parseShare, frameURL } from '../shared/media.js'
import { mediaRequest } from '../backend/services/media.js'
import { Room } from '../backend/room/room.js'

const yt = 'yt:TestVideo01',
  bv = 'bv:BV1test00001:2'
test('share text becomes a canonical ID and drops tracking and playlist parameters', () => {
  for (const url of [
    'https://youtu.be/TestVideo01?si=private',
    'https://www.youtube.com/watch?list=abc&v=TestVideo01',
    'https://m.youtube.com/shorts/TestVideo01',
  ])
    assert.equal(parseShare(url).id, yt)
  const track = parseShare(
    '【示例】 https://www.bilibili.com/video/BV1test00001/?p=2&spm_id_from=test'
  )
  assert.equal(track.id, bv)
  assert.equal(track.title, '示例')
  assert.equal(parseShare('https://b23.tv/example?abc').short, 'example')
  assert.equal(parseShare('https://www.jamendo.com/track/1234/example').id, 'jm:1234')
  assert.equal(frameURL(yt, 'https://example.org', 12.2).searchParams.get('start'), '12')
  assert.throws(() => frameURL(bv, 'https://example.org'))
  assert.throws(() => frameURL('qq:TestVideo01', 'https://example.org'))
  assert.equal(frameURL(yt, 'https://example.org').searchParams.get('autoplay'), '1')
  assert.equal(media(yt, 'a\u202eb\n').title, 'a b')
})
test('MV embeds hide the player controls and disable keyboard shortcuts on start and resume', () => {
  for (const [start, autoplay] of [
    [0, true],
    [42, false],
  ]) {
    const params = frameURL(yt, 'https://example.org', start, autoplay).searchParams
    assert.equal(params.get('controls'), '0')
    assert.equal(params.get('disablekb'), '1')
    assert.equal(params.get('iv_load_policy'), '3')
    assert.equal(params.get('enablejsapi'), '1')
    assert.equal(params.get('start'), String(start))
    assert.equal(params.get('autoplay'), autoplay ? '1' : '0')
  }
})
test('untrusted links and malformed identifiers never become iframe sources', () => {
  for (const url of [
    'https://youtu.be.example.com/TestVideo01',
    'https://x@youtu.be/TestVideo01',
    'https://youtu.be/TestVideo01/extra',
    'https://b23.tv/../a/b',
    'https://www.bilibili.com/video/BV1test00001?p=0',
    'javascript:alert(1)',
  ])
    assert.equal(parseShare(url), undefined)
  for (const id of [
    'yt:TestVideo01?bad',
    'bv:BV1test00001:0',
    'jm:122?key',
    'https://example.org',
    'yt:TestVideo01:2',
    {},
  ]) {
    assert.equal(media(id), undefined)
    assert.throws(() => frameURL(id, 'https://example.org'))
  }
})
test('mixed queue is serialized, bounded, restored without URLs and pruned', () => {
  const room = new Room()
  room.connect('a', false)
  room.connect('b', false)
  for (const id of ['a', 'b']) room.apply(id, { op: 'name', value: id })
  room.tracks = [{ id: 'original' }]
  const add = (peer, id) => room.apply(peer, { op: 'add', id, value: '示例' })
  assert.equal(add('a', yt), undefined)
  assert.equal(add('b', yt), '歌曲已在歌单中')
  assert.match(add('b', bv), /自动接歌/)
  assert.equal(add('b', 'qq:TestVideo01'), '未找到歌曲')
  assert.equal(add('b', 'yt:TestVideo02'), undefined)
  assert.equal(add('b', 'yt:notvalid'), '未找到歌曲')
  assert.equal(room.apply('b', { op: 'remove', id: room.queue[0].seq }), undefined)
  assert.equal(room.snapshot().tracks.length, 2)
  for (let i = 1; i <= 24; i++) assert.equal(add('a', 'jm:' + i), undefined)
  assert.match(add('b', 'yt:TestVideo02'), /24/)
  assert.equal(add('b', 'original'), undefined)
  const restored = new Room()
  restored.tracks = [{ id: 'original' }]
  restored.restore({ ...room.snapshot(), media: [...room.tracks, { id: 'https://example.org' }] })
  assert.equal(restored.current.id, yt)
  assert.equal(restored.queue.length, 25)
  assert.deepEqual(restored.snapshot().tracks, room.tracks)
})
test('retired videos are dropped from the current song, queue, history and saved media', () => {
  const room = new Room()
  const retired = { id: 'qq:TestVideo01' }
  const next = { id: yt }
  const last = { id: 'jm:123' }
  room.restore({
    current: retired,
    queue: [next, retired, last],
    history: [retired, last],
    media: [retired, next, last],
  })
  assert.equal(room.current.id, yt)
  assert.deepEqual(
    room.queue.map((t) => t.id),
    [last.id]
  )
  assert.deepEqual(
    room.history.map((t) => t.id),
    [last.id]
  )
  assert.ok(!room.snapshot().tracks.some((t) => t.id === retired.id))
})
test('metadata endpoints only address approved hosts, never follow arbitrary redirects or expose credentials', async (t) => {
  const req = (path, env = {}) => mediaRequest(new Request('https://example.org/api/' + path), env)
  const env = { JAMENDO_CLIENT_ID: 'test-credential' }
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'manual')
    if (url === 'https://b23.tv/test')
      return Response.redirect('https://www.bilibili.com/video/BV1test00001/?p=2')
    if (url === 'https://b23.tv/fake') return Response.redirect('https://example.org/bad')
    if (url.startsWith('https://www.youtube.com/oembed?'))
      return Response.json({ title: '测试', html: 'unsafe' })
    assert.ok(url.startsWith('https://api.jamendo.com/v3.0/tracks/?'))
    const audio = [
      'https://cdn.jamendo.com/mock',
      'https://example.org/bad',
      'https://cdn.jamendo.com/mock?client_id=test-credential',
    ]
    return Response.json({
      headers: { status: 'success' },
      results: audio.map((audio, i) => ({
        id: String(i + 1),
        audio,
        name: 'Demo',
        artist_name: 'Artist',
      })),
    })
  })
  assert.deepEqual(await (await req('sources')).json(), {
    jamendo: false,
    youtube: false,
    apple: false,
    spotify: false,
  })
  assert.equal((await req('apple/token')).status, 404)
  assert.equal((await req('spotify/config')).status, 404)
  assert.equal((await req('jamendo?q=abc')).status, 404)
  assert.equal((await req('title?id=bad')).status, 404)
  assert.equal(mock.mock.calls.length, 0)
  assert.deepEqual(await (await req('title?id=' + yt)).json(), { title: '测试' })
  assert.deepEqual(await (await req('b23?code=test')).json(), { id: bv })
  assert.equal((await req('b23?code=fake')).status, 404)
  const results = await (await req('jamendo?q=demo', env)).json()
  assert.equal(results.tracks.length, 3)
  assert.ok(!JSON.stringify(results).includes('stream'))
  for (const id of [1, 2, 3]) {
    const body = await (await req('jamendo?id=jm:' + id, env)).json()
    assert.equal(body.tracks.length, id === 1 ? 1 : 0)
    assert.ok(!JSON.stringify(body).includes('test-credential'))
  }
})

test('unsupported videos disappear from restored playback, queue, history and tracks', () => {
  const room = new Room()
  room.restore({
    current: { id: bv },
    queue: [{ id: bv }, { id: yt }],
    history: [{ id: bv }],
    media: [{ id: bv }, { id: yt }],
  })
  assert.equal(room.current.id, yt)
  assert.deepEqual(room.queue, [])
  assert.deepEqual(room.history, [])
  assert.deepEqual(
    room.tracks.map((t) => t.id),
    [yt]
  )
})

test('combined search keeps Jamendo metadata when one variant fails and never exposes stream URLs', async (t) => {
  const terms = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    const target = new URL(url)
    assert.equal(target.hostname, 'api.jamendo.com')
    const term = target.searchParams.get('search')
    terms.push(term)
    if (term === 'Song karaoke') return new Response(null, { status: 503 })
    return Response.json({
      headers: { status: 'success' },
      results: [
        { id: '42', name: 'Song', artist_name: 'Demo', audio: 'https://cdn.jamendo.com/mock' },
      ],
    })
  })
  const response = await mediaRequest(
    new Request('https://example.org/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: 'Song', enabled: ['jm'] }),
    }),
    { JAMENDO_CLIENT_ID: 'fixture' }
  )
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.deepEqual(terms, ['Song', 'Song karaoke'])
  assert.equal(body.partial, true)
  assert.deepEqual(
    body.tracks.map((track) => track.id),
    ['jm:42']
  )
  assert.ok(!JSON.stringify(body).includes('cdn.jamendo.com'))
})
