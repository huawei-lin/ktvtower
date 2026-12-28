export function parseLrc(raw) {
  const rows = []
  const offset = Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0) / 1000
  for (const line of raw.split(/\r?\n/)) {
    const re = /\[(\d{1,3}):([0-5]?\d(?:[.:]\d{1,3})?)\]/g
    const text = line.replace(re, '').trim().slice(0, 200)
    for (const [, m, s] of line.matchAll(re)) {
      rows.push({ at: Math.max(0, Number(m) * 60 + Number(s.replace(':', '.')) - offset), text })
    }
  }
  return rows.sort((a, b) => a.at - b.at)
}

export function lines(rows, pos, title) {
  if (!rows.length) return ['', title, '暂无同步歌词']
  const i = rows.findLastIndex((row) => row.at <= pos)
  const next = rows[i + 1]
  const wait = next ? Math.ceil(next.at - pos) : 0
  return [
    rows[i - 1]?.text || '',
    rows[i]?.text || (i < 0 ? '前奏' : '间奏') + (wait ? ' · ' + wait : ''),
    next?.text || '',
  ]
}
