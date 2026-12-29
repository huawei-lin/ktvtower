import test from 'node:test'
import assert from 'node:assert/strict'
import { displayLyrics } from '../frontend/room/lyric-script.js'
import { lyricSource, lyricInbox } from '../frontend/room/song-sheet.js'
import { japaneseDictionary } from '../scripts/japanese.mjs'
import { loadReadings } from '../frontend/room/lyric-readings.js'

test('simplify Chinese without modifying source rows, timestamps, names or Japanese kanji', () => {
  const source = [
    { at: 0, text: '風鈴與藍色的車' },
    { at: 3.125, text: '聽見風聲' },
    { at: 5, text: '' },
  ]
  const { rows, language } = displayLyrics(source, { title: '示例', artist: '陳奕迅' })
  assert.equal(language, undefined)
  assert.deepEqual(rows, [
    { at: 0, text: '风铃与蓝色的车' },
    { at: 3.125, text: '听见风声' },
    { at: 5, text: '' },
  ])
  assert.equal(source[1].text, '聽見風聲')
  const ja = [
    { at: 0, text: '夜風と歩こう' },
    { at: 3, text: '東京駅' },
  ]
  assert.deepEqual(displayLyrics(ja), { language: 'ja', rows: ja })
})

test('detect versions and exact catalog pairs without judging by artist or traditional script', () => {
  const hint = (title, artist, text = '月光照在路上') =>
    displayLyrics([{ at: 3, text }], { title, artist }).language
  assert.equal(hint('富士山下 · 陳奕迅'), 'yue')
  assert.equal(hint('海闊天空', 'BEYOND'), 'yue')
  assert.equal(hint('海阔天空', '信乐团'), undefined)
  assert.equal(hint('任意（粵語版）', '歌手'), 'yue')
  assert.equal(hint('Lemon', '米津玄師'), 'ja')
  assert.equal(hint('示例', '示例', '我哋一齊行'), 'yue')
  assert.equal(hint('示例（國語版）', '示例', '我哋一齊行'), undefined)
  assert.equal(hint('示例', '示例', '風鈴與藍色的車'), undefined)
})

test('send just one language hint per sheet and drop it with the old revision', () => {
  const source = lyricSource(),
    phone = lyricInbox()
  const rows = Array.from({ length: 66 }, (_, at) => ({ at, text: '我哋聽見風聲' }))
  const sent = []
  const id = source.update(rows)
  phone.select(id)
  phone.read(() => {
    source.send({ send: (part) => sent.push(part) }, id)
    return true
  })
  assert.deepEqual(
    sent.map((p) => p.language),
    ['yue', undefined, undefined]
  )
  for (const part of sent) phone.receive(part)
  assert.equal(phone.language, 'yue')
  assert.equal(phone.read()[0], '我哋听见风声')
  assert.equal(phone.times[65], 65)
  phone.select(source.update([]))
  assert.equal(phone.language, undefined)
  assert.equal(source.display, undefined)
})

test('local readers handle tones, particles and inflections and keep every input character', async () => {
  globalThis.JAPANESE_READINGS = japaneseDictionary()
  const ja = await loadReadings('ja')
  delete globalThis.JAPANESE_READINGS
  const yue = await loadReadings('yue')
  for (const [reader, text, sound] of [
    [ja, '夜風と歩こう', 'yokaze to arukō'],
    [ja, '今日は東京へ行こう', 'kyō wa tōkyō e ikō'],
    [ja, '走っている', 'hashitte iru'],
    [ja, '音楽を聴きたい', 'ongaku o kiki tai'],
    [yue, '星光跟住我哋', 'sing1 gwong1 gan1 zyu6 ngo5 dei6'],
  ]) {
    const tokens = reader(text)
    assert.equal(tokens.map((t) => t[0]).join(''), text)
    assert.equal(tokens.map((t) => t[1]).join(' '), sound)
  }
  for (const reader of [ja, yue]) {
    const mixed = '見 <b>ABC</b> 風，🎶 !! 123'
    assert.equal(
      reader(mixed)
        .map((t) => t[0])
        .join(''),
      mixed
    )
  }
})
