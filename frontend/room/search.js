import groups from './songbook.json' with { type: 'json' }
import { media } from '../../shared/media.js'

const compact = (value) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
const keys = (name, aliases = '') => [
  compact(name),
  ...aliases.split(/\s+/).map(compact).filter(Boolean),
]
const featured = [
  '晴天',
  '光年之外',
  '江南',
  '十年',
  '倔强',
  '遇见',
  '勇气',
  '告白气球',
  '后来',
  '小幸运',
  '知足',
  '稻香',
  '演员',
  '童话',
  '朋友',
  '红豆',
  'Perfect',
  'Hello',
  'Love Story',
  'Yellow',
]
const favorites = new Map(featured.map((name, i) => [name, i]))
const catalog = groups.flatMap(({ artist, aliases, songs }) => {
  const singer = keys(artist, aliases)
  return songs.map(([title, id, other]) => ({
    ...media(id, title),
    singer,
    names: keys(title, other),
    artist,
    label: title + ' · ' + artist,
  }))
})
const byId = new Map(catalog.map((track) => [track.id, track]))
export const singers = groups.map((group) => group.artist)
export const publishedSong = (id) => byId.get(id)
const originals = {
  night: '晚風來信 wanfenglaixin wflx',
  neon: '星光 xingguang xg',
  dawn: '藍色海面 lansehaimian lshm',
}
// Keep distinct editions, but never display the same canonical ID twice.
export function searchSongs(tracks, query = '', mode = 'all', online = []) {
  const room = tracks
    .filter((t) => !byId.has(t.id))
    .map((t) => ({ ...t, names: keys(t.title, originals[t.id]), singer: keys(t.artist) }))
  const options = new Map([...room, ...catalog].map((t) => [t.id, t]))
  for (const t of online)
    if (!options.has(t.id))
      options.set(t.id, { ...t, names: keys(t.title), singer: keys(t.artist) })
  const words = query.trim().split(/\s+/).map(compact).filter(Boolean)
  if (query.trim() && !words.length) return []
  const found = []
  for (const item of options.values()) {
    if (
      (mode === 'lyrics' && !item.lyrics) ||
      (mode === 'mv' && !['yt', 'bv', 'qq'].includes(item.provider))
    )
      continue
    let rank = 0
    const { names, singer } = item
    for (const q of words) {
      if (names.includes(q)) continue
      if (singer.includes(q)) rank += 1
      else if (names.some((key) => key.startsWith(q))) rank += 2
      else if ([...names, ...singer].some((key) => key.includes(q))) rank += 3
      else if ((singer[0] + names[0]).includes(q) || (names[0] + singer[0]).includes(q)) rank += 4
      else {
        rank = Infinity
        break
      }
    }
    if (online.some((x) => x.id === item.id))
      rank = Math.min(rank, item.source === 'VocaDB' ? 2.5 : 0.5)
    if (!Number.isFinite(rank)) continue
    const order = item.lyrics
      ? words.length
        ? -1
        : 1.5
      : (favorites.get(item.title) ?? 100) + (item.provider === 'bv' ? 20 : 0)
    found.push({ item, rank, order })
  }
  return found.sort((a, b) => a.rank - b.rank || a.order - b.order).map((x) => x.item)
}
