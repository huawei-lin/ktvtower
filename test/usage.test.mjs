import test from 'node:test'
import assert from 'node:assert/strict'
import { count, countApi, recordRoom } from '../backend/usage.js'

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
  recordRoom(env, '0123456789abcdef0123456789abcdef', { screens: 1, phones: 3 }, 'SG')
  recordRoom(env, 'fedcba9876543210fedcba9876543210', { screens: 1, phones: 12 }, 'US')
  recordRoom(env, 'not-a-hex-id', { screens: 1, phones: 1 }, 'US')
  recordRoom(env, '0123456789abcdef', { screens: 2, phones: 1 }, 'US')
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
    { blobs: ['room', 'SG', 'state'], doubles: [1, 3, 0], indexes: ['0123456789abcdef'] },
    { blobs: ['room', 'US', 'state'], doubles: [1, 12, 1], indexes: ['fedcba9876543210'] },
  ])
})
