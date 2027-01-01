import portraits from '../frontend/room/recommendation-art.json' with { type: 'json' }
import { readFileSync } from 'node:fs'
import { sify } from 'chinese-conv'
import { searchFor, stopSearches } from '../frontend/room/online.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { browseSongs, songCategories } from '../frontend/room/recommendations.js'
import groups from '../frontend/room/recommendations.json' with { type: 'json' }
import { searchSongs } from '../frontend/room/search.js'
import { validQuery } from '../shared/media.js'

test('browse groups matching MV titles by artist after filtering, without changing search results', () => {
  const state = { queue: [] }
  const matches = searchSongs([], '晴天', 'all', [
    { id: 'yt:TestVideo01', provider: 'yt', title: '晴天', artist: '周杰伦' },
  ])
  const [first, alternate] = matches
  assert.equal(matches.length, 2)
  assert.notEqual(first.id, alternate.id)
  assert.deepEqual(browseSongs(matches, state), [first])
  assert.deepEqual(browseSongs([alternate], state), [alternate])
  assert.deepEqual(browseSongs(matches, { queue: [alternate] }), [alternate])
  assert.deepEqual(browseSongs(matches, { queue: [], current: alternate }), [alternate])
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
  assert.deepEqual(songCategories.flat().sort(), Object.keys(groups.歌曲).sort())
  const categories = Object.values(groups).flatMap((group) => Object.keys(group))
  assert.equal(categories.length, new Set(categories).size)
  for (const [type, list] of Object.entries(groups)) {
    for (const entries of Object.values(list)) {
      const names = new Set()
      for (const item of entries) {
        if (type === '歌曲') assert.ok(Array.isArray(item) && item.length === 3 && item[1].trim())
        const name = type === '歌曲' ? item[0] : item
        assert.ok(validQuery(name) && name.trim() === name)
        names.add(name.normalize('NFKC').toLowerCase())
      }
      assert.equal(names.size, entries.length)
      assert.ok(names.size > 200)
      if (type === '歌手')
        assert.equal(new Set(entries.map((n) => portraits[n])).size, entries.length)
    }
  }
})

test('paged picks contain over three thousand distinct titles and valid image identifiers', () => {
  const titles = new Set()
  const mid = /^[a-zA-Z0-9]{14}$/
  for (const [title, artist, album] of Object.values(groups.歌曲).flat()) {
    assert.doesNotMatch(title, /^(歌曲|演唱)[：:]/)
    const normalized = sify(title.normalize('NFKC'))
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '')
    assert.ok(normalized && !titles.has(normalized), title)
    titles.add(normalized)
    assert.match(album, mid, artist)
  }
  assert.ok(titles.size > 3000)
  const artists = new Set(Object.values(groups.歌手).flat())
  assert.deepEqual(new Set(Object.keys(portraits)), artists)
  for (const name of artists) assert.match(portraits[name], mid, name)
})

test('the host shares preset results across phones for one hour and respects search context', async (t) => {
  stopSearches()
  t.after(stopSearches)
  let time = 10000
  t.mock.method(Date, 'now', () => time)
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url !== '/api/search') return Response.json({ items: [], query: { pages: [] } })
    requests++
    return Response.json({ tracks: [{ id: 'yt:TestVideo01', title: '测试' }] })
  })
  const replies = []
  const query = async (q, mv = false, enabled = ['yt'], region = 'cn', lang = 'zh') => {
    const peer = searchFor({ send: (m) => replies.push(m) }, () => {})
    const start = replies.length
    await peer.run({ q, mv, id: start + 1 }, enabled, region, lang)
    assert.equal(replies.at(-1).id, start + 1)
    assert.equal(replies.at(-1).done, true)
    assert.equal(replies.slice(start).flatMap((m) => m.tracks)[0].title, '测试')
  }
  await query('晴天')
  time += 3599999
  await query('晴天')
  assert.equal(requests, 1)
  time++
  await query('晴天')
  await query('晴天', true)
  await query('晴天', false, ['yt', 'am'])
  await query('晴天', false, ['yt'], 'us')
  await query('晴天', false, ['yt'], 'cn', 'en')
  assert.equal(requests, 6)
  for (const q of ['周杰伦', '周杰伦', '非推荐词', '非推荐词']) await query(q)
  assert.equal(requests, 9)
  stopSearches()
  await query('周杰伦')
  assert.equal(requests, 10)
})

test('failed, partial, cancelled and empty searches never replace a later successful result', async (t) => {
  stopSearches()
  t.after(stopSearches)
  const tracks = [{ id: 'am:12', title: '测试' }]
  const replies = []
  const sender = () => searchFor({ send: (m) => replies.push(m) }, () => {})
  const request = { id: 1, q: '周杰伦' }
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    switch (++calls) {
      case 1:
        return new Response(null, { status: 429 })
      case 2:
        throw Error('offline')
      case 3:
        return Response.json({ tracks, partial: true })
      case 4:
        return Response.json({ tracks: [] })
      default:
        return Response.json({ tracks })
    }
  })
  for (let i = 0; i < 4; i++) await sender().run(request, ['am'])
  const phone = sender()
  const pending = phone.run(request, ['am'])
  phone.cancel()
  await pending
  assert.equal(replies.length, 4)
  assert.ok(replies[0].limited && replies[1].partial && replies[2].partial)
  for (let i = 0; i < 2; i++) await sender().run(request, ['am'])
  assert.equal(calls, 6)
  assert.equal(replies.at(-1).partial, false)
})

test('both READMEs report the current distinct song and artist counts', () => {
  const songs = Object.values(groups.歌曲).flat()
  const artists = new Set(Object.values(groups.歌手).flat())
  for (const file of ['README.zh.md', 'README.md']) {
    const text = readFileSync(file, 'utf8')
    for (const n of [songs.length, artists.size])
      assert.ok(text.includes(n.toLocaleString('en-US')), file)
  }
})
