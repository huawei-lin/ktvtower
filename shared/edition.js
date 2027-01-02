import { validQuery } from './media.js'

// A version word changes ranking, not the name passed to song directories.
// Keep queries made up only of version words intact (they may be song titles).
const marker =
  /(?:纯|純)?伴奏(?:版)?|卡拉\s*ok(?:版)?|無人聲|无人声|\b(?:karaoke|instrumental|backing\s+track|off[ -]?vocal|no[ -]?vocals?|ktv)\b/gi
export function editionQuery(query) {
  const text = query.normalize('NFKC').trim().replace(/\s+/g, ' ')
  const karaoke = text.match(marker)
  const title = text
    .replace(marker, ' ')
    .replace(/原唱(?:版)?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text === title || !validQuery(title) || !/[\p{L}\p{N}]/u.test(title)) return { title: query }
  return { title, preference: karaoke ? 'karaoke' : 'original' }
}

// Classification uses public metadata only. Verified catalog editions take
// precedence over title heuristics.
const nonMvMarker =
  /(?:纯|純)?伴奏(?:版)?|卡拉\s*ok(?:版)?|無人聲|无人声|消音版|去人声|去人聲|動態歌詞|动态歌词|歌詞版|歌词版|純歌詞|纯歌词|纯音频|純音頻|音档|音檔|\b(?:karaoke|instrumental|backing\s+track|off[ -]?vocal|no[ -]?vocals?|ktv|sing[- ]?along|lyric\s+video|lyrics?\b|official\s+audio|audio\s+only|visualizer)\b/i
const mvMarker =
  /\b(?:official\s+)?(?:music\s+video|mv)\b|\bofficial\s+video\b|音乐录影带|音樂錄影帶/i

export function editionOf(track) {
  if (track?.catalogEdition === 'karaoke' || track?.catalogEdition === 'original')
    return track.catalogEdition
  const title = track.title.normalize('NFKC')
  if (track.source === 'Karaoke Nerds' || title.match(marker)) return 'karaoke'
  if (/翻唱|翻弹|翻彈|改编版|改編版|纯音乐|純音樂|\b(?:cover|remix)\b/i.test(title)) return 'other'
  return 'original'
}

export function isMv(track) {
  if (!track || track.provider !== 'yt') return false
  if (typeof track.mv === 'boolean') return track.mv
  if (track.source === 'Karaoke Nerds' || track.catalogEdition === 'karaoke') return false
  const title = String(track.title || '').normalize('NFKC')
  if (nonMvMarker.test(title)) return false
  return mvMarker.test(title)
}
