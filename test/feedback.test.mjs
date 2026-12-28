import { test } from 'node:test'
import assert from 'node:assert/strict'
import { feedback } from '../backend/services/feedback.js'
const url = 'https://ktv.example/api/feedback'
const input = { type: 'feature', message: '  测试文字  ' }
function request(data = input, headers = {}) {
  const body = JSON.stringify(data)
  return new Request(url, {
    method: 'POST',
    body,
    headers: {
      'content-type': 'application/json',
      origin: 'https://ktv.example',
      'content-length': String(Buffer.byteLength(body)),
      ...headers,
    },
  })
}
function fixture() {
  const sent = []
  const env = {
    FEEDBACK_FROM: 'from@example.org',
    FEEDBACK_TO: 'to@example.org',
    FEEDBACK_LIMIT: { limit: async () => ({ success: true }) },
    FEEDBACK_MAIL: { send: async (m) => sent.push(m) },
  }
  return { sent, env }
}
test('feedback accepts two types and forwards only text with a fixed recipient and subject', async () => {
  const { sent, env } = fixture()
  assert.equal(
    (
      await feedback(
        request(input, { Cookie: 'not-forwarded', 'CF-Connecting-IP': '192.0.2.1' }),
        env
      )
    ).status,
    204
  )
  assert.deepEqual(sent, [
    {
      from: env.FEEDBACK_FROM,
      to: env.FEEDBACK_TO,
      subject: 'KTV Tower · 功能建议',
      text: '测试文字',
    },
  ])
  env.FEEDBACK_TEST = '1'
  assert.equal(
    (await feedback(request({ type: 'bug', message: '<em>测试</em>' }), env)).status,
    204
  )
  assert.equal(sent[1].subject, '[测试版] KTV Tower · 问题反馈')
  assert.equal(sent[1].text, '<em>测试</em>')
})
test('no mail sent for invalid requests, pasted invitations, limits or unavailable delivery', async () => {
  const { sent, env } = fixture()
  for (const [req, status] of [
    [new Request(url), 405],
    [request(input, { origin: 'https://other.example' }), 403],
    [request(input, { 'Content-Type': 'text/plain' }), 415],
    [request(input, { 'Content-Length': '10000' }), 413],
    ...[
      null,
      { ...input, to: 'another@example.org' },
      { ...input, type: 'unknown' },
      ...['', ' ', '#r=fake', 'b'.repeat(96), '中'.repeat(1001)].map((message) => ({
        ...input,
        message,
      })),
    ].map((v) => [request(v), 400]),
  ])
    assert.equal((await feedback(req, env)).status, status)
  assert.equal((await feedback(request(), {})).status, 503)
  const limited = await feedback(request(), {
    ...env,
    FEEDBACK_LIMIT: { limit: async () => ({ success: false }) },
  })
  assert.equal(limited.status, 429)
  assert.equal(limited.headers.get('Retry-After'), '60')
  env.FEEDBACK_MAIL.send = async () => {
    throw Error(env.FEEDBACK_TO)
  }
  const failed = await feedback(request(), env)
  assert.equal(failed.status, 503)
  assert.equal(await failed.text(), '')
  assert.deepEqual(sent, [])
})

test('test and stable use separate rooms, hosts, rate limits and feedback labels with no recipient in source', async () => {
  const { readFile } = await import('node:fs/promises')
  const read = async (name) => JSON.parse(await readFile('wrangler.' + name + '.jsonc', 'utf8'))
  const prod = await read('production'),
    stage = await read('test')
  assert.notEqual(prod.name, stage.name)
  assert.notEqual(prod.ratelimits[0].namespace_id, stage.ratelimits[0].namespace_id)
  assert.equal(prod.vars.FEEDBACK_TEST, '0')
  assert.equal(stage.vars.FEEDBACK_TEST, '1')
  for (const config of [prod, stage]) {
    assert.equal(config.vars.FEEDBACK_TO, undefined)
    assert.deepEqual(config.routes, [
      { pattern: config.name + '.huaweilin.dev', custom_domain: true },
    ])
    assert.equal(config.workers_dev, false)
    assert.deepEqual(config.send_email[0].allowed_sender_addresses, [config.vars.FEEDBACK_FROM])
    assert.equal(config.durable_objects.bindings[0].script_name, undefined)
  }
})
test('reply information is optional and cannot override recipients or add headers', async () => {
  const { env, sent } = fixture()
  for (const extra of [
    { name: '测试' },
    { email: 'user+tag@example.org' },
    { name: '测试', email: 'user@example.org' },
  ]) {
    assert.equal((await feedback(request({ ...input, ...extra }), env)).status, 204)
    const m = sent.at(-1)
    assert.equal(m.to, env.FEEDBACK_TO)
    assert.equal(m.replyTo, extra.email)
    if (extra.name) assert.ok(m.text.includes(extra.name))
  }
  for (const extra of [
    { email: 'a@example.org\r\nBcc: b@example.org' },
    { email: 'a@b.org,b@c.org' },
    { email: 'a@b' },
    { email: 123 },
    { name: 'a\nb' },
    { name: 'a'.repeat(51) },
    { name: '#r=fake' },
    { bcc: 'a@example.org' },
  ])
    assert.equal((await feedback(request({ ...input, ...extra }), env)).status, 400)
  assert.equal(sent.length, 3)
})
