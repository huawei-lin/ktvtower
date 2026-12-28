import { test } from 'node:test'
import assert from 'node:assert/strict'
import { browseSongs } from '../frontend/room/recommendations.js'
import groups from '../frontend/room/recommendations.json' with { type: 'json' }
import { searchSongs } from '../frontend/room/search.js'
import { validQuery } from '../shared/media.js'

test('browse groups matching MV titles by artist after filtering, without changing search results', () => {
  const state = { queue: [] }
  const matches = searchSongs([], '晴天')
  const [yt, qq] = matches
  assert.deepEqual(browseSongs(matches, state), [yt])
  assert.deepEqual(browseSongs([qq], state), [qq])
  assert.deepEqual(browseSongs(matches, { queue: [qq] }), [qq])
  assert.deepEqual(browseSongs(matches, { queue: [], current: qq }), [qq])
  assert.deepEqual(
    matches.map((t) => t.provider),
    ['yt', 'qq']
  )
  const tracks = searchSongs(
    [
      { id: 'yt:TestVideo01', provider: 'yt', title: '晴 天', artist: '周杰伦' },
      { id: 'yt:TestVideo02', provider: 'yt', title: '晴天', artist: '另一位歌手' },
      { id: 'yt:TestVideo03', provider: 'yt', title: '晴天（现场版）', artist: '周杰伦' },
      { id: 'local', title: '晴天', artist: '周杰伦', lyrics: true },
    ],
    '晴天'
  )
  assert.equal(browseSongs(tracks, state).length, 4)
  assert.equal(browseSongs(searchSongs([], '彩虹'), state).length, 2)
})

test('each recommendation is a distinct searchable name within its category', () => {
  const categories = Object.values(groups).flatMap((group) => Object.keys(group))
  assert.equal(categories.length, new Set(categories).size)
  for (const [type, list] of Object.entries(groups)) {
    for (const entries of Object.values(list)) {
      const names = new Set()
      for (const item of entries) {
        if (type === '歌曲') assert.ok(Array.isArray(item) && item.length === 2 && item[1].trim())
        const name = type === '歌曲' ? item[0] : item
        assert.ok(validQuery(name) && name.trim() === name)
        names.add(name.normalize('NFKC').toLowerCase())
      }
      assert.ok(names.size && names.size === entries.length)
    }
  }
})
