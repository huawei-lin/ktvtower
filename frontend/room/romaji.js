import { toRomaji } from 'wanakana'

// The build supplies a local pronunciation list. This module is loaded only
// when Japanese readings are needed.
const words = new Map(JAPANESE_READINGS.split(' ').map((pair) => pair.split(':')))
words.set('夜風', 'ヨカゼ')
words.set('愛して', 'アイシテ')

const particles = new Map([
  ['は', 'wa'],
  ['へ', 'e'],
  ['を', 'o'],
  ['こんにちは', 'konnichiwa'],
  ['こんばんは', 'konbanwa'],
])
const segmenter =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', { granularity: 'word' }) : null

function romanize(kana) {
  return toRomaji(kana)
    .replace(/aa/g, 'ā')
    .replace(/uu/g, 'ū')
    .replace(/ee/g, 'ē')
    .replace(/o[ou]/g, 'ō')
}

// Match inflected words before splitting kana. Keep doubled consonants and
// volitional endings together, e.g. 走って and 歩こう.
export function romaji(text) {
  const tokens = []
  for (let i = 0; i < text.length;) {
    const rest = text.slice(i)
    if (/^\p{Script=Han}/u.test(rest)) {
      let word = rest.slice(0, 8)
      while (word && !words.has(word)) word = word.slice(0, -1)
      if (word) {
        let sound = words.get(word)
        const next = rest[word.length]
        if (sound.endsWith('ッ') && /^[たてちと]$/.test(next)) {
          word += next
          sound += next
        }
        tokens.push([word, romanize(sound)])
        i += word.length
        continue
      }
    }
    const kana = rest.match(/^[ぁ-ゖァ-ヺー]+/)?.[0]
    if (kana) {
      const parts =
        segmenter && !particles.has(kana) ? segmenter.segment(kana) : [{ segment: kana }]
      for (const { segment } of parts)
        tokens.push([segment, particles.get(segment) || romanize(segment)])
      i += kana.length
      continue
    }
    const original = String.fromCodePoint(text.codePointAt(i))
    tokens.push([original])
    i += original.length
  }
  return tokens
}
