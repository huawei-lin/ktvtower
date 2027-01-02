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
export function editionOf(track) {
  if (track?.catalogEdition === 'karaoke' || track?.catalogEdition === 'original')
    return track.catalogEdition
  const title = track.title.normalize('NFKC')
  if (track.source === 'Karaoke Nerds' || title.match(marker)) return 'karaoke'
  if (/翻唱|翻弹|翻彈|改编版|改編版|纯音乐|純音樂|\b(?:cover|remix)\b/i.test(title)) return 'other'
  return 'original'
}
