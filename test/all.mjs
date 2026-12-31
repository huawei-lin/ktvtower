import { verify } from './controls.mjs'
const site = process.env.TEST_SITE || 'https://127.0.0.1:8848/'
try {
  const { connect } = await import('node:net')
  const { once } = await import('node:events')
  const { hostname, port } = new URL(site)
  const socket = connect(Number(port || 443), hostname)
  await once(socket, 'connect')
  socket.end()
} catch {
  throw Error('Start the local HTTPS Worker before running the full suite. See README.')
}
process.env.KTV_CONTROL_AUDIT = '1'
await import('./capacity.mjs')
await import('./room-capacity.mjs')
await import('./branding.mjs')
await import('./host-access.mjs')
delete process.env.TEST_SITE
await import('./browser.mjs')
process.env.TEST_SITE = site
await import('./network.mjs')
await import('./readings.mjs')
await import('./reactions.mjs')
await import('./nickname.mjs')
await import('./updates.mjs')
await import('./video.mjs')
await import('./layout.mjs')
await import('./guide.mjs')
await import('./spotify.mjs')
await import('./browser.mjs?https')
verify()
