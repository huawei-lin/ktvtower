import { media, validArtwork } from '../../shared/media.js'

const TOKEN_TTL_SEC = 6 * 60 * 60
const TOKEN_REFRESH_MARGIN_MS = 10 * 60 * 1000
const SEARCH_CACHE_TTL = 6 * 60 * 60 * 1000
const SEARCH_EMPTY_TTL = 30 * 60 * 1000
const SEARCH_CACHE_MAX = 200
const SEARCH_COOLDOWN_MS = 2 * 60 * 1000

const tokenCache = new Map()
const searchCache = new Map()
let searchCooldownUntil = 0

export function resetAppleCache() {
  tokenCache.clear()
  searchCache.clear()
  searchCooldownUntil = 0
}

export function hasApple(env) {
  return Boolean(
    env?.APPLE_TEAM_ID?.trim() && env?.APPLE_KEY_ID?.trim() && env?.APPLE_PRIVATE_KEY?.trim()
  )
}

const APPLE_LANGS = new Set(['zh-Hans-CN', 'zh-Hant-TW', 'en-US', 'ja-JP', 'ko-KR'])

export function validStorefront(value) {
  return typeof value === 'string' && /^[a-z]{2}$/.test(value)
}

export function validAppleLang(value) {
  return typeof value === 'string' && APPLE_LANGS.has(value)
}

function base64url(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function encodeJson(value) {
  return base64url(new TextEncoder().encode(JSON.stringify(value)))
}

function decodePkcs8Pem(pem) {
  const clean = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '')
  const binary = atob(clean)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function publicOrigin(value) {
  if (typeof value !== 'string') return
  try {
    const url = new URL(value)
    if (
      url.protocol === 'https:' &&
      !url.port &&
      url.hostname !== 'localhost' &&
      !/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)
    )
      return url.origin
  } catch {
    return
  }
}

export async function appleDeveloperToken(env, requestOrigin) {
  if (!hasApple(env)) throw Error('Apple Music not configured')
  const teamId = env.APPLE_TEAM_ID.trim()
  const keyId = env.APPLE_KEY_ID.trim()
  const origin = publicOrigin(requestOrigin)
  const cacheKey = teamId + ':' + keyId + ':' + (origin || '*')
  const cached = tokenCache.get(cacheKey)
  if (cached && cached.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now()) {
    return { token: cached.token, expires: cached.expiresAt }
  }
  const key = await crypto.subtle.importKey(
    'pkcs8',
    decodePkcs8Pem(env.APPLE_PRIVATE_KEY),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  )
  const now = Math.floor(Date.now() / 1000)
  const exp = now + TOKEN_TTL_SEC
  const header = encodeJson({ alg: 'ES256', kid: keyId })
  const payload = encodeJson({
    iss: teamId,
    iat: now,
    exp,
    ...(origin ? { origin: [origin, 'https://authorize.music.apple.com'] } : {}),
  })
  const signingInput = header + '.' + payload
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(signingInput)
  )
  const token = signingInput + '.' + base64url(new Uint8Array(signature))
  const expiresAt = exp * 1000
  tokenCache.set(cacheKey, { token, expiresAt })
  if (tokenCache.size > 16) tokenCache.delete(tokenCache.keys().next().value)
  return { token, expires: expiresAt }
}

function normalizeQuery(q) {
  return q.trim().normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
}

function cacheRequest(storefront, lang, key) {
  return new Request(
    'https://cache.ktvtower.internal/api/apple/search?s=' +
      encodeURIComponent(storefront) +
      '&l=' +
      encodeURIComponent(lang) +
      '&q=' +
      encodeURIComponent(key)
  )
}

function readMemoryCache(cacheKey) {
  const entry = searchCache.get(cacheKey)
  if (!entry) return null
  if (entry.expires <= Date.now()) {
    searchCache.delete(cacheKey)
    return null
  }
  searchCache.delete(cacheKey)
  searchCache.set(cacheKey, entry)
  return entry.tracks
}

