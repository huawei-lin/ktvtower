import test from 'node:test'
import assert from 'node:assert/strict'
import { mediaRequest } from '../backend/services/media.js'
import { Room } from '../backend/room/room.js'
import { allowRequest } from '../backend/traffic.js'
import { readFileSync } from 'node:fs'
import * as limits from '../shared/limits.js'
import { commandGate, windowLimit } from '../frontend/room/frequency.js'
import { searchFor } from '../frontend/room/online.js'
import { configFor } from './deployment-fixture.mjs'

test('100 pending tracks across guests, edits and reload, excluding current and history', () => {
  const tracks = Array.from({ length: 104 }, (_, i) => ({ id: 'song' + i }))
  const room = new Room()
  room.tracks = tracks
  for (const id of ['a', 'b']) {
    room.connect(id, false)
    room.apply(id, { op: 'name', value: id })
  }
  const add = (i) => room.apply(i % 2 ? 'a' : 'b', { op: 'add', id: tracks[i].id })
  for (let i = 0; i <= 100; i++) assert.equal(add(i), undefined)
  const original = structuredClone(room.snapshot())
  assert.match(add(101), /已满 100 首/)
  assert.match(room.apply('a', { op: 'add', id: 'jm:123', value: '标题' }), /已满 100 首/)
  assert.deepEqual(room.snapshot(), original)
  const restored = new Room()
  restored.tracks = tracks
  restored.restore({ ...original, queue: [...original.queue, ...tracks] })
  assert.deepEqual(
    restored.queue.map((x) => x.id),
    original.queue.map((x) => x.id)
  )
  assert.equal(restored.current.id, original.current.id)
  assert.equal(room.apply('b', { op: 'remove', id: room.queue[3].seq }), undefined)
  assert.equal(add(101), undefined)
  assert.match(add(102), /已满/)
  room.playNext()
  assert.equal(add(102), undefined)
  assert.equal(room.queue.length, 100)
  const online = new Room()
  const entries = Array.from({ length: 40 }, (_, i) => ({ id: 'jm:' + (i + 1), title: '测试' }))
  online.restore({ media: entries, queue: entries, history: [] })
  assert.equal(online.queue.length, 24)
})
test('phone limits use sliding windows and admit again at the boundary', () => {
  const a = windowLimit(8, 10000),
    b = windowLimit(8, 10000)
  for (let i = 0; i < 8; i++) assert.equal(a(i), true)
  assert.equal(a(9999), false)
  assert.equal(b(9999), true)
  assert.equal(a(10000), true)
  assert.equal(a(10000), false)
  assert.equal(a(10001), true)
})
test('each search sender gets an independent allowance and receives upstream limits', async (t) => {
  let requests = 0,
    now = 10000
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'fetch', async () => {
    requests++
    return Response.json({ tracks: [] }, { status: requests === 1 ? 429 : 200 })
  })
  const responses = []
  const sender = () => searchFor({ send: (m) => responses.push(m) }, () => {})
  const a = sender(),
    b = sender()
  for (let i = 0; i < 31; i++) {
    now += 500
    await a.run({ id: i, q: '测试' }, ['jm'])
  }
  assert.equal(requests, 30)
  assert.equal(responses[0].limited, true)
  assert.equal(responses.at(-1).limited, true)
  await b.run({ id: 32, q: '测试' }, ['jm'])
  assert.equal(requests, 31)
  assert.equal(responses.at(-1).limited, false)
})
test('deployment separates feedback, API and pairing budgets, without search or invitation keys', async () => {
  const namespaces = new Set()
  for (const target of ['test', 'production']) {
    const config = configFor(target)
    for (const rule of config.ratelimits) namespaces.add(rule.namespace_id)
    assert.deepEqual(config.ratelimits.find((r) => r.name === 'TRAFFIC_LIMIT').simple, {
      limit: 120,
      period: 60,
    })
  }
  assert.equal(namespaces.size, 4)
  const counters = new Map()
  const env = {
    TRAFFIC_LIMIT: {
      limit: async ({ key }) => {
        const n = (counters.get(key) || 0) + 1
        counters.set(key, n)
        return { success: n <= 120 }
      },
    },
  }
  const req = new Request('https://example.org/api/search?q=sample', {
    headers: { 'CF-Connecting-IP': '192.0.2.1' },
  })
  for (let i = 0; i < 120; i++) assert.equal(await allowRequest(req, env, 'api'), true)
  assert.equal(await allowRequest(req, env, 'api'), false)
  assert.equal(await allowRequest(req, env, 'pair'), true)
  assert.deepEqual([...counters.keys()], ['api:192.0.2.1', 'pair:192.0.2.1'])
})

test('search rejects oversized streamed requests before calling providers', async (t) => {
  const calls = t.mock.method(globalThis, 'fetch')
  const request = new Request('https://example.org/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: '测试', unused: 'x'.repeat(1024) }),
  })
  assert.equal(request.headers.get('content-length'), null)
  assert.equal((await mediaRequest(request, {})).status, 413)
  assert.equal(calls.mock.callCount(), 0)
})

test('both READMEs list every setting and its exact positive integer default', () => {
  for (const value of Object.values(limits)) assert.ok(Number.isSafeInteger(value) && value > 0)
  for (const file of ['README.md', 'README.en.md']) {
    const text = readFileSync(file, 'utf8')
    const rows = [...text.matchAll(/^\| `(\w+)` \| (\d+) \| .+ \|$/gm)]
    assert.equal(rows.length, Object.keys(limits).length, file)
    assert.deepEqual(
      Object.fromEntries(rows.map(([, k, v]) => [k, Number(v)])),
      { ...limits },
      file
    )
  }
})

test('each connection counts edits together, independently of adds, and drops bursts silently', () => {
  const notices = []
  const allow = commandGate((message) => notices.push(message))
  const other = commandGate(assert.fail)
  const actions = ['pause', 'resume', 'top', 'up', 'remove', 'restart', 'next']
  for (let i = 0; i < 16; i++)
    assert.equal(allow({ op: actions[i % actions.length] }, 1000 + i * 200), true)
  assert.equal(allow({ op: 'next' }, 4400), false)
  assert.equal(allow({ op: 'add' }, 4400), true)
  assert.equal(other({ op: 'next' }, 4400), true)
  assert.equal(allow({ op: 'pause' }, 11000), true)
  for (let i = 0; i < 12; i++) assert.equal(allow({ op: 'ping' }, 12000), true)
  assert.equal(allow({ op: 'ping' }, 12000), false)
  assert.equal(allow({ op: 'ping' }, 12501), true)
  assert.equal(allow({ op: 'ping', value: 'x'.repeat(512) }, 13000), false)
  assert.deepEqual(notices, ['操作过于频繁，请稍后再试。'])
})
