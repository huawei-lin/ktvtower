import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clientEvent,
  count,
  countApi,
  recordClient,
  recordClose,
  recordProvider,
  recordRoom,
  recordSession,
} from '../backend/usage.js'

test('usage only emits fixed event names and numeric statuses, without request data', (t) => {
  const output = t.mock.method(console, 'log', () => {})
  const points = []
  const env = { METRICS: { writeDataPoint: (point) => points.push(point) } }
  for (const [path, status, country, durationMs] of [
    ['/api/search', 200, 'US', 42.4],
    ['/api/search', 429, 'CN', 3],
    ['/api/feedback', 200, 'JP', 180.6],
    ['/api/feedback', 503, 'bad', -5],
    ['/api/private', 404, undefined, 12],
    ['/api/apple/token', 200, 'TW', 19],
  ]) {
    const response = new Response('sensitive', { status })
    assert.equal(countApi(path, response, env, country, durationMs), response)
    assert.equal(response.bodyUsed, false)
  }
  count('screen', 101, env, 'US', 'host')
  count('phone', 101, env, 'US', 'guest')
  count('pair', 429, env, 'bad-country', 'rate_limit', 2)
  count('socket_error', 1011, env, undefined, 'untrusted-detail')
  count('private', 101, env, 'US')
  count('api', 'private', env, 'US')
  recordRoom(
    env,
    '0123456789abcdef0123456789abcdef',
    { screens: 1, phones: 3, durationMs: 420000, peakPhones: 5, totalPhones: 6, messages: 42 },
    'SG'
  )
  recordRoom(env, 'fedcba9876543210fedcba9876543210', { screens: 1, phones: 12 }, 'US')
  recordRoom(env, 'not-a-hex-id', { screens: 1, phones: 1 }, 'US')
  recordRoom(env, '0123456789abcdef', { screens: 2, phones: 1 }, 'US')
  recordProvider(env, 'd1_hit', 12, 2, 'SG')
  recordProvider(env, 'd1_ingest', 3, 18, 'SG')
  recordProvider(env, 'd1_prune', 2, 120, 'XX')
  recordProvider(env, 'yt_hit', 8, 4, 'US')
  recordProvider(env, 'yt_quota', 0, 90, 'JP')
  recordProvider(env, 'search_empty', 0, 310, 'CN')
  recordProvider(env, 'secret_provider', 5, 10, 'US')
  recordClose(env, 'guest', 1006, 'US', 45200)
  recordClose(env, 'host', 1000, 'bad')
  recordClose(env, 'invalid', 1000, 'US')
  recordClose(env, 'guest', 999, 'US')
  recordSession(
    env,
    'host',
    { durationMs: 120000, peakPhones: 4, totalPhones: 5, messages: 38 },
    'US'
  )
  recordSession(
    env,
    'phone',
    { durationMs: 65000, peakPhones: 1, totalPhones: 1, messages: 12 },
    'JP'
  )
  recordSession(
    env,
    'other',
    { durationMs: 1000, peakPhones: 0, totalPhones: 0, messages: 0 },
    'US'
  )
  assert.equal(recordClient(env, 'play_yt', 0, 'US'), true)
  assert.equal(recordClient(env, 'err_yt_embed', 150, 'CN'), true)
  assert.equal(recordClient(env, 'queue_depth', 7, 'US'), true)
  assert.equal(recordClient(env, 'secret_title', 0, 'US'), false)
  assert.deepEqual(
    output.mock.calls.map((call) => call.arguments),
    [
      [{ ktv: 'search', status: 200 }],
      [{ ktv: 'search', status: 429 }],
      [{ ktv: 'feedback', status: 503 }],
      [{ ktv: 'api', status: 404 }],
      [{ ktv: 'screen', status: 101 }],
      [{ ktv: 'phone', status: 101 }],
      [{ ktv: 'pair', status: 429 }],
      [{ ktv: 'socket_error', status: 1011 }],
    ]
  )
  assert.deepEqual(points, [
    { blobs: ['search', 'US', 'search'], doubles: [200, 1, 42], indexes: ['search'] },
    { blobs: ['search', 'CN', 'search'], doubles: [429, 1, 3], indexes: ['search'] },
    { blobs: ['feedback', 'JP', 'feedback'], doubles: [200, 1, 181], indexes: ['feedback'] },
    { blobs: ['feedback', 'XX', 'feedback'], doubles: [503, 1, 0], indexes: ['feedback'] },
    { blobs: ['api', 'XX', 'other'], doubles: [404, 1, 12], indexes: ['api'] },
    { blobs: ['api', 'TW', 'apple_token'], doubles: [200, 1, 19], indexes: ['api'] },
    { blobs: ['screen', 'US', 'host'], doubles: [101, 1, 0], indexes: ['screen'] },
    { blobs: ['phone', 'US', 'guest'], doubles: [101, 1, 0], indexes: ['phone'] },
    { blobs: ['pair', 'XX', 'rate_limit'], doubles: [429, 1, 2], indexes: ['pair'] },
    { blobs: ['socket_error', 'XX', ''], doubles: [1011, 1, 0], indexes: ['socket_error'] },
    {
      blobs: ['room', 'SG', 'state'],
      doubles: [1, 3, 0, 420000, 5, 6, 42],
      indexes: ['0123456789abcdef'],
    },
    {
      blobs: ['room', 'US', 'state'],
      doubles: [1, 12, 1, 0, 0, 0, 0],
      indexes: ['fedcba9876543210'],
    },
    { blobs: ['provider', 'SG', 'd1_hit'], doubles: [12, 1, 2], indexes: ['provider'] },
    { blobs: ['provider', 'SG', 'd1_ingest'], doubles: [3, 1, 18], indexes: ['provider'] },
    { blobs: ['provider', 'XX', 'd1_prune'], doubles: [2, 1, 120], indexes: ['provider'] },
    { blobs: ['provider', 'US', 'yt_hit'], doubles: [8, 1, 4], indexes: ['provider'] },
    { blobs: ['provider', 'JP', 'yt_quota'], doubles: [0, 1, 90], indexes: ['provider'] },
    { blobs: ['provider', 'CN', 'search_empty'], doubles: [0, 1, 310], indexes: ['provider'] },
    { blobs: ['ws_close', 'US', 'guest'], doubles: [1006, 1, 45200], indexes: ['ws_close'] },
    { blobs: ['ws_close', 'XX', 'host'], doubles: [1000, 1, 0], indexes: ['ws_close'] },
    { blobs: ['session', 'US', 'host'], doubles: [120000, 4, 5, 38], indexes: ['session'] },
    { blobs: ['session', 'JP', 'phone'], doubles: [65000, 1, 1, 12], indexes: ['session'] },
    { blobs: ['client', 'US', 'play_yt'], doubles: [0, 1, 0], indexes: ['client'] },
    { blobs: ['client', 'CN', 'err_yt_embed'], doubles: [150, 1, 0], indexes: ['client'] },
    { blobs: ['client', 'US', 'queue_depth'], doubles: [7, 1, 0], indexes: ['client'] },
  ])
})

