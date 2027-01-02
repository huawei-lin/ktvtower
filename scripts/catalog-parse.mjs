import { sify } from 'chinese-conv'
import { media } from '../shared/media.js'
import { buildSongKeySet, hasHan } from '../shared/catalog-keys.js'

const MIN_DURATION_SEC = 90
const MAX_DURATION_SEC = 480

const EXCLUDED_TITLE =
  /\b(?:teaser|trailer|behind\s+the\s+scenes|making\s+of|interview|reaction|shorts?|preview|highlight|medley|mashup|full\s+album|playlist|album\s+trailer|unboxing|vlog|q&a|podcast|live\s+stream|livestream|episode|ep\.?\s*\d+|tour\s+diary|concert\s+film|documentary|announcement|promo)\b|花絮|预告|預告|访谈|訪談|幕后|幕後|合集|串烧|串燒|完整专辑|完整專輯|抢先看|搶先看|发布会|發佈會|記者會|记者会|试听|試聽|集锦|集錦|全碟|精选辑|精選輯|开箱|開箱|专访|專訪/i

const KARAOKE_TITLE =
  /(?:纯|純)?伴奏(?:版)?|卡拉\s*ok(?:版)?|無人聲|无人声|消音版|去人声|去人聲|\b(?:karaoke|instrumental|backing\s+track|off[ -]?vocal|no[ -]?vocals?|ktv|sing[- ]?along)\b/i

const COVER_OR_REMIX =
  /翻唱|翻弹|翻彈|改编版|改編版|\b(?:cover|remix|nightcore|sped\s+up|slowed)\b/i
const PITCH_SHIFTED =
  /\b(?:semitones?|lower\s+key|higher\s+key)\b|升\s*key|降\s*key|升调|升調|降调|降調/i
const NON_MV_TITLE =
  /動態歌詞|动态歌词|歌詞版|歌词版|純歌詞|纯歌词|纯音频|純音頻|音档|音檔|\b(?:lyric\s+video|lyrics?\b|official\s+audio|audio\s+only|visualizer)\b/i
const MV_TITLE =
  /\b(?:official\s+)?(?:music\s+video|mv)\b|\bofficial\s+video\b|音乐录影带|音樂錄影帶/i

const BRACKET_NOISE =
  /\s*(?:\([^)]*(?:official|music\s*video|lyric|lyrics|audio|video|mv|hd|4k|uhd|1080p|720p|karaoke|instrumental|ktv|伴奏|纯伴奏|純伴奏|卡拉|消音|无损|無損|歌词|歌詞|完整版|高清|超清|原调|原調|降key|升key|男声|女声|原版|字幕|高音质|高音質|in\s+the\s+style\s+of|originally\s+performed\s+by|originally\s+by)[^)]*\)|\[[^\]]*(?:official|music\s*video|lyric|lyrics|audio|video|mv|hd|4k|uhd|1080p|720p|karaoke|instrumental|ktv|uvr|伴奏|纯伴奏|純伴奏|卡拉|消音|无损|無損|歌词|歌詞|完整版|高清|超清|原调|原調|降key|升key|原版|字幕|高音质|高音質)[^\]]*\]|【[^】]*(?:official|mv|hd|4k|伴奏|伴唱|纯伴奏|純伴奏|卡拉|消音|歌词|歌詞|完整版|高清|超清|字幕|动态歌词|動態歌詞|原调|原調|ktv|主题曲|主題曲|片尾曲|插曲|片头曲|片頭曲)[^】]*】)/gi

const TRAILING_NOISE =
  /\s*(?:[-|｜/]\s*)?(?:official\s+(?:music\s+|lyric\s+|hd\s+)?video|official\s+audio|official\s+mv|music\s+video|lyric\s+video|karaoke\s+version|karaoke\s+with\s+lyrics|with\s+lyrics\s+on\s+screen|lyrics\s+on\s+screen|with\s+lyrics|lyrics?|instrumental|backing\s+track|ktv\s*版?|mv\s*完整版|官方完整版\s*mv|官方\s*mv|完整版\s*mv|高畫質|高画质|高清版|高清|超清|動態歌詞|动态歌词|歌詞版|歌词版|純伴奏|纯伴奏|伴奏版|伴奏|卡拉\s*ok|4k|1080p|720p|hd)\s*$/gi

