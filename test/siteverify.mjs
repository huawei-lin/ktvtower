// All requests from the workerd test terminate here, including any redirects.
export default {
  async fetch(request) {
    const endpoint = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
    // A followed redirect must produce a distinguishable result in the test.
    if (request.url === endpoint + '/other') return Response.json({ success: false })
    if (request.url !== endpoint || request.method !== 'POST')
      return new Response(null, { status: 400 })
    const data = await request.formData()
    if (data.get('secret') !== 'fixture') return new Response(null, { status: 400 })
    const response = data.get('response')
    if (response === 'redirect') return Response.redirect(endpoint + '/other', 307)
    return Response.json({
      success: response !== 'invalid',
      action: 'create_room',
      hostname: 'test.example.org',
      cdata: response,
    })
  },
}
