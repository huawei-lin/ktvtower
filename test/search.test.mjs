import { test } from 'node:test'
import { searchFor } from '../frontend/room/online.js'
import assert from 'node:assert/strict'
import { media, artwork, frameURL } from '../shared/media.js'
import { mediaRequest, resetYouTubeCache } from '../backend/services/media.js'
import { searchSongs } from '../frontend/room/search.js'
import groups from '../frontend/room/songbook.json' with { type: 'json' }

test('songbook never includes media URLs, malformed or duplicate IDs', () => {
  const all = groups.flatMap((g) => g.songs)
  assert.equal(searchSongs([]).length, all.length)
  assert.equal(new Set(groups.map((group) => group.artist)).size, groups.length)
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
      ['yt']
    )
  }
  assert.equal(searchSongs([], '林俊傑 她說')[0].title, '她说')
  const original = { id: 'silence', title: '测试曲目', artist: 'KTV Tower', lyrics: true }
  assert.deepEqual(
    searchSongs([original], '测试', 'lyrics').map((t) => t.id),
    ['silence']
  )
  const edition = searchSongs([], '光年之外')[0]
  assert.equal(searchSongs([edition], '光年之外').length, searchSongs([], '光年之外').length)
  assert.ok(!searchSongs([], '无此候选曲目').length)
})
test('optional external search requires a configured key and only returns valid public IDs and titles', async (t) => {
  resetYouTubeCache()
  const search = (env, q = 'test') =>
    mediaRequest(new Request('https://example.org/api/youtube?q=' + encodeURIComponent(q)), env)
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (new URL(url).pathname.endsWith('/videos')) {
      assert.equal(new URL(url).searchParams.get('id'), 'TestVideo01')
      assert.equal(options.headers['X-Goog-Api-Key'], 'test-key')
      return Response.json({ items: [{ id: 'TestVideo01', contentDetails: { definition: 'hd' } }] })
    }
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
  const reply = await search({ YOUTUBE_API_KEY: 'test-key' }, 'Test  Query')
  assert.equal(reply.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual((await reply.json()).tracks, [
    { ...media('yt:TestVideo01', 'A & B'), definition: 'hd' },
  ])
  const callsAfterFirst = mock.mock.calls.length
  const cached = await search({ YOUTUBE_API_KEY: 'test-key' }, '  test query ')
  assert.equal(cached.headers.get('Cache-Control'), 'no-store')
  assert.equal(mock.mock.calls.length, callsAfterFirst)
  assert.deepEqual((await cached.json()).tracks, [
    { ...media('yt:TestVideo01', 'A & B'), definition: 'hd' },
  ])
})

test('YouTube search enters cooldown after quota exhaustion while still serving cached queries', async (t) => {
  resetYouTubeCache()
  const search = (q) =>
    mediaRequest(new Request('https://example.org/api/youtube?q=' + encodeURIComponent(q)), {
      YOUTUBE_API_KEY: 'test-key',
    })
  let upstreamCalls = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    upstreamCalls++
    const u = new URL(url)
    if (u.pathname.endsWith('/videos'))
      return Response.json({ items: [{ id: 'TestVideo01', contentDetails: { definition: 'hd' } }] })
    if (u.searchParams.get('q') === 'hit')
      return Response.json({
        items: [{ id: { videoId: 'TestVideo01' }, snippet: { title: 'Cached MV' } }],
      })
    return new Response(JSON.stringify({ error: { errors: [{ reason: 'quotaExceeded' }] } }), {
      status: 403,
    })
  })
  assert.equal((await search('hit')).status, 200)
  const afterHit = upstreamCalls
  assert.equal((await search('exhausted')).status, 502)
  const afterQuota = upstreamCalls
  assert.equal(afterQuota, afterHit + 1)
  assert.equal((await search('another-uncached')).status, 502)
  assert.equal(upstreamCalls, afterQuota)
  const stillCached = await search('HIT')
  assert.equal(stillCached.status, 200)
  assert.equal((await stillCached.json()).tracks[0].id, 'yt:TestVideo01')
  assert.equal(upstreamCalls, afterQuota)
  resetYouTubeCache()
})

