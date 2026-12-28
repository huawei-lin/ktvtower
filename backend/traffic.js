// Approximate, per Cloudflare location. Never use the invitation or search
// terms as a counter key. Existing WebSocket traffic bypasses this gate.
export async function allowRequest(request, env, group) {
  if (!env.TRAFFIC_LIMIT) return true // Offline development
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown'
  const { success } = await env.TRAFFIC_LIMIT.limit({ key: group + ':' + ip })
  return success
}
