import test from 'node:test'
import assert from 'node:assert/strict'
import { count, countApi } from '../backend/usage.js'

test('usage only emits fixed event names and numeric statuses, without request data', (t) => {
  const output = t.mock.method(console, 'log', () => {})
  for (const [path, status] of [
    ['/api/search', 200],
    ['/api/search', 429],
    ['/api/feedback', 200],
    ['/api/feedback', 503],
    ['/api/private', 404],
    ['/api/youtube', 200],
  ]) {
    const response = new Response('sensitive', { status })
    assert.equal(countApi(path, response), response)
    assert.equal(response.bodyUsed, false)
  }
  count('screen', 101)
  count('phone', 101)
  count('pair', 429)
  count('socket_error', 1011)
  count('private', 101)
  count('api', 'private')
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
})