test('metadata search forwards only the query to selected providers and handles partial failure', async (t) => {
  resetYouTubeCache()
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const u = new URL(url)
    calls.push(u.hostname)
    if (u.hostname === 'karaokenerds.com') {
      assert.equal(options.cache, 'no-store')
      assert.equal(options.headers, undefined)
    } else {
      assert.deepEqual(options.headers, { 'X-Goog-Api-Key': 'test-yt-key' })
    }
    assert.equal(options.redirect, 'manual')
    assert.ok(!url.includes('private'))
    if (u.hostname === 'karaokenerds.com')
      return new Response(
        '<select name="webFilter"></select><tr class="group"><a href="/Song/Hello/Artist/id/">...</a><a href="https://www.youtube.com/watch?v=TestVideo01">...</a></tr>'
      )
    assert.equal(u.hostname, 'www.googleapis.com')
    if (u.pathname.endsWith('/videos'))
      return Response.json({
        items: [
          {
            id: 'TestVideo02',
            status: { embeddable: true },
            contentDetails: { definition: 'hd', duration: 'PT3M30S' },
          },
        ],
      })
    if (u.searchParams.get('q').startsWith('Error')) throw Error('provider unavailable')
    return Response.json({
      items: [
        {
          id: { videoId: 'TestVideo02' },
          snippet: { title: 'Hello Official', channelTitle: 'Artist' },
        },
        { id: { videoId: 'bad' }, snippet: { title: 'bad' } },
      ],
    })
  })
  const search = (q, enabled, env = { YOUTUBE_API_KEY: 'test-yt-key' }) =>
    mediaRequest(
      new Request('https://example.org/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: 'private' },
        body: JSON.stringify({ q, enabled, room: 'private' }),
      }),
      env
    )
  for (const q of ['', '   ', 123, '#r=abc', 'https://example.com', 'x'.repeat(81)])
    assert.equal((await search(q)).status, 400)
  assert.equal(calls.length, 0)
  assert.deepEqual((await (await search('Hello', ['qq', 'jm', 'sp'])).json()).tracks, [])
  assert.equal(calls.length, 0)
  const response = await search('Hello', ['qq', 'jm', 'sp', 'yt'])
  assert.ok(!calls.some((host) => host.endsWith('qq.com') || host.includes('jamendo')))
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(
    (await response.json()).tracks.map((x) => x.id),
    ['yt:TestVideo01', 'yt:TestVideo02']
  )
  assert.equal((await (await search('Error', ['yt'])).json()).partial, true)
  calls.length = 0
  await search('Hello', ['yt'], {})
  assert.deepEqual(calls, ['karaokenerds.com'])
  assert.throws(() => frameURL('qq:TestVideo01'))
  assert.equal(artwork('qq:TestVideo01'), undefined)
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
        { id: 'qq:TestVideo01', title: 'retired' },
        { id: 'am:12', title: q, stream: 'private' },
        { id: 'yt:TestVideo01', title: 'disabled' },
      ],
    })
  })
  const a = searchFor({ send: (x) => first.push(x) }, () => {})
  const b = searchFor({ send: (x) => second.push(x) }, () => {})
  const job = a.run({ id: 1, q: 'first' }, ['am'])
  await b.run({ id: 1, q: 'second' }, ['am'])
  a.cancel()
  finish()
  await job
  assert.deepEqual(first, [])
  assert.equal(second[0].tracks.length, 1)
  assert.equal(second[0].tracks[0].title, 'second')
  assert.equal(second[0].tracks[0].stream, undefined)
  assert.ok(second[0].done)
})

