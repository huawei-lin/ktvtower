import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { catalogResultLimit } from '../shared/limits.js'
import {
  artistIndexKeys,
  buildSongKeySet,
  parseCatalogQuery,
  titleSuffixKeys,
} from '../shared/catalog-keys.js'
import {
  buildSongRecords,
  createPinyinFn,
  isExcludedVideoTitle,
  parseIsoDuration,
  parseYouTubeEntry,
  renderUpsertSql,
} from '../scripts/catalog-parse.mjs'
import {
  ingestCatalogCandidates,
  pruneCatalog,
  resetCatalogCache,
  searchCatalog,
} from '../backend/services/catalog.js'
import { parseOnDemandCandidate } from '../shared/catalog-parse.js'
import { mediaRequest, resetYouTubeCache } from '../backend/services/media.js'

const schemaSql = readFileSync(
  new URL('../backend/services/catalog-schema.sql', import.meta.url),
  'utf8'
)
const channelsManifest = JSON.parse(
  readFileSync(new URL('../scripts/catalog-channels.json', import.meta.url), 'utf8')
)

function createMockD1(db) {
  let statementCount = 0
  const plans = []
  const runStmt = (sql, args) => {
    statementCount++
    if (/^\s*(?:SELECT|WITH)\b/i.test(sql)) {
      const plan = db
        .prepare('EXPLAIN QUERY PLAN ' + sql)
        .all(...args)
        .map((r) => r.detail)
      plans.push({ sql, plan })
    }
    const results = db.prepare(sql).all(...args)
    return { results, success: true }
  }
  return {
    get statementCount() {
      return statementCount
    },
    get plans() {
      return plans
    },
    resetStats() {
      statementCount = 0
      plans.length = 0
    },
    prepare(sql) {
      return {
        _sql: sql,
        _args: [],
        async all() {
          return runStmt(sql, [])
        },
        bind(...args) {
          return {
            _sql: sql,
            _args: args,
            async all() {
              return runStmt(sql, args)
            },
          }
        },
      }
    },
    async batch(stmts) {
      return stmts.map((stmt) => runStmt(stmt._sql, stmt._args))
    },
  }
}

test('curated channel manifest has unique valid YouTube channel IDs and editions', () => {
  assert.ok(channelsManifest.channels.length >= 20)
  const seen = new Set()
  for (const ch of channelsManifest.channels) {
    assert.match(ch.channelId, /^UC[A-Za-z0-9_-]{20,}$/)
    assert.ok(['karaoke', 'original'].includes(ch.edition))
    assert.ok(!seen.has(ch.channelId), 'Duplicate channelId ' + ch.channelId)
    seen.add(ch.channelId)
  }
})

test('catalog key extraction supports suffixes, 1-char CJK, English words, bilingual artists and pinyin', async () => {
  const pinyinFn = await createPinyinFn()

  assert.deepEqual(titleSuffixKeys('告白气球'), ['t:告白气球', 't:白气球', 't:气球'])
  assert.deepEqual(titleSuffixKeys('枫'), ['t:枫'])
  assert.ok(titleSuffixKeys('Shape of You').includes('t:shapeofyou'))
  assert.ok(titleSuffixKeys('Shape of You').includes('t:you'))
  assert.ok(!titleSuffixKeys('Shape of You').includes('t:ofyou'))

  const artistKeys = artistIndexKeys('周杰倫 Jay Chou', [], pinyinFn)
  for (const expected of ['a:周杰伦', 'a:jaychou', 'a:zhoujielun', 'a:zjl', 'a:jay', 'a:chou'])
    assert.ok(artistKeys.includes(expected), 'Missing artist key ' + expected)

  const songKeys = buildSongKeySet(
    { title: '告白氣球', artist: '周杰倫', aliases: ['Jay Chou'] },
    pinyinFn
  )
  for (const expected of ['t:告白气球', 't:气球', 'p:gaobaiqiqiu', 'i:gbqq', 'a:周杰伦', 'a:zjl'])
    assert.ok(songKeys.includes(expected), 'Missing song key ' + expected)

  const parsed = parseCatalogQuery('周杰倫 告白氣球 伴奏')
  assert.equal(parsed.preference, 'karaoke')
  assert.deepEqual(parsed.tokens, ['周杰伦', '告白气球'])
})

