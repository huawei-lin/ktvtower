import test from 'node:test'
import assert from 'node:assert/strict'
import { media, parseShare, validArtwork } from '../shared/media.js'
import { mediaRequest } from '../backend/services/media.js'
import { clientEvent } from '../backend/usage.js'
import { mapSpotifyItems, pkceChallenge } from '../frontend/room/spotify.js'

test('Spotify track IDs, share URLs, and i.scdn.co artwork URLs are strictly validated', () => {
  const id = 'sp:4cOdK2wGLETKBW3PvgPWqT'
  const track = media(id, 'Never Gonna Give You Up')
  assert.deepEqual(track, {
    id,
    provider: 'sp',
    artist: 'Spotify',
    title: 'Never Gonna Give You Up',
    lyrics: false,
  })
  assert.equal(media('sp:short'), undefined)
  assert.equal(media('sp:4cOdK2wGLETKBW3PvgPWq!'), undefined)
  assert.deepEqual(parseShare('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc'), {
    id,
    provider: 'sp',
    artist: 'Spotify',
    title: 'Spotify · 4cOdK2wGLETKBW3PvgPWqT',
    lyrics: false,
  })
  assert.deepEqual(
    parseShare('https://open.spotify.com/intl-zh/track/4cOdK2wGLETKBW3PvgPWqT'),
    media(id)
  )
  assert.equal(
    validArtwork('https://i.scdn.co/image/ab67616d00001e02ff9ca10b55ce82ae553c8228'),
    true
  )
  assert.equal(
    validArtwork('http://i.scdn.co/image/ab67616d00001e02ff9ca10b55ce82ae553c8228'),
    false
  )
  assert.equal(
    validArtwork('https://i.scdn.co/image/ab67616d00001e02ff9ca10b55ce82ae553c8228?x=1'),
    false
  )
  assert.equal(validArtwork('https://evil.example/image/ab67616d00001e02ff9ca10b55ce82ae'), false)
})

test('Spotify config endpoint and /api/sources validate SPOTIFY_CLIENT_ID without leaking invalid values', async () => {
  const req = (path) => new Request('https://ktv.example.org' + path)
  const unconfigured = await mediaRequest(req('/api/sources'), {})
  assert.equal((await unconfigured.json()).spotify, false)
  assert.equal((await mediaRequest(req('/api/spotify/config'), {})).status, 404)
  assert.equal(
    (await mediaRequest(req('/api/spotify/config'), { SPOTIFY_CLIENT_ID: 'bad id!' })).status,
    404
  )
  const env = { SPOTIFY_CLIENT_ID: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6' }
  const configured = await mediaRequest(req('/api/sources'), env)
  assert.equal((await configured.json()).spotify, true)
  const cfg = await mediaRequest(req('/api/spotify/config'), env)
  assert.equal(cfg.status, 200)
  assert.deepEqual(await cfg.json(), { clientId: env.SPOTIFY_CLIENT_ID })
})

test('PKCE challenge matches RFC 7636 S256 vector and mapSpotifyItems normalizes valid playable tracks', async () => {
  assert.equal(
    await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
  )
  const mapped = mapSpotifyItems([
    {
      id: '4cOdK2wGLETKBW3PvgPWqT',
      name: '晴天',
      artists: [{ name: '周杰伦' }, { name: '合唱' }],
      duration_ms: 269400,
      is_playable: true,
      album: {
        images: [
          { width: 640, url: 'https://i.scdn.co/image/ab67616d0000b273111111111111111111111111' },
          { width: 300, url: 'https://i.scdn.co/image/ab67616d00001e02222222222222222222222222' },
        ],
      },
    },
    { id: '1111111111111111111111', name: 'Blocked', is_playable: false },
    { id: '2222222222222222222222', name: 'Local', is_local: true },
    { id: 'bad', name: 'Malformed' },
  ])
  assert.deepEqual(mapped, [
    {
      id: 'sp:4cOdK2wGLETKBW3PvgPWqT',
      title: '晴天',
      artist: '周杰伦 / 合唱',
      artwork: 'https://i.scdn.co/image/ab67616d00001e02222222222222222222222222',
      duration: 269,
    },
  ])
})

test('usage telemetry accepts fixed Spotify playback and authorization events', async () => {
  for (const type of [
    'play_sp',
    'end_sp',
    'err_sp_play',
    'err_sp_sub',
    'sp_auth_ok',
    'sp_auth_fail',
    'sp_no_sub',
  ]) {
    const res = await clientEvent(
      new Request('https://ktv.example.org/api/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      }),
      {}
    )
    assert.equal(res.status, 204, type)
  }
})
