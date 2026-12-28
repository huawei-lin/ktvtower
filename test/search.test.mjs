import { test } from 'node:test'
import assert from 'node:assert/strict'
import { media } from '../shared/media.js'
import { mediaRequest } from '../backend/services/media.js'
import { searchSongs, singers } from '../frontend/room/search.js'
import groups from '../frontend/room/songbook.json' with { type: 'json' }

test('songbook never includes media URLs, malformed or duplicate IDs', () => {
  const all = groups.flatMap((g) => g.songs)
  assert.equal(searchSongs([]).length, all.length)
  assert.equal(new Set(singers).size, groups.length)
  for (const [title, id] of all) {
    assert.ok(title && media(id))
    assert.ok(!title.includes('://'))
  }
})
test('local matching handles singers, pinyin, traditional Chinese and distinct editions', () => {
  for (const query of ['zjl qt', 'zhoujieLun 晴天', '周杰倫 晴天', '晴天周杰伦', 'Jay Chou 晴天']) {
    const items = searchSongs([], query)
    assert.deepEqual(
      items.map((x) => x.provider),
      ['yt', 'bv']
    )
  }
  assert.equal(searchSongs([], '林俊傑 修煉愛情')[0].title, '修炼爱情')
  const original = { id: 'night', title: '晚风来信', artist: 'KTV Tower', lyrics: true }
  assert.deepEqual(
    searchSongs([original], 'wflx', 'lyrics').map((t) => t.id),
    ['night']
  )
  const edition = searchSongs([], '光年之外')[0]
  assert.equal(searchSongs([edition], '光年之外').length, searchSongs([], '光年之外').length)
  assert.ok(!searchSongs([], '无此候选曲目').length)
})
test('optional external search requires a configured key and only returns valid public IDs and titles', async (t) => {
  const search = (env) => mediaRequest(new Request('https://example.org/api/youtube?q=test'), env)
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).searchParams.get('videoEmbeddable'), 'true')
    assert.ok(!url.includes('test-key'))
    assert.equal(options.headers['X-Goog-Api-Key'], 'test-key')
    return Response.json({
      items: [
        { id: { videoId: 'TestVideo01' }, snippet: { title: 'A &amp; B' } },
        { id: { videoId: 'invalid' } },
      ],
    })
  })
  assert.equal((await search({})).status, 404)
  assert.equal(mock.mock.calls.length, 0)
  const reply = await search({ YOUTUBE_API_KEY: 'test-key' })
  assert.deepEqual((await reply.json()).tracks, [media('yt:TestVideo01', 'A & B')])
})

import { artwork, frameURL } from '../shared/media.js'
import { searchFor } from '../frontend/room/online.js'

test('metadata search forwards only the query to selected providers and handles partial failure', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const u = new URL(url)
    calls.push(u.hostname)
    assert.equal(options.cache, 'no-store')
    assert.equal(options.redirect, 'manual')
    assert.equal(options.headers, undefined)
    assert.ok(!url.includes('private'))
    if (u.hostname === 'karaokenerds.com')
      return new Response(
        '<select name="webFilter"></select><tr class="group"><a href="/Song/Hello/Artist/id/">...</a><a href="https://www.youtube.com/watch?v=TestVideo01">...</a></tr>'
      )
    assert.equal(u.hostname, 'c.y.qq.com')
    if (u.searchParams.get('key') === 'Error') throw Error('provider unavailable')
    return Response.json({
      code: 0,
      data: {
        mv: {
          itemlist: [
            { name: 'Hello', vid: 'TestVideo01', singer: '歌手' },
            { name: 'error', vid: 'bad' },
          ],
        },
      },
    })
  })
  const search = (q, enabled) =>
    mediaRequest(
      new Request('https://example.org/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: 'private' },
        body: JSON.stringify({ q, enabled, room: 'private' }),
      }),
      {}
    )
  for (const q of ['', '   ', 123, '#r=abc', 'https://example.com', 'x'.repeat(81)])
    assert.equal((await search(q)).status, 400)
  assert.equal(calls.length, 0)
  const response = await search('Hello', ['qq', 'yt'])
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(
    (await response.json()).tracks.map((x) => x.id),
    ['qq:TestVideo01', 'yt:TestVideo01']
  )
  assert.equal((await (await search('Error', ['qq', 'yt'])).json()).partial, true)
  assert.equal((await search('Error', ['qq'])).status, 502)
  calls.length = 0
  await search('Hello', ['yt'])
  assert.deepEqual(calls, ['karaokenerds.com'])
  assert.equal(frameURL('qq:TestVideo01').hostname, 'v.qq.com')
  assert.ok(artwork('qq:TestVideo01').includes('qqvideo_ori'))
  assert.equal(artwork('qq:../../bad'), undefined)
})
test('a canceled lookup cannot publish results, track metadata is isolated per phone', async (t) => {
  const first = [],
    second = []
  let finish
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(opts.credentials, 'omit')
    const { q } = JSON.parse(opts.body)
    if (q === 'first')
      await new Promise((resolve) => {
        finish = resolve
      })
    return Response.json({
      tracks: [
        { id: 'qq:TestVideo01', title: q, stream: 'private' },
        { id: 'yt:TestVideo01', title: 'disabled' },
      ],
    })
  })
  const a = searchFor({ send: (x) => first.push(x) }, () => {})
  const b = searchFor({ send: (x) => second.push(x) }, () => {})
  const job = a.run({ id: 1, q: 'first' }, ['qq'])
  await b.run({ id: 1, q: 'second' }, ['qq'])
  a.cancel()
  finish()
  await job
  assert.deepEqual(first, [])
  assert.equal(second[0].tracks.length, 1)
  assert.equal(second[0].tracks[0].title, 'second')
  assert.equal(second[0].tracks[0].stream, undefined)
  assert.ok(second[0].done)
})