test('YouTube video parser extracts clean titles/artists and rejects noise or non-embeddable videos', () => {
  assert.equal(parseIsoDuration('PT3M45S'), 225)
  assert.equal(parseIsoDuration('PT1H2M3S'), 3723)
  assert.equal(parseIsoDuration('invalid'), 0)
  assert.equal(isExcludedVideoTitle('周杰伦 新歌 幕后花絮'), true)
  assert.equal(isExcludedVideoTitle('Album Trailer (Official)'), true)
  assert.equal(isExcludedVideoTitle('周杰伦 - 晴天 (KTV伴奏版)'), false)

  const jayChannel = channelsManifest.channels.find((c) => c.handle === '@jaychou')
  const taylorChannel = channelsManifest.channels.find((c) => c.handle === '@TaylorSwift')
  const karaokeChannel = channelsManifest.channels.find((c) => c.handle === '@KaraokeForever')
  const enKaraoke = channelsManifest.channels.find((c) => c.handle === '@ZoomKaraokeOfficial')

  const video = (id, title, extra = {}) => ({
    id,
    snippet: { title },
    contentDetails: { duration: 'PT4M12S', definition: 'hd', ...extra.contentDetails },
    status: { embeddable: true, privacyStatus: 'public', ...extra.status },
  })

  const jayMv = parseYouTubeEntry(
    video('bu7nU9Mhpyo', '周杰倫 Jay Chou【告白氣球 Love Confession】Official MV'),
    jayChannel
  )
  assert.equal(jayMv.title, '告白气球')
  assert.equal(jayMv.artist, '周杰伦')
  assert.equal(jayMv.edition, 'original')
  assert.equal(jayMv.mv, 1)
  assert.equal(jayMv.hd, 1)
  assert.ok(jayMv.aliases.includes('Jay Chou'))

  const lyricVideo = parseYouTubeEntry(
    video('LyricVid001', 'Taylor Swift - Anti-Hero (Official Lyric Video)'),
    taylorChannel
  )
  assert.equal(lyricVideo.edition, 'original')
  assert.equal(lyricVideo.mv, 0)

  // Bracketed quality/lyrics descriptors like 【高音質|動態歌詞Lyrics】 must never become the song title.
  const hqLyric = parseYouTubeEntry(
    video(
      'HqLyric0001',
      'Uu - 氣象站台【高音質|動態歌詞Lyrics】♪ 『當天空突然斷了層刮起了風，當你不再等一個人在雨中。』'
    ),
    { edition: 'original', lang: 'zh', priority: 60 }
  )
  assert.equal(hqLyric.title, '气象站台')
  assert.equal(hqLyric.artist, 'Uu')
  assert.equal(hqLyric.mv, 0)

  const ktv = parseYouTubeEntry(
    video('KtvQingTian', '周杰倫 - 晴天 (KTV純伴奏版 / 動態歌詞)'),
    karaokeChannel
  )
  assert.equal(ktv.title, '晴天')
  assert.equal(ktv.artist, '周杰伦')
  assert.equal(ktv.edition, 'karaoke')
  assert.equal(ktv.mv, 0)

  const zoom = parseYouTubeEntry(
    video('ZoomShape01', 'Shape of You (In the Style of Ed Sheeran) [Karaoke Version]'),
    enKaraoke
  )
  assert.equal(zoom.title, 'Shape of You')
  assert.equal(zoom.artist, 'Ed Sheeran')
  assert.equal(zoom.edition, 'karaoke')
  assert.equal(zoom.mv, 0)

  const taylor = parseYouTubeEntry(
    video('b1kbLwvqugk', 'Anti-Hero (Official Music Video)'),
    taylorChannel
  )
  assert.equal(taylor.title, 'Anti-Hero')
  assert.equal(taylor.artist, 'Taylor Swift')
  assert.equal(taylor.edition, 'original')
  assert.equal(taylor.mv, 1)

  // Real-world channel formats observed across curated karaoke channels.
  const mmoOk = parseYouTubeEntry(
    video('MmoTrack001', '誰願放手   陳慧琳〈MMO Bb 調〉'),
    karaokeChannel
  )
  assert.equal(mmoOk.title, '谁愿放手')
  assert.equal(mmoOk.artist, '陈慧琳')
  assert.equal(mmoOk.edition, 'karaoke')
  assert.equal(mmoOk.mv, 0)
  assert.equal(
    parseYouTubeEntry(video('MmoVocal001', '誰願放手   陳慧琳〈歌手演唱 Bb 調〉'), karaokeChannel),
    null
  )

  const jweeChannel = channelsManifest.channels.find((c) => c.handle === '@JweeKaraokeMusic')
  const jweeVocal = parseYouTubeEntry(
    video('JweeVoc0001', '郑中基 《你的眼睛背叛你的心》 Pinyin Lyrics 动态拼音歌词 4k'),
    jweeChannel
  )
  assert.equal(jweeVocal.edition, 'original')
  assert.equal(jweeVocal.mv, 0)
  const jweeKtv = parseYouTubeEntry(
    video(
      'JweeKtv0001',
      '林俊杰 《黑武士》 Pinyin Karaoke Version Instrumental Music 拼音卡拉OK伴奏'
    ),
    jweeChannel
  )
  assert.equal(jweeKtv.edition, 'karaoke')
  assert.equal(jweeKtv.mv, 0)

  const mslChannel = channelsManifest.channels.find((c) => c.handle === '@Msl.Herzt1120')
  const mslKtv = parseYouTubeEntry(
    video('MslKtv00001', '（伴奏版）甲乙丙丁-李佳薇《歌词拼音Pinyin lyrics 》【副歌】'),
    mslChannel
  )
  assert.equal(mslKtv.title, '甲乙丙丁')
  assert.equal(mslKtv.artist, '李佳薇')
  assert.equal(mslKtv.edition, 'karaoke')

  const ccChannel = channelsManifest.channels.find((c) => c.handle === '@CCKaraoke')
  const ccKtv = parseYouTubeEntry(
    video(
      'CcTrack0001',
      'Green Day • Boulevard Of Broken Dreams (CC Karaoke / Instrumental) [UVR/SAM]'
    ),
    ccChannel
  )
  assert.equal(ccKtv.title, 'Boulevard Of Broken Dreams')
  assert.equal(ccKtv.artist, 'Green Day')

  const gdChannel = channelsManifest.channels.find((c) => c.handle === '@guangdongktv3271')
  const gdKtv = parseYouTubeEntry(
    video('GdTrack0001', 'Karaoke - 海闊天空 | Beyond【伴奏/伴唱】#海闊天空 #beyond'),
    gdChannel
  )
  assert.equal(gdKtv.title, '海阔天空')
  assert.equal(gdKtv.artist, 'Beyond')

  const atomicChannel = channelsManifest.channels.find((c) => c.handle === '@AtomicKaraoke')
  const atomicKtv = parseYouTubeEntry(
    video('AtTrack0001', 'HOTEL CALIFORNIA - Eagles (HD Karaoke)'),
    atomicChannel
  )
  assert.equal(atomicKtv.title, 'HOTEL CALIFORNIA')
  assert.equal(atomicKtv.artist, 'Eagles')

  const hkChannel = channelsManifest.channels.find((c) => c.handle === '@hungkongkaraoke')
  const hkKtv = parseYouTubeEntry(
    video('HkTrack0001', '許冠傑 財神到 賀年歌 Karaoke 原版伴奏 清晰無損音樂 Sam Hui'),
    hkChannel
  )
  assert.equal(hkKtv.title, '财神到')
  assert.equal(hkKtv.artist, '许冠杰')
  assert.ok(hkKtv.aliases.includes('Sam Hui'))

  const addenChannel = channelsManifest.channels.find((c) => c.handle === '@addenhua')
  const addenKtv = parseYouTubeEntry(video('AdTrack0001', '[伴奏]黃詩扶-九萬字_C#m'), addenChannel)
  assert.equal(addenKtv.title, '九万字')
  assert.equal(addenKtv.artist, '黄诗扶')

  const zoomClean = parseYouTubeEntry(
    video('ZoomClean01', "Hozier - Nobody's Soldier (Karaoke Version) with Lyrics On Screen"),
    enKaraoke
  )
  assert.equal(zoomClean.title, "Nobody's Soldier")
  assert.equal(
    parseYouTubeEntry(
      video('ZoomShift01', 'Dion - Runaround Sue (Four Semitones Down) (Karaoke Version)'),
      enKaraoke
    ),
    null
  )

  // Reject non-embeddable, short clips, long compilations, teasers, and covers on original channels.
  assert.equal(
    parseYouTubeEntry(video('NoEmbed0001', 'A - B', { status: { embeddable: false } }), jayChannel),
    null
  )
  assert.equal(
    parseYouTubeEntry(
      video('ShortVid001', 'A - B', { contentDetails: { duration: 'PT45S' } }),
      jayChannel
    ),
    null
  )
  assert.equal(
    parseYouTubeEntry(
      video('LongMix0001', 'A - B', { contentDetails: { duration: 'PT45M' } }),
      jayChannel
    ),
    null
  )
  assert.equal(parseYouTubeEntry(video('Teaser00001', '周杰伦 新歌预告 Teaser'), jayChannel), null)
  assert.equal(
    parseYouTubeEntry(video('CoverVid001', 'Someone - 晴天 (Acoustic Cover)'), jayChannel),
    null
  )
})

