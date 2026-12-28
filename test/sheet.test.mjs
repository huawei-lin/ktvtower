import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lyricInbox, lyricSource } from '../frontend/room/song-sheet.js'

test('request one full lyric sheet, split to fit encrypted transport, ignore obsolete replies', () => {
  const source = lyricSource(),
    phone = lyricInbox()
  const rows = Array.from({ length: 1500 }, (_, at) => ({ at, text: '\x01'.repeat(200) }))
  const revision = source.update(rows)
  assert.equal(source.update(rows), revision)
  const sent = []
  const peer = { send: (msg) => sent.push(msg) }
  phone.select(revision)
  const ask = (id) => {
    source.send(peer, id)
    return true
  }
  assert.equal(phone.read(ask), undefined)
  phone.read(ask)
  assert.equal(sent.length, 47)
  assert.equal(phone.receive(sent.at(-1)), undefined)
  for (const msg of sent) {
    assert.ok(((Buffer.byteLength(JSON.stringify(msg)) + 28) * 4) / 3 < 65536)
    assert.equal(phone.receive(msg), msg.last)
  }
  assert.deepEqual(
    phone.read(ask),
    rows.map((r) => r.text)
  )
  phone.select(source.update([]))
  assert.equal(phone.read(ask), undefined)
  const next = source.update([{ at: 2, text: '标记' }])
  assert.notEqual(next, revision)
  phone.select(next)
  phone.read(ask)
  assert.equal(phone.receive(sent[0]), undefined)
  assert.equal(phone.receive(sent.at(-1)), true)
  assert.deepEqual(phone.read(ask), ['标记'])
})

import { subtitleMatcher } from '../frontend/room/subtitle-match.js'
const markers = ['天空出现白云', '城市交通信息', '今天测试画面', '本机识别文字']
const timeline = markers.map((text, i) => ({ text, at: 10 + 2 * i }))

test('only independent subtitle changes correct early or late timing, even with repeated player ticks', () => {
  for (const delay of [2, -3, 0]) {
    const read = subtitleMatcher(timeline)
    const samples = ['天 空 出 現 白 雲', '城市交通訊息', '今天测试画面', '本机识别文字']
    for (let i = 0; i < samples.length; i++) {
      const now = timeline[i].at + delay + 0.25
      assert.equal(read(samples[i], now), i === 3 ? (delay ? -delay : 0) : undefined)
      assert.equal(read(samples[i], now), undefined)
      assert.equal(read(samples[i], now + 1.5), undefined)
    }
  }
})
test('ignore ambiguous or unrelated captions and discard evidence after a seek or a gap', () => {
  for (const variant of ['duplicate', 'unrelated', 'gap', 'back']) {
    const read = subtitleMatcher(
      variant === 'duplicate' ? [...timeline, { ...timeline[1], at: 14 }] : timeline
    )
    for (const [i, row] of timeline.entries()) {
      const sample = i === 1 && variant === 'unrelated' ? '其他测试标记' : row.text
      assert.equal(read(sample, row.at + 2), undefined)
      if (i === 1 && variant === 'gap') continue
      if (i === 1 && variant === 'back') assert.equal(read(sample, row.at + 1), undefined)
      assert.equal(read(sample, row.at + 3), undefined)
    }
  }
})
