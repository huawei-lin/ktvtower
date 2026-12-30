import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clearYouTubeKey,
  loadYouTubeKey,
  resetLocalYouTubeCache,
  saveYouTubeKey,
  searchYouTubeLocal,
  validYouTubeKey,
} from '../frontend/room/youtube.js'

function mockStorage() {
  const store = new Map()
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  }
}

test('local YouTube key validates, persists in localStorage, queries Google directly, caches and respects quota cooldown', async (t) => {
  const originalStorage = globalThis.localStorage
  globalThis.localStorage = mockStorage()
  t.after(() => {
    globalThis.localStorage = originalStorage
    resetLocalYouTubeCache()
  })

  assert.equal(validYouTubeKey('short'), false)
  assert.equal(validYouTubeKey('has spaces inside key 1234567890'), false)
  assert.equal(validYouTubeKey('test-youtube-key-1234567890'), true)

  assert.equal(loadYouTubeKey(), '')
  assert.equal(saveYouTubeKey('bad'), false)
  assert.equal(saveYouTubeKey('  test-youtube-key-1234567890  '), true)
  assert.equal(loadYouTubeKey(), 'test-youtube-key-1234567890')

  const calls = []
  let failQuota = false
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url: String(url), options })
    if (failQuota) return new Response('quotaExceeded', { status: 403 })
    if (String(url).includes('/youtube/v3/search')) {
      const q = new URL(url).searchParams.get('q')
      return Response.json({
        items: [
          {
            id: { videoId: q.includes('伴奏') ? 'TestVideo02' : 'TestVideo01' },
            snippet: { title: q + ' &amp; Official MV' },
          },
        ],
      })
    }
    if (String(url).includes('/youtube/v3/videos')) {
      return Response.json({
        items: [
          { id: 'TestVideo01', contentDetails: { definition: 'hd' } },
          { id: 'TestVideo02', contentDetails: { definition: 'sd' } },
        ],
      })
    }
    throw Error('unexpected url ' + url)
  })

  const first = await searchYouTubeLocal('晴天', new AbortController().signal)
  assert.equal(first.partial, false)
  assert.deepEqual(
    first.tracks.map((x) => [x.id, x.title, x.definition]),
    [
      ['yt:TestVideo01', '晴天 & Official MV', 'hd'],
      ['yt:TestVideo02', '晴天 伴奏 & Official MV', 'sd'],
    ]
  )
  assert.equal(calls[0].options.headers['X-Goog-Api-Key'], 'test-youtube-key-1234567890')
  assert.equal(calls[0].options.referrerPolicy, 'origin')
  assert.equal(calls[0].options.credentials, 'omit')

  const beforeCached = calls.length
  const cached = await searchYouTubeLocal('晴天', new AbortController().signal)
  assert.equal(calls.length, beforeCached)
  assert.equal(cached.tracks.length, 2)

  failQuota = true
  const limited = await searchYouTubeLocal('新歌测试', new AbortController().signal)
  assert.equal(limited.partial, true)
  assert.deepEqual(limited.tracks, [])
  const afterQuota = calls.length
  const duringCooldown = await searchYouTubeLocal('另一首新歌', new AbortController().signal)
  assert.equal(duringCooldown.partial, true)
  assert.equal(calls.length, afterQuota)

  clearYouTubeKey()
  assert.equal(loadYouTubeKey(), '')
  assert.deepEqual(await searchYouTubeLocal('晴天', new AbortController().signal), {
    tracks: [],
    partial: false,
  })
})