test('D1 catalog search supports exact, substring, pinyin, initials, 2-word pairs, bounded plans, balanced cap and caching', async () => {
  resetCatalogCache()
  const db = new DatabaseSync(':memory:')
  db.exec(schemaSql)
  const pinyinFn = await createPinyinFn()

  const seed = [
    {
      vid: 'DYptgVvkVLQ',
      title: '晴天',
      artist: '周杰伦',
      aliases: ['Jay Chou'],
      edition: 'original',
      mv: 1,
      hd: 1,
      prio: 95,
    },
    {
      vid: 'KtvQingTian',
      title: '晴天',
      artist: '周杰伦',
      aliases: ['Jay Chou'],
      edition: 'karaoke',
      mv: 0,
      hd: 1,
      prio: 88,
    },
    {
      vid: 'bu7nU9Mhpyo',
      title: '告白气球',
      artist: '周杰伦',
      aliases: ['Jay Chou'],
      edition: 'original',
      hd: 1,
      prio: 95,
    },
    {
      vid: 'KtvQiQiu001',
      title: '告白气球',
      artist: '周杰伦',
      aliases: ['Jay Chou'],
      edition: 'karaoke',
      hd: 1,
      prio: 88,
    },
    {
      vid: 'Feng0000001',
      title: '枫',
      artist: '周杰伦',
      aliases: ['Jay Chou'],
      edition: 'original',
      hd: 1,
      prio: 92,
    },
    {
      vid: 'JGwWNGJdvx8',
      title: 'Shape of You',
      artist: 'Ed Sheeran',
      aliases: [],
      edition: 'original',
      hd: 1,
      prio: 92,
    },
    {
      vid: 'ZoomShape01',
      title: 'Shape of You',
      artist: 'Ed Sheeran',
      aliases: [],
      edition: 'karaoke',
      hd: 1,
      prio: 88,
    },
  ]

  // Add 40 songs for one prolific artist to test balanced finite cap (<= 24) and bounded plans.
  for (let i = 0; i < 25; i++) {
    seed.push({
      vid: 'OrigMany' + String(i).padStart(3, '0'),
      title: '星海漫步' + i,
      artist: '高产歌手',
      aliases: [],
      edition: 'original',
      hd: 1,
      prio: 90 - (i % 5),
    })
  }
  for (let i = 0; i < 15; i++) {
    seed.push({
      vid: 'KaraMany' + String(i).padStart(3, '0'),
      title: '星海伴奏' + i,
      artist: '高产歌手',
      aliases: [],
      edition: 'karaoke',
      hd: 1,
      prio: 85 - (i % 5),
    })
  }

  const records = buildSongRecords(seed, pinyinFn, 1700000000)
  const sql = renderUpsertSql(records)
  db.exec(sql)
  // Upsert SQL must be idempotent on repeated execution.
  db.exec(sql)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM songs').get().n, seed.length)

  const mockD1 = createMockD1(db)
  const events = []
  const observe = (outcome, count) => events.push([outcome, count])
  const env = { CATALOG_DB: mockD1 }

  // 1. Exact title returns both verified original and karaoke without channel source names.
  const qingtian = await searchCatalog('晴天', env, observe)
  assert.deepEqual(
    qingtian.map((t) => [t.id, t.catalogEdition, t.mv, t.source]),
    [
      ['yt:DYptgVvkVLQ', 'original', true, undefined],
      ['yt:KtvQingTian', 'karaoke', false, undefined],
    ]
  )

  // 2. Verify every executed SQL plan uses covering B-Tree indexes with zero table scans or temp sort.
  for (const { sql: stmtSql, plan } of mockD1.plans) {
    for (const step of plan) {
      assert.doesNotMatch(step, /^SCAN\b/, 'Unexpected full scan for: ' + stmtSql + ' -> ' + step)
      assert.doesNotMatch(
        step,
        /TEMP B-TREE/,
        'Unexpected temp sort for: ' + stmtSql + ' -> ' + step
      )
    }
  }

  // 3. Repeat query hits L1 memory cache with zero SQL queries.
  mockD1.resetStats()
  const cached = await searchCatalog('晴天', env, observe)
  assert.equal(mockD1.statementCount, 0)
  assert.equal(cached.length, 2)
  assert.deepEqual(events.at(-1), ['d1_hit', 2])

  // 4. Middle substring ("contains"), 1-char CJK, full pinyin, prefix pinyin, initials, Traditional.
  assert.ok((await searchCatalog('气球', env)).some((t) => t.title === '告白气球'))
  assert.ok((await searchCatalog('枫', env)).some((t) => t.title === '枫'))
  assert.ok((await searchCatalog('qingtian', env)).some((t) => t.title === '晴天'))
  assert.ok((await searchCatalog('gaobai', env)).some((t) => t.title === '告白气球'))
  assert.ok((await searchCatalog('gbqq', env)).some((t) => t.title === '告白气球'))
  assert.ok((await searchCatalog('zjl', env)).some((t) => t.artist === '周杰伦'))
  assert.ok((await searchCatalog('周杰倫', env)).some((t) => t.artist === '周杰伦'))
  assert.ok((await searchCatalog('Jay Chou', env)).some((t) => t.artist === '周杰伦'))

  // 5. Multi-token pairs: artist + title, title + artist, initials + initials, English multi-word.
  for (const q of ['周杰伦 晴天', '晴天 周杰伦', 'zjl qt', 'Jay Chou 晴天', '周杰伦 气球']) {
    const hits = await searchCatalog(q, env)
    assert.ok(hits.length >= 2, 'Expected hits for ' + q)
    assert.equal(hits[0].artist, '周杰伦')
  }
  const shape = await searchCatalog('Ed Sheeran Shape of You', env)
  assert.deepEqual(
    shape.map((t) => t.catalogEdition),
    ['original', 'karaoke']
  )

  // 6. Karaoke preference puts karaoke ahead of original.
  const pref = await searchCatalog('晴天 伴奏', env)
  assert.equal(pref[0].catalogEdition, 'karaoke')

  // 7. Strict finite cap (catalogResultLimit = 24) with balanced original/karaoke slots.
  const capped = await searchCatalog('高产歌手', env)
  assert.equal(capped.length, catalogResultLimit)
  const karaokeCount = capped.filter((t) => t.catalogEdition === 'karaoke').length
  const originalCount = capped.filter((t) => t.catalogEdition === 'original').length
  assert.equal(karaokeCount, 12)
  assert.equal(originalCount, 12)

  // 8. Missing CATALOG_DB returns empty cleanly.
  assert.deepEqual(await searchCatalog('晴天', {}), [])
  resetCatalogCache()
  db.close()
})