export function decodeHtmlEntities(text) {
  return String(text || '')
    .replaceAll('&amp;', '&')
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
}

export function parseIsoDuration(iso) {
  if (typeof iso !== 'string') return 0
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/)
  if (!m) return 0
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)
}

export function isExcludedVideoTitle(title) {
  return EXCLUDED_TITLE.test(String(title || '').normalize('NFKC'))
}

function cleanSegment(text) {
  let out = String(text || '')
    .normalize('NFKC')
    .replace(BRACKET_NOISE, ' ')
    .trim()
  for (let i = 0; i < 4; i++) {
    const next = out.replace(TRAILING_NOISE, '').trim()
    if (next === out) break
    out = next
  }
  return out
    .replace(/^[\s\-–—|｜:：/]+|[\s\-–—|｜:：/]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractAliasesFromName(raw) {
  const aliases = []
  const cleaned = cleanSegment(raw)
  if (hasHan(cleaned) && /[a-z]/i.test(cleaned)) {
    const han = cleaned.replace(/[^\p{Script=Han}]+/gu, '').trim()
    const latin = cleaned
      .replace(/[^a-z0-9\s.'-]+/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (han && latin.length >= 2) {
      aliases.push(latin)
      return { name: sify(han), aliases }
    }
  }
  return { name: hasHan(cleaned) ? sify(cleaned) : cleaned, aliases }
}

function extractSongTitle(raw) {
  const cleaned = cleanSegment(raw)
  if (!cleaned) return { title: '', aliases: [] }
  // For CJK titles that append an English translation (e.g. "告白气球 Love Confession"),
  // keep the primary CJK title for clean display.
  if (hasHan(cleaned)) {
    const match = cleaned.match(
      /^([\p{Script=Han}0-9·・\s]{1,28}?)\s+([A-Za-z][A-Za-z0-9\s'!?.,-]{2,})$/u
    )
    if (match) return { title: sify(match[1].trim()), aliases: [match[2].trim()] }
    return { title: sify(cleaned), aliases: [] }
  }
  return { title: cleaned, aliases: [] }
}

export function parseTitleAndArtist(rawTitle, channel = {}) {
  const decoded = decodeHtmlEntities(rawTitle)
    .normalize('NFKC')
    .replace(/\s*#[^\s#]+/g, '')
    .trim()
  const aliases = [...(Array.isArray(channel.aliases) ? channel.aliases : [])]
  const finish = (titleRaw, artistRaw, extraAliases = []) => {
    const song = extractSongTitle(titleRaw)
    const artistInfo = extractAliasesFromName(artistRaw)
    const allAliases = [...new Set([...aliases, ...artistInfo.aliases, ...extraAliases])]
    if (!song.title || !artistInfo.name) return null
    return {
      title: song.title.slice(0, 80),
      artist: artistInfo.name.slice(0, 48),
      aliases: allAliases,
    }
  }

  // Channel-specific structured formats observed on curated karaoke channels.
  if (channel.format === 'mmo') {
    // e.g. "誰願放手   陳慧琳〈MMO Bb 調〉" (ignore vocal "〈歌手演唱 ...〉" uploads)
    if (/歌手演唱/i.test(decoded)) return null
    const mmo = decoded.match(/^(.+?)\s{2,}(.+?)\s*〈\s*MMO[^〉]*〉/i)
    if (mmo) return finish(mmo[1], mmo[2])
    if (/〈/.test(decoded)) return null
  }
  if (channel.format === 'karaoke-pipe') {
    // e.g. "Karaoke - 海闊天空 | Beyond【伴奏/伴唱】"
    const core = decoded.replace(/^karaoke\s*[-–—]\s*/i, '')
    const parts = core.split(/\s*[|｜]\s*/).filter(Boolean)
    return parts.length >= 2 ? finish(parts[0], parts[1]) : null
  }
  if (channel.format === 'bullet') {
    // e.g. "Green Day • Boulevard Of Broken Dreams (CC Karaoke / Instrumental) [UVR/SAM]"
    const parts = decoded.split(/\s*[•·]\s*/).filter(Boolean)
    return parts.length >= 2 ? finish(parts.slice(1).join(' - '), parts[0]) : null
  }
  if (channel.format === 'title-artist-tight') {
    // e.g. "（伴奏版）甲乙丙丁-李佳薇《歌词拼音Pinyin lyrics 》【...】"
    const core = decoded
      .replace(/^(?:\([^)]*\)|\[[^\]]*\]|【[^】]*】)\s*/g, '')
      .replace(/[《【][^》】]*[》】]/g, ' ')
      .trim()
    const match = core.match(/^(.+?)\s*[-–—]\s*(.+)$/)
    return match ? finish(match[1], match[2]) : null
  }
  if (channel.format === 'artist-title-tight') {
    // e.g. "[伴奏]黃詩扶-九萬字_C#m"
    const core = decoded
      .replace(/^(?:\([^)]*\)|\[[^\]]*\]|【[^】]*】)\s*/g, '')
      .replace(/_(?:[A-G][#b]?m?|男版|女版|原调|原調)$/i, '')
      .trim()
    const match = core.match(/^(.+?)\s*[-–—]\s*(.+)$/)
    return match ? finish(match[2], match[1]) : null
  }
  if (channel.format === 'space-artist-title') {
    // e.g. "許冠傑 財神到 賀年歌 Karaoke 原版伴奏 清晰無損音樂 Sam Hui"
    const parts = decoded.split(/\s+(?:karaoke|卡拉\s*ok)/i)
    if (parts.length >= 2) {
      const words = parts[0].trim().split(/\s+/).filter(Boolean)
      const tailLatin = parts[1].match(/([A-Za-z][A-Za-z0-9\s.'&-]{1,40})$/)?.[1]?.trim()
      if (words.length >= 2) {
        return finish(words[1], words[0], tailLatin ? [tailLatin] : [])
      }
    }
    return null
  }
  if (channel.format === 'title-artist') {
    // e.g. "HOTEL CALIFORNIA - Eagles (HD Karaoke)"
    const stripped = cleanSegment(decoded)
    const parts = stripped.split(/\s+[-–—]\s+/).filter(Boolean)
    return parts.length >= 2 ? finish(parts[0], parts.slice(1).join(' - ')) : null
  }

  // Pattern 1: CJK bracketed title — e.g. "周杰倫 Jay Chou【告白氣球 Love Confession】Official MV"
  // or "林俊傑 JJ Lin《修煉愛情》官方完整版 MV"
  const bracketMatch = decoded.match(/^(.{0,60}?)[【《「『]([^】》」』]{1,80})[】》」』](.*)$/)
  if (bracketMatch) {
    const before = cleanSegment(bracketMatch[1])
    const inside = bracketMatch[2].trim()
    const after = cleanSegment(bracketMatch[3])
    const insideIsNoise =
      /^(?:official|mv|hd|4k|ktv|伴奏|纯伴奏|純伴奏|卡拉|高清|完整版|歌词|歌詞)/i.test(inside)
    if (!insideIsNoise) {
      const song = extractSongTitle(inside)
      let artistRaw = before || after
      if (!artistRaw && channel.defaultArtist) artistRaw = channel.defaultArtist
      const artistInfo = extractAliasesFromName(artistRaw || channel.defaultArtist || '')
      aliases.push(...artistInfo.aliases)
      if (song.title) {
        return {
          title: song.title.slice(0, 80),
          artist: (artistInfo.name || channel.defaultArtist || '').slice(0, 48),
          aliases: [...new Set(aliases)],
        }
      }
    }
  }

  // Pattern 2: "Title (In the Style of Artist)" or "Title (Originally Performed by Artist) [Karaoke]"
  const styleMatch = decoded.match(
    /^(.+?)\s*(?:\(|\[)?(?:in\s+the\s+style\s+of|originally\s+performed\s+by|originally\s+by)\s+([^)\]]+?)(?:\)|\])(?:\s+.*)?$/i
  )
  if (styleMatch) {
    const song = extractSongTitle(styleMatch[1])
    const artistInfo = extractAliasesFromName(styleMatch[2])
    aliases.push(...artistInfo.aliases)
    if (song.title && artistInfo.name) {
      return {
        title: song.title.slice(0, 80),
        artist: artistInfo.name.slice(0, 48),
        aliases: [...new Set(aliases)],
      }
    }
  }

  // Pattern 3: Delimited "Artist - Title" (or "Title - Artist" on some karaoke channels)
  const stripped = cleanSegment(decoded)
  const parts = stripped.split(/\s+[-–—|｜]\s+/).filter(Boolean)
  if (parts.length >= 2) {
    const first = parts[0]
    const second = parts.slice(1).join(' - ')
    // If channel has a fixed official artist and first segment matches it, second is title.
    if (channel.defaultArtist) {
      const defNorm = sify(channel.defaultArtist).toLowerCase()
      const firstNorm = sify(first).toLowerCase()
      const secondNorm = sify(second).toLowerCase()
      if (firstNorm.includes(defNorm) || aliases.some((a) => firstNorm.includes(a.toLowerCase()))) {
        const song = extractSongTitle(second)
        return {
          title: song.title.slice(0, 80),
          artist: sify(channel.defaultArtist).slice(0, 48),
          aliases: [...new Set(aliases)],
        }
      }
      if (
        secondNorm.includes(defNorm) ||
        aliases.some((a) => secondNorm.includes(a.toLowerCase()))
      ) {
        const song = extractSongTitle(first)
        return {
          title: song.title.slice(0, 80),
          artist: sify(channel.defaultArtist).slice(0, 48),
          aliases: [...new Set(aliases)],
        }
      }
    }
    const artistInfo = extractAliasesFromName(first)
    const song = extractSongTitle(second)
    aliases.push(...artistInfo.aliases)
    if (song.title && artistInfo.name) {
      return {
        title: song.title.slice(0, 80),
        artist: artistInfo.name.slice(0, 48),
        aliases: [...new Set(aliases)],
      }
    }
  }

  // Pattern 4: Official artist channel with bare song title ("Anti-Hero (Official Music Video)")
  if (channel.defaultArtist) {
    const song = extractSongTitle(stripped)
    if (song.title) {
      return {
        title: song.title.slice(0, 80),
        artist: sify(channel.defaultArtist).slice(0, 48),
        aliases: [...new Set(aliases)],
      }
    }
  }

  return null
}

export function parseYouTubeEntry(video, channel = {}) {
  const vid = video?.id
  if (typeof vid !== 'string' || !media('yt:' + vid, 'ok')) return null
  if (video.status?.embeddable !== true) return null
  if (video.status?.privacyStatus && video.status.privacyStatus !== 'public') return null

  const duration = parseIsoDuration(video.contentDetails?.duration)
  if (duration < MIN_DURATION_SEC || duration > MAX_DURATION_SEC) return null

  const rawTitle = decodeHtmlEntities(video.snippet?.title || '')
  if (!rawTitle || isExcludedVideoTitle(rawTitle)) return null
  if (COVER_OR_REMIX.test(rawTitle) || PITCH_SHIFTED.test(rawTitle)) return null

  let edition = channel.edition === 'karaoke' ? 'karaoke' : 'original'
  if (channel.mixedEdition) {
    edition = KARAOKE_TITLE.test(rawTitle) ? 'karaoke' : 'original'
  } else if (edition === 'original' && KARAOKE_TITLE.test(rawTitle)) {
    edition = 'karaoke'
  }

  const parsed = parseTitleAndArtist(rawTitle, channel)
  if (!parsed || !parsed.title || !parsed.artist) return null

  const hd = video.contentDetails?.definition === 'hd' ? 1 : 0
  const prio = Number.isInteger(channel.prio) ? channel.prio : 80
  const mv =
    edition === 'original' && !NON_MV_TITLE.test(rawTitle) && MV_TITLE.test(rawTitle) ? 1 : 0

  return {
    vid,
    title: parsed.title,
    artist: parsed.artist,
    aliases: parsed.aliases,
    edition,
    mv,
    hd,
    prio,
  }
}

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
