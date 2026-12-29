import test from 'node:test'
import assert from 'node:assert/strict'
import { count, countApi, recordRoom } from '../backend/usage.js'

test('usage only emits fixed event names and numeric statuses, without request data', (t) => {
  const output = t.mock.method(console, 'log', () => {})
  const points = []
  const env = { METRICS: { writeDataPoint: (point) => points.push(point) } }
  for (const [path, status, country] of [
    ['/api/search', 200, 'US'],
    ['/api/search', 429, 'CN'],
    ['/api/feedback', 200, 'JP'],
    ['/api/feedback', 503, 'bad'],
    ['/api/private', 404, undefined],
    ['/api/youtube', 200, 'TW'],
  ]) {
    const response = new Response('sensitive', { status })
    assert.equal(countApi(path, response, env, country), response)
    assert.equal(response.bodyUsed, false)
  }
  count('screen', 101, env, 'US')
  count('phone', 101, env, 'US')
  count('pair', 429, env, 'bad-country')
  count('socket_error', 1011, env)
  count('private', 101, env, 'US')
  count('api', 'private', env, 'US')
  recordRoom(env, '0123456789abcdef0123456789abcdef', { screens: 1, phones: 3 }, 'SG')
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
    { blobs: ['search', 'US'], doubles: [200, 1], indexes: ['search'] },
    { blobs: ['search', 'CN'], doubles: [429, 1], indexes: ['search'] },
    { blobs: ['feedback', 'JP'], doubles: [200, 1], indexes: ['feedback'] },
    { blobs: ['feedback', 'XX'], doubles: [503, 1], indexes: ['feedback'] },
    { blobs: ['api', 'XX'], doubles: [404, 1], indexes: ['api'] },
    { blobs: ['api', 'TW'], doubles: [200, 1], indexes: ['api'] },
    { blobs: ['screen', 'US'], doubles: [101, 1], indexes: ['screen'] },
    { blobs: ['phone', 'US'], doubles: [101, 1], indexes: ['phone'] },
    { blobs: ['pair', 'XX'], doubles: [429, 1], indexes: ['pair'] },
    { blobs: ['socket_error', 'XX'], doubles: [1011, 1], indexes: ['socket_error'] },
    { blobs: ['room', 'SG'], doubles: [1, 3], indexes: ['0123456789abcdef'] },
  ])
})