test('/api/search serves curated D1 first without calling external YouTube providers', async (t) => {
  resetCatalogCache()
  resetYouTubeCache()
  const db = new DatabaseSync(':memory:')
  db.exec(schemaSql)
  const pinyinFn = await createPinyinFn()
  db.exec(
    renderUpsertSql(
      buildSongRecords(
        [
          {
            vid: 'TestVideo01',
            title: '告白气球',
            artist: '周杰伦',
            aliases: ['Jay Chou'],
            edition: 'karaoke',
            hd: 1,
            prio: 90,
          },
        ],
        pinyinFn,
        1700000000
      )
    )
  )
  const mockD1 = createMockD1(db)
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('upstream fetch should not be called on curated D1 hit')
  })

  const res = await mediaRequest(
    new Request('https://example.org/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: 'gbqq', enabled: ['yt'] }),
    }),
    { CATALOG_DB: mockD1, YOUTUBE_API_KEY: 'test-key' }
  )
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.catalogHit, true)
  assert.equal(fetchMock.mock.callCount(), 0)
  assert.equal(body.tracks.length, 1)
  assert.equal(body.tracks[0].id, 'yt:TestVideo01')
  assert.equal(body.tracks[0].title, '告白气球')
  assert.equal(body.tracks[0].artist, '周杰伦')
  assert.equal(body.tracks[0].catalogEdition, 'karaoke')
  assert.equal(body.tracks[0].source, undefined)

  resetCatalogCache()
  resetYouTubeCache()
  db.close()
})