test('clientEvent validates method, content-type, size, and strict allowlist', async () => {
  const points = []
  const env = { METRICS: { writeDataPoint: (point) => points.push(point) } }
  const post = (body, headers = { 'Content-Type': 'application/json' }) =>
    new Request('https://ktv.example/api/event', { method: 'POST', headers, body })

  assert.equal((await clientEvent(new Request('https://ktv.example/api/event'), env)).status, 405)
  assert.equal((await clientEvent(post('{}', { 'Content-Type': 'text/plain' }), env)).status, 400)
  assert.equal((await clientEvent(post('{"type":"unknown"}'), env)).status, 400)
  assert.equal((await clientEvent(post('{"type":"play_yt","code":-1}'), env)).status, 400)
  assert.equal((await clientEvent(post('{"type":"play_yt","code":"150"}'), env)).status, 400)
  assert.equal(
    (await clientEvent(post('{"type":"play_yt","pad":"' + 'x'.repeat(130) + '"}'), env)).status,
    413
  )
  assert.equal((await clientEvent(post('{"type":"err_yt_embed","code":150}'), env)).status, 204)
  assert.equal((await clientEvent(post('{"type":"lyrics_ok"}'), env)).status, 204)
  assert.equal((await clientEvent(post('{"type":"queue_depth","code":5}'), env)).status, 204)
  assert.deepEqual(points, [
    { blobs: ['client', 'XX', 'err_yt_embed'], doubles: [150, 1, 0], indexes: ['client'] },
    { blobs: ['client', 'XX', 'lyrics_ok'], doubles: [0, 1, 0], indexes: ['client'] },
    { blobs: ['client', 'XX', 'queue_depth'], doubles: [5, 1, 0], indexes: ['client'] },
  ])
})
