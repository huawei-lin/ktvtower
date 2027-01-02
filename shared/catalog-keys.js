import { sify } from 'chinese-conv'
import { editionQuery } from './edition.js'

const ENGLISH_STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'at',
  'be',
  'by',
  'feat',
  'for',
  'ft',
  'in',
  'is',
  'it',
  'me',
  'my',
  'of',
  'on',
  'or',
  'the',
  'to',
  'vs',
  'with',
])

const ARTIST_NOISE = new Set([
  'and',
  'band',
  'channel',
  'feat',
  'ft',
  'music',
  'official',
  'records',
  'studio',
  'the',
  'vevo',
])

const MAX_KEYS_PER_SONG = 24
const MAX_CJK_SUFFIXES = 12
const MAX_WORD_SUFFIXES = 8
const MAX_KEY_LEN = 40

export const hasHan = (text) => /\p{Script=Han}/u.test(text)
export const isAsciiAlnum = (text) => /^[a-z0-9]+$/i.test(text)

export function normalizeCatalogText(text) {
  return sify(String(text || '').normalize('NFKC'))
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

export function compactCatalogKey(text) {
  return normalizeCatalogText(text)
    .replace(/[^\p{L}\p{N}]/gu, '')
    .slice(0, MAX_KEY_LEN)
}

export function titleSuffixKeys(title) {
  const norm = normalizeCatalogText(title)
  const keys = new Set()
  const compact = norm.replace(/[^\p{L}\p{N}]/gu, '')
  if (!compact) return []

  if (hasHan(compact)) {
    const clipped = compact.slice(0, MAX_KEY_LEN)
    if (clipped.length === 1) {
      keys.add('t:' + clipped)
    } else {
      const limit = Math.min(clipped.length - 1, MAX_CJK_SUFFIXES)
      for (let i = 0; i < limit; i++) {
        const suffix = clipped.slice(i)
        if (suffix.length >= 2) keys.add('t:' + suffix)
      }
    }
    // Also index trailing Latin words inside bilingual titles (e.g. "晴天 Sunny Day").
    const latin = norm
      .replace(/\p{Script=Han}+/gu, ' ')
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 2 && !ENGLISH_STOPWORDS.has(w))
    if (latin.length) {
      keys.add('t:' + latin.join('').slice(0, MAX_KEY_LEN))
      if (latin.length > 1) {
        for (const w of latin.slice(0, 3)) {
          if (w.length >= 3) keys.add('t:' + w.slice(0, MAX_KEY_LEN))
        }
      }
    }
    return [...keys]
  }

  // Non-CJK title: index full compact phrase plus meaningful word-boundary suffixes.
  const words = norm.split(/[^a-z0-9\p{L}\p{N}]+/u).filter(Boolean)
  if (!words.length) return []
  keys.add('t:' + words.join('').slice(0, MAX_KEY_LEN))
  let added = 0
  for (let i = 1; i < words.length && added < MAX_WORD_SUFFIXES; i++) {
    if (ENGLISH_STOPWORDS.has(words[i])) continue
    const suffix = words.slice(i).join('').slice(0, MAX_KEY_LEN)
    if (suffix.length >= 3) {
      keys.add('t:' + suffix)
      added++
    }
  }
  return [...keys]
}

function splitArtistVariants(artist) {
  const norm = normalizeCatalogText(artist)
  if (!norm) return []
  const parts = norm
    .split(/\s*(?:\/|、|&|,|;|\bfeat\.?\b|\bft\.?\b|\bvs\.?\b|\bx\b|×)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean)
  const variants = new Set()
  for (const part of parts) {
    variants.add(part)
    // Separate bilingual names such as "周杰伦 jay chou" or "林俊杰 jj lin".
    if (hasHan(part) && /[a-z]/i.test(part)) {
      const hanOnly = part.replace(/[^\p{Script=Han}]+/gu, '').trim()
      const latinOnly = part.replace(/[^a-z0-9\s]+/gi, ' ').trim()
      if (hanOnly) variants.add(hanOnly)
      if (latinOnly.length >= 2) variants.add(latinOnly)
    }
  }
  return [...variants]
}

export function artistIndexKeys(artist, extraAliases = [], pinyinFn = null) {
  const keys = new Set()
  const sources = [artist, ...(Array.isArray(extraAliases) ? extraAliases : [])]
  for (const raw of sources) {
    for (const variant of splitArtistVariants(raw)) {
      const compact = compactCatalogKey(variant)
      if (!compact) continue
      keys.add('a:' + compact)
      if (hasHan(variant) && pinyinFn) {
        const py = pinyinFn(variant)
        if (py?.full && py.full.length >= 2) keys.add('a:' + py.full.slice(0, MAX_KEY_LEN))
        if (py?.initials && py.initials.length >= 2)
          keys.add('a:' + py.initials.slice(0, MAX_KEY_LEN))
      } else if (!hasHan(variant)) {
        const words = variant.split(/[^a-z0-9]+/i).filter(Boolean)
        if (words.length > 1) {
          for (const w of words) {
            if (w.length >= 3 && !ARTIST_NOISE.has(w)) keys.add('a:' + w.slice(0, MAX_KEY_LEN))
          }
        }
      }
    }
  }
  return [...keys]
}

export function buildSongKeySet({ title, artist, aliases = [] }, pinyinFn = null) {
  const keys = new Set()
  const add = (key) => {
    if (key && keys.size < MAX_KEYS_PER_SONG) keys.add(key)
  }

  for (const k of titleSuffixKeys(title)) add(k)

  const normTitle = normalizeCatalogText(title)
  if (hasHan(normTitle) && pinyinFn) {
    const hanPart = normTitle.replace(/[^\p{Script=Han}]+/gu, '')
    const py = pinyinFn(hanPart)
    if (py?.full) add('p:' + py.full.slice(0, MAX_KEY_LEN))
    if (py?.initials) add('i:' + py.initials.slice(0, MAX_KEY_LEN))
  }

  for (const k of artistIndexKeys(artist, aliases, pinyinFn)) add(k)

  return [...keys]
}

export function parseCatalogQuery(rawQuery) {
  const { title, preference } = editionQuery(String(rawQuery || ''))
  const norm = normalizeCatalogText(title)
  const tokens = norm
    .split(/\s+/)
    .map((part) => part.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean)
    .slice(0, 6)
  const joined = tokens.join('').slice(0, MAX_KEY_LEN)
  return {
    preference: preference || null,
    tokens,
    joined,
    hasHan: hasHan(joined),
  }
}