test('strict 4-gate on-demand ingestion filters noise, preserves curated rows, and speeds up repeat queries', async (t) => {
  resetCatalogCache()
  resetYouTubeCache()
  const db = new DatabaseSync(':memory:')
  db.exec(schemaSql)
  const pinyinFn = await createPinyinFn()
  db.exec(
    renderUpsertSql(
      buildSongRecords(
        [
          {
            vid: 'Curated0001',
            title: '晴天',
            artist: '周杰伦',
            aliases: ['Jay Chou'],
            edition: 'original',
            mv: 1,
            hd: 1,
            prio: 95,
          },
        ],
        pinyinFn,
        1700000000
      )
    )
  )
  const mockD1 = createMockD1(db)

  const makeVideo = (id, title, overrides = {}) => ({
    id,
    snippet: {
      title,
      categoryId: '10',
      channelTitle: 'Music Channel',
      ...overrides.snippet,
    },
    contentDetails: { duration: 'PT3M30S', definition: 'hd', ...overrides.contentDetails },
    status: { embeddable: true, privacyStatus: 'public', ...overrides.status },
    statistics: { viewCount: '150000', ...overrides.statistics },
  })

  // Unit checks for every admission gate.
  assert.equal(
    parseOnDemandCandidate(makeVideo('GoodOrig001', '李白 - 慌啥子嘛 (Official MV)'), '慌啥子嘛')
      ?.edition,
    'original'
  )
  assert.equal(
    parseOnDemandCandidate(makeVideo('GoodKtv0001', '李白 - 慌啥子嘛 (KTV纯伴奏版)'), '慌啥子嘛')
      ?.edition,
    'karaoke'
  )
  assert.equal(
    parseOnDemandCandidate(
      makeVideo('Topic000001', '慌啥子嘛', { snippet: { channelTitle: '李白 - Topic' } }),
      '慌啥子嘛'
    )?.artist,
    '李白'
  )
  // Rejections: non-music category, low views, short/long, non-embeddable, cover/parody, irrelevant.
  assert.equal(
    parseOnDemandCandidate(
      makeVideo('BadCat00001', '李白 - 慌啥子嘛', { snippet: { categoryId: '22' } }),
      '慌啥子嘛'
    ),
    null
  )
  assert.equal(
    parseOnDemandCandidate(
      makeVideo('LowView0001', '李白 - 慌啥子嘛', { statistics: { viewCount: '420' } }),
      '慌啥子嘛'
    ),
    null
  )
  assert.equal(
    parseOnDemandCandidate(
      makeVideo('NoEmbed0002', '李白 - 慌啥子嘛', { status: { embeddable: false } }),
      '慌啥子嘛'
    ),
    null
  )
  assert.equal(
    parseOnDemandCandidate(makeVideo('Cover000001', '路人 - 慌啥子嘛 (翻唱 Cover)'), '慌啥子嘛'),
    null
  )
  assert.equal(
    parseOnDemandCandidate(makeVideo('Parody00001', '搞笑 - 慌啥子嘛 恶搞改词'), '慌啥子嘛'),
    null
  )
  assert.equal(
    parseOnDemandCandidate(makeVideo('Unrelated01', '周杰伦 - 晴天 (Official MV)'), '慌啥子嘛'),
    null
  )

  // Curated row must never be overwritten by on-demand ingestion (ON CONFLICT DO NOTHING).
  const writtenCurated = await ingestCatalogCandidates(
    '晴天',
    [makeVideo('Curated0001', '错误歌手 - 晴天 (KTV伴奏)')],
    { CATALOG_DB: mockD1 }
  )
  assert.equal(writtenCurated, 1)
  const curatedRow = db
    .prepare("SELECT title, artist, prio FROM songs WHERE vid = 'Curated0001'")
    .get()
  assert.equal(curatedRow.artist, '周杰伦')
  assert.equal(curatedRow.prio, 95)

  // End-to-end 0-hit /api/search -> YouTube fallback -> ctx.waitUntil ingest -> next search hits D1.
  let ytFetchCount = 0
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = typeof input === 'string' ? input : input.url
    if (url.startsWith('https://karaokenerds.com/'))
      return new Response('<select name="webFilter"></select>')
    if (url.startsWith('https://www.googleapis.com/youtube/v3/search?')) {
      ytFetchCount++
      return Response.json({
        items: [
          { id: { videoId: 'GoodOrig001' }, snippet: { title: '李白 - 慌啥子嘛 (Official MV)' } },
          { id: { videoId: 'GoodKtv0001' }, snippet: { title: '李白 - 慌啥子嘛 (KTV纯伴奏版)' } },
          { id: { videoId: 'LowView0001' }, snippet: { title: '路人 - 慌啥子嘛' } },
        ],
      })
    }
    if (url.startsWith('https://www.googleapis.com/youtube/v3/videos?')) {
      return Response.json({
        items: [
          makeVideo('GoodOrig001', '李白 - 慌啥子嘛 (Official MV)'),
          makeVideo('GoodKtv0001', '李白 - 慌啥子嘛 (KTV纯伴奏版)'),
          makeVideo('LowView0001', '路人 - 慌啥子嘛', { statistics: { viewCount: '100' } }),
        ],
      })
    }
    throw Error('Unexpected URL ' + url)
  })

  const pending = []
  const ctx = { waitUntil: (promise) => pending.push(promise) }
  const first = await mediaRequest(
    new Request('https://example.org/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: '慌啥子嘛', enabled: ['yt'] }),
    }),
    { CATALOG_DB: mockD1, YOUTUBE_API_KEY: 'test-key' },
    ctx
  )
  assert.equal(first.status, 200)
  const firstBody = await first.json()
  assert.equal(firstBody.catalogHit, false)
  assert.ok(ytFetchCount >= 1)
  await Promise.all(pending)

  // Low-view video was rejected; the 2 valid videos were ingested at prio = 60.
  const ingestedRows = db
    .prepare('SELECT vid, edition, prio FROM songs WHERE prio = 60 ORDER BY vid')
    .all()
  assert.deepEqual(
    ingestedRows.map((r) => [r.vid, r.edition, r.prio]),
    [
      ['GoodKtv0001', 'karaoke', 60],
      ['GoodOrig001', 'original', 60],
    ]
  )

  // Repeat query now hits D1 immediately with zero additional YouTube API requests.
  const beforeSecond = ytFetchCount
  const second = await mediaRequest(
    new Request('https://example.org/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: '慌啥子嘛', enabled: ['yt'] }),
    }),
    { CATALOG_DB: mockD1, YOUTUBE_API_KEY: 'test-key' },
    ctx
  )
  assert.equal(second.status, 200)
  const secondBody = await second.json()
  assert.equal(secondBody.catalogHit, true)
  assert.equal(ytFetchCount, beforeSecond)
  assert.equal(secondBody.tracks.length, 2)

  resetCatalogCache()
  resetYouTubeCache()
  db.close()
})

