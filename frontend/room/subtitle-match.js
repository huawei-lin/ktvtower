import { sify } from 'chinese-conv'

const clean = (value) =>
  sify(value.normalize('NFKC'))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
// Conservative edit distance for an OCR typo in a longer line.
function similar(a, b) {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 6) return false
  if (a.length < b.length) return similar(b, a)
  let i = 0
  while (i < b.length && a[i] === b[i]) i++
  return a.slice(i + 1) === b.slice(a.length === b.length ? i + 1 : i)
}

// Only observe transitions between distinct, unambiguous captions. The first
// visible line can already be halfway through, so it is not a timing sample.
export function subtitleMatcher(rows) {
  const lines = rows
    .map((row) => ({ at: row.at, key: clean(row.text) }))
    .filter((row) => row.key.length >= 4)
  let previous,
    lastTime,
    votes = []
  return (text, time) => {
    const key = clean(text)
    const hits = lines.filter((row) => Math.abs(row.at - time) <= 15 && similar(row.key, key))
    const hit = hits.length === 1 ? hits[0] : null
    if (!Number.isFinite(time) || time === lastTime) return
    if (time < lastTime || time - lastTime > 1.6) {
      previous = null
      votes = []
    }
    if (!hit) return
    const before = previous
    const start = lastTime
    lastTime = time
    previous = hit
    if (!before || hit === before) return
    if (before.at >= hit.at) {
      votes = []
      return
    }
    const delta = hit.at - (start + time) / 2
    votes = votes.filter((v) => Math.abs(v.delta - delta) < 0.85 && v.key !== key)
    votes.push({ key, delta })
    if (votes.length < 3) return
    const median = votes.map((v) => v.delta).sort((a, b) => a - b)[1]
    votes = []
    return Math.abs(median) < 0.4 ? 0 : Math.round(median * 10) / 10
  }
}