test('one VocaDB result keeps eligible editions and deduplicates IDs', async (t) => {
  const replies = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (!url.startsWith('https://vocadb.net/')) return Response.json({ tracks: [] })
    return Response.json({
      items: [
        {
          name: '合唱',
          artistString: '测试',
          pvs: [
            { service: 'Bilibili', pvId: 'BV1test00001' },
            { service: 'Youtube', pvId: 'TestVideo01' },
            { service: 'Youtube', pvId: 'TestVideo01' },
            { disabled: true, service: 'Youtube', pvId: 'TestVideo02' },
            { service: 'Youtube', pvId: 'TestVideo03' },
          ],
        },
      ],
    })
  })
  const job = searchFor({ send: (msg) => replies.push(...msg.tracks) }, () => {})
  await job.run({ q: '合唱', id: 1 }, ['bv', 'yt'])
  const editions = replies.map((t) => ({ ...media(t.id, t.title), artist: t.artist }))
  assert.deepEqual(
    searchSongs([], '合唱', 'all', editions)
      .filter((t) => t.id.includes('est'))
      .map((t) => t.provider),
    ['yt', 'yt']
  )
  assert.ok(!searchSongs([], '合唱', 'all', editions).some((t) => t.provider === 'bv'))
})

test('same title prefers HD to unknown and SD, but keeps available fallback editions', () => {
  const tracks = ['sd', undefined, 'hd'].map((definition, i) => ({
    ...media('yt:TestVideo0' + i, '同名测试 Official MV'),
    definition,
  }))
  const matches = searchSongs([], '同名测试', 'mv', tracks)
  assert.deepEqual(
    matches.map((t) => t.definition),
    ['hd', undefined, 'sd']
  )
})

test('accompaniment intent ranks karaoke before alternatives, independent of song name', () => {
  for (const q of [
    '彩虹 伴奏',
    '彩虹伴奏版',
    '卡拉 OK 彩虹',
    '周杰倫 彩虹 KARAOKE',
    'caihong instrumental',
  ]) {
    const list = searchSongs([], q)
    assert.equal(list[0].edition, '伴奏')
    assert.equal(list.at(-1).edition, '其他版本')
  }
  const editions = [
    media('yt:TestVideo01', '夜空 Off Vocal'),
    media('yt:TestVideo02', '夜空'),
    media('yt:TestVideo03', '无关 伴奏'),
  ]
  assert.deepEqual(
    searchSongs([], '夜空 伴奏', 'all', editions).map((x) => x.title),
    ['夜空 Off Vocal', '夜空']
  )
  assert.equal(searchSongs([], '夜空', 'all', editions)[0].edition, undefined)
  assert.equal(searchSongs([], '夜空', 'mv', editions).length, 0)
  assert.equal(searchSongs([], '不存在1234567 伴奏').length, 0)
  assert.ok(!searchSongs([], '彩虹 伴奏', 'lyrics').length)
})

test('a submitted accompaniment search checks the requested version and the base title, with provider filtering and deduplication', async (t) => {
  resetYouTubeCache()
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = new URL(url)
    if (u.hostname === 'karaokenerds.com') {
      calls.push(u.searchParams.get('query'))
      return new Response(
        '<select name="webFilter"></select><tr class="group"><a href="/Song/Fire/Artist/id/">...</a><a href="https://www.youtube.com/watch?v=TestVideo01">...</a></tr>'
      )
    }
    assert.equal(u.hostname, 'www.googleapis.com')
    if (u.pathname.endsWith('/videos'))
      return Response.json({
        items: [
          {
            id: 'TestVideo02',
            status: { embeddable: true },
            contentDetails: { definition: 'hd', duration: 'PT3M30S' },
          },
        ],
      })
    calls.push(u.searchParams.get('q'))
    return Response.json({
      items: [
        {
          id: { videoId: 'TestVideo02' },
          snippet: { title: u.searchParams.get('q'), channelTitle: 'Artist' },
        },
      ],
    })
  })
  const search = async (enabled, q = 'Fire 伴奏', env = { YOUTUBE_API_KEY: 'demo-key' }) =>
    (
      await mediaRequest(
        new Request('https://example.org/api/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ q, enabled }),
        }),
        env
      )
    ).json()
  const both = await search(['yt'])
  assert.deepEqual(calls, ['Fire', 'Fire', 'Fire 伴奏'])
  assert.equal(both.tracks.length, 2)
  assert.equal(searchSongs([], 'Fire 伴奏', 'all', both.tracks)[0].source, 'Karaoke Nerds')
  assert.equal(
    searchSongs([], 'Fire 伴奏', 'mv', both.tracks).filter((t) => t.id.startsWith('yt:Test'))
      .length,
    0
  )
  calls.length = 0
  await search(['yt'], 'Fire 伴奏', {})
  assert.deepEqual(calls, ['Fire'])
  calls.length = 0
  await search(['yt'], '夜空')
  assert.deepEqual(calls, ['夜空', '夜空', '夜空 伴奏'])
  calls.length = 0
  await search(['yt'], 'Moon')
  assert.deepEqual(calls, ['Moon', 'Moon', 'Moon karaoke'])
})