test('weekly pruneCatalog removes unavailable or non-embeddable videos and orphan keys', async (t) => {
  const db = new DatabaseSync(':memory:')
  db.exec(schemaSql)
  const pinyinFn = await createPinyinFn()
  db.exec(
    renderUpsertSql(
      buildSongRecords(
        [
          {
            vid: 'AliveVid001',
            title: '晴天',
            artist: '周杰伦',
            aliases: [],
            edition: 'original',
            hd: 1,
            prio: 95,
          },
          {
            vid: 'Blocked0001',
            title: '不能嵌入',
            artist: '测试歌手',
            aliases: [],
            edition: 'karaoke',
            hd: 1,
            prio: 60,
          },
          {
            vid: 'Deleted0001',
            title: '已下架歌曲',
            artist: '测试歌手',
            aliases: [],
            edition: 'original',
            hd: 1,
            prio: 60,
          },
        ],
        pinyinFn,
        1600000000
      )
    )
  )
  const mockD1 = createMockD1(db)

  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      items: [
        {
          id: 'AliveVid001',
          contentDetails: { duration: 'PT4M10S' },
          status: { embeddable: true, privacyStatus: 'public' },
        },
        {
          id: 'Blocked0001',
          contentDetails: { duration: 'PT3M30S' },
          status: { embeddable: false, privacyStatus: 'public' },
        },
      ],
    })
  )

  const events = []
  const result = await pruneCatalog(
    { CATALOG_DB: mockD1, YOUTUBE_API_KEY: 'test-key' },
    (outcome, count) => events.push([outcome, count]),
    10
  )
  assert.deepEqual(result, { checked: 3, kept: 1, dropped: 2 })
  assert.deepEqual(events, [['d1_prune', 2]])

  const remaining = db.prepare('SELECT vid, verified_at FROM songs').all()
  assert.equal(remaining.length, 1)
  assert.equal(remaining[0].vid, 'AliveVid001')
  assert.ok(remaining[0].verified_at > 1600000000)

  const orphanKeys = db
    .prepare('SELECT COUNT(*) AS n FROM song_keys WHERE song_id NOT IN (SELECT id FROM songs)')
    .get().n
  assert.equal(orphanKeys, 0)
  db.close()
})

