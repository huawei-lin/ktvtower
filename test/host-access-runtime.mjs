import { hostAccess, allowHost } from '../backend/host-access.js'

export default {
  async test() {
    const origin = 'https://test.example.org'
    const room = 'a'.repeat(32)
    const env = {
      HOST_ACCESS_SECRET: crypto.randomUUID(),
      TURNSTILE_SITE_KEY: 'fixture',
      TURNSTILE_SECRET_KEY: 'fixture',
      KTV_TURNSTILE: '1',
      PAIRING: {
        idFromName: (id) => id,
        get: () => ({ reserveHost: (token) => (token ? { reserved: true } : { challenge: true }) }),
      },
    }
    async function check(token, status) {
      const body = JSON.stringify({ room, token })
      const request = new Request(origin + '/api/host-access', {
        method: 'POST',
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          'Content-Length': String(body.length),
        },
        body,
      })
      const response = await hostAccess(request, env)
      if (response.status !== status)
        throw Error('Expected HTTP ' + status + ', received ' + response.status)
      if (status !== 200 && response.headers.has('Set-Cookie')) throw Error('Unexpected grant')
      return response
    }
    const { binding } = await (await check('', 403)).json()
    if (!binding) throw Error('Missing challenge')
    const accepted = await check(binding, 200)
    const cookie = accepted.headers.get('Set-Cookie').split(';')[0]
    const upgrade = new Request(origin + '/pair/' + room + '/host', { headers: { Cookie: cookie } })
    if (!(await allowHost(upgrade, env, room))) throw Error('Missing host grant')
    await check('invalid', 403)
    await check('redirect', 503)
  },
}
