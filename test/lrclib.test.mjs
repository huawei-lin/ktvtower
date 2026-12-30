import assert from 'node:assert/strict'
import { test } from 'node:test'
import { signature, matchedLines, synchronizedLyrics } from '../frontend/room/lrclib.js'

const track = { provider: 'yt', artist: 'YouTube', title: '样例（卡拉 OK） · 测试员' }
const row = {
  trackName: '樣例',
  artistName: '測試員',
  duration: 100,
  syncedLyrics: '[00:10.00]标记 1',
}
test('LRCLIB identifies labeled versions and picks the closest timed match', () => {
  const info = signature(track)
  assert.deepEqual(info, { title: '样例', artist: '测试员' })
  assert.equal(signature({ ...track, title: '无歌手' }), undefined)
  assert.equal(signature({ ...track, rows: [{ at: 0, text: '标记' }] }), undefined)
  assert.deepEqual(matchedLines([row], info, 102), [{ at: 10, text: '标记 1' }])
  const wrong = [
    { ...row, artistName: '其他人' },
    { ...row, trackName: '样例 live' },
    { ...row, instrumental: true },
    { ...row, duration: 103 },
    { ...row, syncedLyrics: '没有时间' },
    { ...row, syncedLyrics: null },
    { ...row, syncedLyrics: '[12:00]超时' },
  ]
  assert.deepEqual(matchedLines(wrong, info, 100), [])
  assert.deepEqual(
    matchedLines([row, { ...row, duration: 101, syncedLyrics: '[00:20]标记 2' }], info, 101),
    [{ at: 20, text: '标记 2' }]
  )
})
test('LRCLIB skips invalid timing, cancels obsolete replies, never polls failed requests', async (t) => {
  let resolve,
    changes = 0
  const calls = t.mock.method(globalThis, 'fetch', async (url) => {
    if (new URL(url).searchParams.get('track_name') === '失败') throw Error('offline')
    return new Promise((r) => {
      resolve = r
    })
  })
  const events = []
  const captions = synchronizedLyrics(
    () => changes++,
    (type, code) => events.push([type, code])
  )
  captions.read(track, 0)
  assert.equal(calls.mock.calls.length, 0)
  captions.read(track, 100)
  captions.read(track, 100)
  assert.equal(calls.mock.calls.length, 1)
  captions.clear()
  assert.ok(calls.mock.calls[0].arguments[1].signal.aborted)
  resolve(Response.json([row]))
  const other = { ...track, title: '失败 · 测试员' }
  captions.read(other, 100)
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(captions.read(other, 100), [])
  assert.equal(calls.mock.calls.length, 2)
  assert.equal(changes, 0)
  assert.deepEqual(events, [['lyrics_err', undefined]])
})