test('version tabs filter both local and remote results and exclude known covers from originals', () => {
  const rows = ['北风', '北风 卡拉OK', '北风 翻唱', '北风 Instrumental'].map((title, i) =>
    media('yt:TestVideo0' + i, title)
  )
  const list = (q, m) => searchSongs([], q, m, rows).map((t) => t.title)
  assert.deepEqual(list('北风 伴奏', 'original'), ['北风'])
  assert.deepEqual(list('北风 原唱', 'karaoke'), ['北风 卡拉OK', '北风 Instrumental'])
  assert.equal(list('北风', 'all').length, 4)
  assert.equal(list('北风 原唱', 'all')[0], '北风')
  assert.equal(list('北风 伴奏', 'all')[0], '北风 卡拉OK')
  assert.equal(list('晴天', 'karaoke').length, 0)

  const curated = [
    {
      ...media('yt:Curated0001', '告白气球'),
      artist: '周杰伦',
      catalogEdition: 'original',
      mv: true,
    },
    {
      ...media('yt:Curated0002', '告白气球'),
      artist: '周杰伦',
      catalogEdition: 'karaoke',
      mv: false,
    },
    {
      ...media('yt:Curated0003', '告白气球 (Official Lyric Video)'),
      artist: '周杰伦',
      catalogEdition: 'original',
      mv: false,
    },
  ]
  assert.deepEqual(
    searchSongs([], 'gbqq', 'karaoke', curated).map((t) => [t.id, t.edition, t.catalogEdition]),
    [['yt:Curated0002', '伴奏', 'karaoke']]
  )
  assert.deepEqual(
    searchSongs([], 'gbqq', 'mv', curated)
      .filter((t) => t.id.startsWith('yt:Curated'))
      .map((t) => [t.id, t.mv]),
    [['yt:Curated0001', true]]
  )
  assert.deepEqual(
    searchSongs([], '周杰倫 告白氣球', 'original', curated)
      .filter((t) => t.id.startsWith('yt:Curated'))
      .map((t) => [t.id, t.catalogEdition, t.mv]),
    [
      ['yt:Curated0001', 'original', true],
      ['yt:Curated0003', 'original', false],
    ]
  )

  // Curated exact and substring matches rank ahead of unverified third-party
  // substring noise, and queued YouTube tracks recover clean title/artist from D1.
  const queued = [{ ...media('yt:ukQMwrq19B8', '晴天 · 周杰伦') }]
  const mixedOnline = [
    { ...media('yt:Parody00001', '《脱葡之光》晴天林 Feat. TST') },
    {
      ...media('yt:4WFtktHYj08', '像雨天像晴天'),
      artist: '汪苏泷',
      catalogEdition: 'karaoke',
      mv: false,
    },
    {
      ...media('yt:ukQMwrq19B8', '晴天'),
      artist: '周杰伦',
      catalogEdition: 'karaoke',
      mv: false,
    },
  ]
  const ranked = searchSongs(queued, '晴天', 'all', mixedOnline)
  assert.deepEqual(
    ranked.map((t) => [t.id, t.title, t.artist]),
    [
      ['yt:DYptgVvkVLQ', '晴天', '周杰伦'],
      ['yt:ukQMwrq19B8', '晴天', '周杰伦'],
      ['yt:4WFtktHYj08', '像雨天像晴天', '汪苏泷'],
      ['yt:Parody00001', '《脱葡之光》晴天林 Feat. TST', 'YouTube'],
    ]
  )
})
