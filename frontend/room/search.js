import { sify } from 'chinese-conv'
import { editionQuery, editionOf, isMv } from '../../shared/edition.js'
import { featured } from './featured.js'
import groups from './songbook.json' with { type: 'json' }
import { media, providers } from '../../shared/media.js'

const compact = (value) =>
  sify(value.normalize('NFKC'))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
const keys = (name, aliases = '') => [
  compact(name),
  ...aliases.split(/\s+/).map(compact).filter(Boolean),
]
const favorites = new Map(featured.map((name, i) => [name, i]))
const catalog = groups.flatMap(({ artist, aliases, songs }) => {
  const singer = keys(artist, aliases)
  return songs.map(([title, id, other]) => {
    const base = {
      ...media(id, title),
      singer,
      names: keys(title, other),
      artist,
      label: title + ' · ' + artist,
    }
    const ed = editionOf(base)
    if (ed === 'original' || ed === 'karaoke') base.catalogEdition = ed
    if (base.provider === 'yt') base.mv = ed === 'original'
    return base
  })
})
const byId = new Map(catalog.map((track) => [track.id, track]))
export const publishedSong = (id) => byId.get(id)
function mergeTracks(tracks, online) {
  const room = tracks
    .filter((t) => !byId.has(t.id))
    .map((t) => ({ ...t, names: keys(t.title), singer: keys(t.artist) }))
  const options = new Map([...room, ...catalog].map((t) => [t.id, t]))
  for (const t of online)
    if (options.has(t.id)) {
      const prev = options.get(t.id)
      const merged = {
        ...prev,
        ...(t.catalogEdition ? { catalogEdition: t.catalogEdition } : {}),
        ...(typeof t.mv === 'boolean' ? { mv: t.mv } : {}),
        ...(t.definition ? { definition: t.definition } : {}),
        ...(t.artwork ? { artwork: t.artwork } : {}),
        ...(t.duration && !prev.duration ? { duration: t.duration } : {}),
      }
      if (
        (prev.provider === 'am' && t.artist && t.artist !== 'Apple Music') ||
        (prev.provider === 'yt' && t.artist && t.artist !== 'YouTube' && prev.artist === 'YouTube')
      ) {
        merged.title = t.title
        merged.artist = t.artist
        merged.label = t.label || t.title + ' · ' + t.artist
        merged.names = keys(t.title)
        merged.singer = keys(t.artist)
      }
      options.set(t.id, merged)
    } else options.set(t.id, { ...t, names: keys(t.title), singer: keys(t.artist) })
  return options
}

function matchRank(item, words) {
  let rank = 0
  const { names, singer } = item
  for (const q of words) {
    if (names.includes(q)) continue
    if (singer.includes(q)) rank += 1
    else if (names.some((key) => key.startsWith(q))) rank += 2
    else if ([...names, ...singer].some((key) => key.includes(q))) rank += 3
    else if ((singer[0] + names[0]).includes(q) || (names[0] + singer[0]).includes(q)) rank += 4
    else return Infinity
  }
  return rank
}

function videoQuality(item) {
  // Prefer confirmed HD. Labels are a weaker signal when a catalog does not
  // publish a definition. Thumbnail dimensions say nothing about the video.
  if (item.definition === 'hd') return 3
  if (item.definition === 'sd') return 0
  const highResolution = /(?:^|[^a-z0-9])(?:4k|8k|2160p|1080p|720p|hd|uhd)(?![a-z0-9])|高清|超清/i
  return highResolution.test(item.title) ? 2 : 1
}

// Keep distinct editions, but never display the same canonical ID twice.
export function searchSongs(tracks, query = '', mode = 'all', online = []) {
  const options = mergeTracks(tracks, online)
  const onlineIds = new Set(online.map((track) => track.id))
  const { title, preference } = editionQuery(query)
  const words = title.trim().split(/\s+/).map(compact).filter(Boolean)
  if (query.trim() && !words.length) return []
  const found = []
  for (const item of options.values()) {
    const mv = isMv(item)
    if (
      (item.provider && !providers.includes(item.provider)) ||
      (mode === 'lyrics' && !item.lyrics) ||
      (mode === 'mv' && !mv)
    )
      continue
    const edition = editionOf(item)
    const filtering = mode === 'original' || mode === 'karaoke'
    if (filtering && mode !== edition) continue
    let rank = matchRank(item, words)
    const curated = !!item.catalogEdition || item.provider === 'am'
    if (onlineIds.has(item.id)) {
      if (curated) {
        if (!Number.isFinite(rank)) rank = 1.5
      } else if (rank <= 2) {
        rank = Math.min(rank, 0.8)
      } else if (Number.isFinite(rank)) {
        rank += 2
      } else if (!preference && !filtering) {
        rank = item.source === 'VocaDB' ? 5 : 4.5
      }
    }
    if (!Number.isFinite(rank)) continue
    const order = item.lyrics ? (words.length ? -1 : 1.5) : (favorites.get(item.title) ?? 100)
    const alternate = !filtering && !!preference && preference !== edition
    const label = alternate ? '其他版本' : edition === 'karaoke' ? '伴奏' : ''
    const catalogEdition =
      item.catalogEdition || (item.provider === 'am' && edition === 'original' ? 'original' : '')
    const decorated =
      label ||
      (catalogEdition && catalogEdition !== item.catalogEdition) ||
      (mv && item.mv !== true)
        ? {
            ...item,
            ...(label ? { edition: label } : {}),
            ...(catalogEdition ? { catalogEdition } : {}),
            ...(mv ? { mv: true } : {}),
          }
        : item
    found.push({
      item: decorated,
      alternate,
      rank,
      order,
      mv,
      quality: videoQuality(item),
    })
  }
  return found
    .sort(
      (a, b) =>
        Number(a.alternate) - Number(b.alternate) ||
        a.rank - b.rank ||
        b.quality - a.quality ||
        a.order - b.order ||
        Number(b.mv) - Number(a.mv)
    )
    .map((x) => x.item)
}
