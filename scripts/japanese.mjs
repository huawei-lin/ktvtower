import { readFileSync } from 'node:fs'

// Keep common vocabulary and inflected forms. Omit rare place names, the person and
// organization indexes, grammar matrix and other data used by a full tokenizer.
export function japaneseDictionary() {
  const entries = new Map()
  for (const source of [
    'Noun',
    'Noun.verbal',
    'Noun.demonst',
    'Noun.adjv',
    'Noun.adverbal',
    'Noun.place',
    'Adj',
    'Verb',
    'Adverb',
    'Adnominal',
    'Conjunction',
  ]) {
    const csv = readFileSync('node_modules/mecab-ipadic-seed/lib/dict/' + source + '.csv', 'utf8')
    for (const row of csv.split('\n')) {
      const fields = row.trimEnd().split(',')
      let [word, , , cost] = fields
      if (source === 'Noun.place' && (word.length < 2 || Number(cost) > 7000)) continue
      let sound = fields[12]
      if (fields[9] === '未然ウ接続') {
        word += 'う'
        sound += 'ー'
      }
      if (
        !/^\p{Script=Han}[\p{Script=Han}々ぁ-ゖ]{0,7}$/u.test(word) ||
        !/^[ァ-ヺー]+$/.test(sound)
      )
        continue
      // Prefer the common standalone reading over a bare inflection stem.
      const score = Number(cost) + (source === 'Verb' && word.length === 1 ? 3000 : 0)
      if (!entries.has(word) || score < entries.get(word).score) entries.set(word, { sound, score })
    }
  }
  return Array.from(entries, ([word, { sound }]) => word + ':' + sound).join(' ')
}
