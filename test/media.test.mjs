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
  assert.equal(parseShare('https://www.jamendo.com/track/1234/example'), undefined)
  assert.equal(parseShare('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'), undefined)
  assert.equal(frameURL(yt, 'https://example.org', 12.2).searchParams.get('start'), '12')
  assert.throws(() => frameURL(bv, 'https://example.org'))
  assert.throws(() => frameURL('qq:TestVideo01', 'https://example.org'))
  assert.throws(() => frameURL('jm:1234', 'https://example.org'))
  assert.throws(() => frameURL('sp:4cOdK2wGLETKBW3PvgPWqT', 'https://example.org'))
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
    assert.equal(params.get('cc_load_policy'), '0')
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
    'jm:122',
    'sp:4cOdK2wGLETKBW3PvgPWqT',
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
  assert.equal(add('b', 'jm:1234'), '未找到歌曲')
  assert.equal(add('b', 'sp:4cOdK2wGLETKBW3PvgPWqT'), '未找到歌曲')
  assert.equal(add('b', 'yt:TestVideo02'), undefined)
  assert.equal(add('b', 'yt:notvalid'), '未找到歌曲')
  assert.equal(room.apply('b', { op: 'remove', id: room.queue[0].seq }), undefined)
  assert.equal(room.snapshot().tracks.length, 2)
  for (let i = 1; i <= 24; i++) assert.equal(add('a', 'am:' + i), undefined)
  assert.match(add('b', 'yt:TestVideo02'), /24/)
  assert.equal(add('b', 'original'), undefined)
  const restored = new Room()
  restored.tracks = [{ id: 'original' }]
  restored.restore({ ...room.snapshot(), media: [...room.tracks, { id: 'https://example.org' }] })
  assert.equal(restored.current.id, yt)
  assert.equal(restored.queue.length, 25)
  assert.deepEqual(restored.snapshot().tracks, room.tracks)
})
test('retired sources (qq, jm, sp) are dropped from the current song, queue, history and saved media', () => {
  const room = new Room()
  const retired = { id: 'qq:TestVideo01' }
  const retiredJm = { id: 'jm:123' }
  const retiredSp = { id: 'sp:4cOdK2wGLETKBW3PvgPWqT' }
  const next = { id: yt }
  const last = { id: 'am:123' }
  room.restore({
    current: retired,
    queue: [next, retired, retiredJm, retiredSp, last],
    history: [retired, retiredJm, retiredSp, last],
    media: [retired, retiredJm, retiredSp, next, last],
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
  assert.ok(
    !room.snapshot().tracks.some((t) => [retired.id, retiredJm.id, retiredSp.id].includes(t.id))
  )
})
test('metadata endpoints only address approved hosts, never follow arbitrary redirects or expose credentials', async (t) => {
  const req = (path, env = {}) => mediaRequest(new Request('https://example.org/api/' + path), env)
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'manual')
    if (url === 'https://b23.tv/test')
      return Response.redirect('https://www.bilibili.com/video/BV1test00001/?p=2')
    if (url === 'https://b23.tv/fake') return Response.redirect('https://example.org/bad')
    if (url.startsWith('https://www.youtube.com/oembed?'))
      return Response.json({ title: '测试', html: 'unsafe' })
    throw Error('unexpected fetch: ' + url)
  })
  assert.deepEqual(await (await req('sources')).json(), {
    youtube: false,
    apple: false,
  })
  assert.equal((await req('apple/token')).status, 404)
  assert.equal((await req('spotify/config')).status, 404)
  assert.equal((await req('jamendo?q=abc')).status, 404)
  assert.equal((await req('title?id=bad')).status, 404)
  assert.equal(mock.mock.calls.length, 0)
  assert.deepEqual(await (await req('title?id=' + yt)).json(), { title: '测试' })
  assert.deepEqual(await (await req('b23?code=test')).json(), { id: bv })
  assert.equal((await req('b23?code=fake')).status, 404)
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
