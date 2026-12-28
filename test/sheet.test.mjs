import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lyricInbox, lyricSource, adjustTiming, lyricSeconds } from '../frontend/room/song-sheet.js'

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

test('phone taps use the latest shared offset and stale song or seek corrections are discarded', () => {
  const p = { sheet: 7, position: 20, duration: 240, offset: 0 }
  const shift = (value, id = 7) => adjustTiming({ value, id }, p, 20)
  p.offset = shift(0.5)
  assert.equal(shift(0.5), 1)
  assert.equal(shift(-0.5), 0)
  assert.equal(shift('reset'), 0)
  assert.equal(shift(0.5, 8), undefined)
  const tap = { position: 19.42, at: 12, previous: 0.5 }
  assert.equal(shift(tap), -7.42)
  for (const value of [
    0.2,
    null,
    {},
    { ...tap, position: 90 },
    { ...tap, previous: 0 },
    { ...tap, at: 500 },
  ])
    assert.equal(shift(value), undefined)
})

test('only one calibration or fine adjustment can win per playback revision', () => {
  const playback = { sheet: 2, position: 10, duration: 100, offset: 0, timingVersion: 3 }
  const align = (value, timingVersion) =>
    adjustTiming({ id: 2, value, timingVersion }, playback, 10)
  const picked = { at: 11, previous: 0, position: 10 }
  assert.equal(align(picked, 3), 1)
  playback.timingVersion++
  playback.offset = 1
  assert.equal(align(-0.5, 3), undefined)
  assert.equal(align(-0.5, 4), 0.5)
  playback.timingVersion += 2
  playback.offset = 0
  assert.equal(align(picked, 3), undefined)
  assert.equal(align(0.5, 3), undefined)
  assert.equal(align(picked, 6), 1)
})

test('paused calibration reaches the chosen line even at fractional player positions', () => {
  for (const raw of [0.089941, 4.7875, 13.45718]) {
    const position = lyricSeconds(raw)
    const playback = { sheet: 4, position, duration: 50, offset: 0, timingVersion: 1 }
    for (const at of [4.8, 4.801]) {
      const value = { at, position, previous: 0 }
      const offset = adjustTiming({ id: 4, value, timingVersion: 1 }, playback, raw)
      assert.equal(lyricSeconds(position + offset), at)
    }
  }
})

test('long gaps use the actual player on confirm and preserve stale revision and seek checks', () => {
  const playback = { sheet: 3, position: 10.25, duration: 100, offset: 0, timingVersion: 2 }
  const value = { at: 15, position: 4, previous: 0, usePlayer: true }
  const cmd = { id: 3, timingVersion: 2, value }
  assert.equal(adjustTiming(cmd, playback, 10.2513), 4.749)
  assert.equal(adjustTiming({ ...cmd, timingVersion: 1 }, playback, 10), undefined)
  assert.equal(adjustTiming(cmd, playback, 48), undefined)
  assert.equal(adjustTiming({ ...cmd, value: { ...value, usePlayer: false } }, playback, 10.25), 11)
})