function writeMemoryCache(cacheKey, tracks, ttl) {
  searchCache.delete(cacheKey)
  searchCache.set(cacheKey, { tracks, expires: Date.now() + ttl })
  if (searchCache.size > SEARCH_CACHE_MAX) {
    searchCache.delete(searchCache.keys().next().value)
  }
}

async function readSearchCache(storefront, lang, key) {
  const cacheKey = storefront + ':' + lang + ':' + key
  const mem = readMemoryCache(cacheKey)
  if (mem) return mem
  try {
    const store = globalThis.caches?.default
    if (!store) return null
    const hit = await store.match(cacheRequest(storefront, lang, key))
    if (!hit?.ok) return null
    const data = await hit.json()
    if (!Array.isArray(data?.tracks)) return null
    writeMemoryCache(
      cacheKey,
      data.tracks,
      data.tracks.length ? SEARCH_CACHE_TTL : SEARCH_EMPTY_TTL
    )
    return data.tracks
  } catch {
    return null
  }
}

async function writeSearchCache(storefront, lang, key, tracks) {
  const cacheKey = storefront + ':' + lang + ':' + key
  const ttl = tracks.length ? SEARCH_CACHE_TTL : SEARCH_EMPTY_TTL
  writeMemoryCache(cacheKey, tracks, ttl)
  try {
    const store = globalThis.caches?.default
    if (!store) return
    await store.put(
      cacheRequest(storefront, lang, key),
      Response.json(
        { tracks },
        { headers: { 'Cache-Control': 'public, max-age=' + Math.floor(ttl / 1000) } }
      )
    )
  } catch {
    // Cache API errors must never break search responses.
  }
}

function formatArtwork(raw) {
  if (typeof raw !== 'string') return
  const candidate = raw.replace('{w}', '160').replace('{h}', '160')
  return validArtwork(candidate) ? candidate : undefined
}

export async function appleTracks(query, storefront, lang, env, options, observe) {
  const started = Date.now()
  const region = validStorefront(storefront)
    ? storefront
    : /\p{Script=Han}/u.test(query)
      ? 'cn'
      : 'us'
  const locale = validAppleLang(lang) ? lang : 'zh-Hans-CN'
  const key = normalizeQuery(query)
  const cached = await readSearchCache(region, locale, key)
  if (cached) {
    observe?.('am_hit', cached.length, Date.now() - started)
    return cached
  }
  if (Date.now() < searchCooldownUntil) {
    observe?.('am_429', 0, Date.now() - started)
    throw Error('Apple Music search throttled')
  }
  let response
  try {
    const { token } = await appleDeveloperToken(env)
    const params = new URLSearchParams({ term: query, types: 'songs', limit: '10', l: locale })
    response = await fetch(
      'https://api.music.apple.com/v1/catalog/' + region + '/search?' + params,
      {
        ...options,
        headers: { Authorization: 'Bearer ' + token },
      }
    )
  } catch (err) {
    observe?.('am_err', 0, Date.now() - started)
    throw err
  }
  if (!response.ok) {
    if (response.status === 429) searchCooldownUntil = Date.now() + SEARCH_COOLDOWN_MS
    observe?.(response.status === 429 ? 'am_429' : 'am_err', 0, Date.now() - started)
    throw Error('Apple Music search unavailable')
  }
  const data = await response.json()
  const rows = data.results?.songs?.data || []
  const tracks = []
  for (const row of rows) {
    const attrs = row?.attributes
    const track = media('am:' + row?.id, attrs?.name)
    if (!track || !attrs?.name) continue
    const item = {
      ...track,
      artist: String(attrs.artistName || 'Apple Music').slice(0, 48),
    }
    const art = formatArtwork(attrs.artwork?.url)
    if (art) item.artwork = art
    if (Number.isFinite(attrs.durationInMillis) && attrs.durationInMillis > 0)
      item.duration = Math.round(attrs.durationInMillis / 1000)
    tracks.push(item)
  }
  await writeSearchCache(region, locale, key, tracks)
  observe?.('am_miss', tracks.length, Date.now() - started)
  return tracks
}
