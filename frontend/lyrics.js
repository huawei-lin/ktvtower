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
export const demoLrc = `[00:00.00]路灯一盏一盏亮起来
[00:05.00]把今晚唱给海风听
[00:10.00]等远处的船慢慢靠近
[00:15.00]你用手指画了一颗星
[00:20.00]落进我杯里的倒影
[00:25.00]把今晚唱给海风听
[00:30.00]浪花追着我们的脚印
[00:35.00]走过拐角那家旧影院
[00:40.00]天边还有一点橘红色
[00:45.00]刚好够照亮回家的路`
