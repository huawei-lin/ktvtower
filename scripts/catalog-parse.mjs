import { buildSongKeySet } from '../shared/catalog-keys.js'
export {
  decodeHtmlEntities,
  isExcludedVideoTitle,
  parseIsoDuration,
  parseOnDemandCandidate,
  parseTitleAndArtist,
  parseYouTubeEntry,
} from '../shared/catalog-parse.js'

export async function createPinyinFn() {
  const { pinyin } = await import('pinyin-pro')
  return (text) => {
    const han = String(text || '').replace(/[^\p{Script=Han}]+/gu, '')
    if (!han) return null
    const full = pinyin(han, { toneType: 'none', type: 'array' })
      .join('')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
    const initials = pinyin(han, { pattern: 'first', toneType: 'none', type: 'array' })
      .join('')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
    return { full, initials }
  }
}

export function buildSongRecords(entries, pinyinFn, verifiedAt = Math.floor(Date.now() / 1000)) {
  const byVid = new Map()
  for (const entry of entries) {
    if (!entry?.vid || !entry.title || !entry.artist) continue
    const prev = byVid.get(entry.vid)
    if (!prev || entry.prio > prev.prio) byVid.set(entry.vid, entry)
  }
  const records = []
  for (const song of byVid.values()) {
    const keys = buildSongKeySet(song, pinyinFn)
    if (!keys.length) continue
    records.push({
      vid: song.vid,
      title: song.title,
      artist: song.artist,
      edition: song.edition,
      mv: song.mv ? 1 : 0,
      hd: song.hd ? 1 : 0,
      prio: song.prio,
      verifiedAt,
      keys,
    })
  }
  return records
}

const sqlString = (value) => "'" + String(value).replaceAll("'", "''") + "'"

export function renderUpsertSql(records) {
  const lines = []
  for (const r of records) {
    lines.push(
      `INSERT INTO songs (vid, title, artist, edition, mv, hd, prio, verified_at) VALUES (${sqlString(r.vid)}, ${sqlString(r.title)}, ${sqlString(r.artist)}, ${sqlString(r.edition)}, ${r.mv}, ${r.hd}, ${r.prio}, ${r.verifiedAt}) ON CONFLICT(vid) DO UPDATE SET title = excluded.title, artist = excluded.artist, edition = excluded.edition, mv = excluded.mv, hd = excluded.hd, prio = excluded.prio, verified_at = excluded.verified_at;`
    )
    lines.push(
      `DELETE FROM song_keys WHERE song_id = (SELECT id FROM songs WHERE vid = ${sqlString(r.vid)});`
    )
    const ed = r.edition === 'karaoke' ? 1 : 0
    for (const k of r.keys) {
      lines.push(
        `INSERT OR IGNORE INTO song_keys (k, ed, prio, song_id) SELECT ${sqlString(k)}, ${ed}, ${r.prio}, id FROM songs WHERE vid = ${sqlString(r.vid)};`
      )
    }
  }
  return lines.join('\n') + (lines.length ? '\n' : '')
}
