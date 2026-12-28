import { test } from 'node:test'
import assert from 'node:assert/strict'
import { media } from '../shared/media.js'
import { mediaRequest } from '../backend/media.js'
import { searchSongs, singers } from '../frontend/search.js'
import groups from '../frontend/songbook.json' with { type: 'json' }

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
