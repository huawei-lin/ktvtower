import { validReply, containsInvite, hasControlCharacter } from '../../shared/feedback.js'
const reply = (status) =>
  new Response(null, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      ...(status === 429 ? { 'Retry-After': '60' } : {}),
    },
  })

// Never forward request headers, browser data or client-supplied delivery destinations.
export async function feedback(request, env) {
  const url = new URL(request.url)
  if (request.method !== 'POST') return reply(405)
  if (url.search || request.headers.get('Origin') !== url.origin) return reply(403)
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || ''))
    return reply(415)
  const length = Number(request.headers.get('Content-Length'))
  if (!length || length > 8192) return reply(413)
  const data = await request.json().catch(() => null)
  if (
    !data ||
    typeof data.message !== 'string' ||
    Object.keys(data).some((k) => !['type', 'message', 'name', 'email'].includes(k))
  )
    return reply(400)
  const { name = '', email = '' } = data
  if (
    typeof name !== 'string' ||
    typeof email !== 'string' ||
    name.length > 50 ||
    hasControlCharacter(name) ||
    !validReply(email) ||
    containsInvite(name) ||
    containsInvite(email)
  )
    return reply(400)
  const category = data.type === 'feature' ? '功能建议' : data.type === 'bug' ? '问题反馈' : null
  const text = data.message.trim()
  if (
    !category ||
    !text ||
    data.message.length > 1000 ||
    text.includes('\0') ||
    containsInvite(text)
  )
    return reply(400)
  if (!env.FEEDBACK_TO || !env.FEEDBACK_FROM || !env.FEEDBACK_MAIL || !env.FEEDBACK_LIMIT)
    return reply(503)
  try {
    const ip = request.headers.get('CF-Connecting-IP') || 'local'
    const { success } = await env.FEEDBACK_LIMIT.limit({ key: ip })
    if (!success) return reply(429)
    await env.FEEDBACK_MAIL.send({
      from: env.FEEDBACK_FROM,
      to: env.FEEDBACK_TO,
      subject: (env.FEEDBACK_TEST === '1' ? '[测试版] ' : '') + 'KTV Tower · ' + category,
      text: [name.trim() && '姓名：' + name.trim(), email && '邮箱：' + email, text]
        .filter(Boolean)
        .join('\n\n'),
      ...(email ? { replyTo: email } : {}),
    })
    return reply(204)
  } catch {
    // Provider errors may contain addresses. Keep them out of logs and responses.
    return reply(503)
  }
}
