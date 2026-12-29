import { sify } from 'chinese-conv'
import groups from './recommendations.json' with { type: 'json' }

const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
const cantonese = /[哋嘅喺咗啲佢嚟噉]|唔[係系好知想使得会會再]|冇[人嘢有]|[我你]係/
const key = (s) =>
  sify(s.normalize('NFKC'))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
const known = new Map()
for (const [category, language] of [
  ['粤语', 'yue'],
  ['日语', 'ja'],
]) {
  for (const [title, artist] of groups.歌曲[category])
    known.set(key(title) + '/' + key(artist), language)
}

// Written Cantonese often looks identical to Mandarin. Prefer an explicit
// edition or an exact song and artist pair over guessing from a singer alone.
function identify(rows, { title = '', artist = '' } = {}) {
  const [name, singer = artist] = title.split(' · ')
  if (/国语|國語|普通[话話]|mandarin/i.test(name)) return
  if (/[粤粵][语語版]|[广廣][东東][话話]|cantonese/i.test(name)) return 'yue'
  if (/日[语語]|日本語|japanese (ver|version)/i.test(name)) return 'ja'
  const language = known.get(key(name) + '/' + key(singer))
  if (language) return language
  if (rows.some(({ text }) => cantonese.test(text))) return 'yue'
  if (kana.test(name) || rows.some(({ text }) => kana.test(text))) return 'ja'
}

export function displayLyrics(rows, track) {
  const language = identify(rows, track)
  return {
    language,
    rows: rows.map(({ at, text }) => ({
      at,
      text: language === 'ja' || kana.test(text) ? text : sify(text),
    })),
  }
}