test('D1 read/write quota failures trip cooldown and degrade cleanly to YouTube fallback', async (t) => {
  resetCatalogCache()
  resetYouTubeCache()

  let readCalls = 0
  let writeCalls = 0
  const failingD1 = {
    prepare(sql) {
      return {
        _sql: sql,
        bind() {
          return { _sql: sql }
        },
      }
    },
    async batch(stmts) {
      const isRead = /^\s*(?:SELECT|WITH)\b/i.test(stmts[0]?._sql || '')
      if (isRead) readCalls++
      else writeCalls++
      throw Error('D1_ERROR: daily rows_written quota exceeded')
    },
  }

  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = typeof input === 'string' ? input : input.url
    if (url.startsWith('https://karaokenerds.com/'))
      return new Response('<select name="webFilter"></select>')
    if (url.startsWith('https://www.googleapis.com/youtube/v3/search?')) {
      return Response.json({
        items: [
          { id: { videoId: 'Fallback001' }, snippet: { title: '歌手 - 兜底测试 (Official MV)' } },
        ],
      })
    }
    if (url.startsWith('https://www.googleapis.com/youtube/v3/videos?')) {
      return Response.json({
        items: [
          {
            id: 'Fallback001',
            snippet: { title: '歌手 - 兜底测试 (Official MV)', categoryId: '10' },
            contentDetails: { duration: 'PT3M30S', definition: 'hd' },
            status: { embeddable: true, privacyStatus: 'public' },
            statistics: { viewCount: '50000' },
          },
        ],
      })
    }
    throw Error('Unexpected URL ' + url)
  })

  // 1. D1 read failure degrades silently to YouTube fallback with partial: false and skips write.
  const first = await mediaRequest(
    new Request('https://example.org/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: '兜底测试', enabled: ['yt'] }),
    }),
    { CATALOG_DB: failingD1, YOUTUBE_API_KEY: 'test-key' }
  )
  assert.equal(first.status, 200)
  const body = await first.json()
  assert.equal(body.catalogHit, false)
  assert.equal(body.partial, false)
  assert.equal(body.tracks[0].id, 'yt:Fallback001')
  assert.equal(readCalls, 1)
  assert.equal(writeCalls, 0)

  // 2. Subsequent search while in read cooldown does not slam D1 again.
  const second = await mediaRequest(
    new Request('https://example.org/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: '兜底测试二', enabled: ['yt'] }),
    }),
    { CATALOG_DB: failingD1, YOUTUBE_API_KEY: 'test-key' }
  )
  assert.equal(second.status, 200)
  assert.equal(readCalls, 1)

  // 3. Direct write failure trips write cooldown so repeated ingests skip D1 immediately.
  resetCatalogCache()
  const video = {
    id: 'Fallback001',
    snippet: { title: '歌手 - 兜底测试 (Official MV)', categoryId: '10' },
    contentDetails: { duration: 'PT3M30S', definition: 'hd' },
    status: { embeddable: true, privacyStatus: 'public' },
    statistics: { viewCount: '50000' },
  }
  assert.equal(await ingestCatalogCandidates('兜底测试', [video], { CATALOG_DB: failingD1 }), 0)
  assert.equal(writeCalls, 1)
  assert.equal(await ingestCatalogCandidates('兜底测试', [video], { CATALOG_DB: failingD1 }), 0)
  assert.equal(writeCalls, 1)

  // 4. pruneCatalog evicts oldest on-demand rows past maxOnDemand while keeping curated rows.
  resetCatalogCache()
  const db = new DatabaseSync(':memory:')
  db.exec(schemaSql)
  const pinyinFn = await createPinyinFn()
  db.exec(
    renderUpsertSql(
      buildSongRecords(
        [
          {
            vid: 'CuratedKeep',
            title: '经典',
            artist: '周杰伦',
            aliases: [],
            edition: 'original',
            hd: 1,
            prio: 95,
          },
          {
            vid: 'OnDemandOld',
            title: '旧歌',
            artist: '歌手甲',
            aliases: [],
            edition: 'original',
            hd: 1,
            prio: 60,
          },
          {
            vid: 'OnDemandNew',
            title: '新歌',
            artist: '歌手乙',
            aliases: [],
            edition: 'original',
            hd: 1,
            prio: 60,
          },
        ],
        pinyinFn,
        1700000000
      )
    )
  )
  db.prepare("UPDATE songs SET verified_at = 1600000000 WHERE vid = 'OnDemandOld'").run()
  db.prepare("UPDATE songs SET verified_at = 1750000000 WHERE vid = 'OnDemandNew'").run()
  const mockD1 = createMockD1(db)
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      items: ['CuratedKeep', 'OnDemandOld', 'OnDemandNew'].map((id) => ({
        id,
        contentDetails: { duration: 'PT3M30S' },
        status: { embeddable: true, privacyStatus: 'public' },
      })),
    })
  )
  const pruned = await pruneCatalog(
    { CATALOG_DB: mockD1, YOUTUBE_API_KEY: 'test-key' },
    undefined,
    10,
    1
  )
  assert.equal(pruned.dropped, 1)
  const vids = db
    .prepare('SELECT vid FROM songs ORDER BY vid')
    .all()
    .map((r) => r.vid)
  assert.deepEqual(vids, ['CuratedKeep', 'OnDemandNew'])
  resetCatalogCache()
  resetYouTubeCache()
  db.close()
})
