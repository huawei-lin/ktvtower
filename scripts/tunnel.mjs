// One-command self-hosted launcher backed by Cloudflare Quick Tunnels (trycloudflare.com).
// No Cloudflare account, custom domain, or Wrangler installation required.
import { spawn, spawnSync } from 'node:child_process'
import { loadEnv, server } from './serve.mjs'

const TRY_URL = /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i

export function extractTryCloudflareUrl(text) {
  if (typeof text !== 'string') return null
  return TRY_URL.exec(text)?.[0] || null
}

export function installHint(platform = process.platform) {
  if (platform === 'darwin') return 'brew install cloudflared'
  if (platform === 'win32') return 'winget install --id Cloudflare.cloudflared'
  return 'https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/'
}

export function openCommand(platform, url) {
  if (platform === 'darwin') return ['open', [url]]
  if (platform === 'win32') return ['cmd', ['/c', 'start', '', url]]
  return ['xdg-open', [url]]
}

function parseArgs(argv) {
  const args = { open: true, port: 0, help: false }
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token === '--no-open') args.open = false
    else if (token === '--help' || token === '-h') args.help = true
    else if (token === '--port' && argv[i + 1]) {
      args.port = Number(argv[++i])
      if (!Number.isInteger(args.port) || args.port < 0 || args.port > 65535)
        throw Error('Invalid --port value')
    }
  }
  return args
}

function hasCloudflared() {
  const probe = spawnSync('cloudflared', ['--version'], { stdio: 'ignore' })
  return !probe.error && probe.status === 0
}

function enabledSources(env) {
  const list = ['Built-in & public MV catalogs']
  if (env.YOUTUBE_API_KEY) list.push('YouTube API')
  if (env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY) list.push('Apple Music')
  if (env.JAMENDO_CLIENT_ID) list.push('Jamendo')
  return list.join(', ')
}

function start() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log('Usage: npm run share [-- --no-open] [--port <port>]')
    console.log('Starts KTV Tower locally and exposes a temporary HTTPS URL via trycloudflare.com.')
    return
  }
  if (!hasCloudflared()) {
    console.error('cloudflared is required for `npm run share` (zero-config HTTPS tunnel).')
    console.error('Install it with:')
    console.error('  ' + installHint())
    console.error(
      'Or run locally without a tunnel via `npm start` (see README for custom domain / LAN setup).'
    )
    process.exit(1)
  }

  const env = loadEnv()
  let publicOrigin = null
  const app = server({ env, api: true, getPublicOrigin: () => publicOrigin })
  let tunnel = null
  let shuttingDown = false

  const shutdown = (code = 0) => {
    if (shuttingDown) return
    shuttingDown = true
    if (tunnel && !tunnel.killed) tunnel.kill('SIGTERM')
    app.close(() => process.exit(code))
    setTimeout(() => process.exit(code), 1500).unref()
  }

  process.on('SIGINT', () => shutdown(0))
  process.on('SIGTERM', () => shutdown(0))

  app.listen(args.port, '127.0.0.1', () => {
    const { port } = app.address()
    const localUrl = `http://127.0.0.1:${port}`
    console.log(`Starting KTV Tower on ${localUrl} and opening a trycloudflare HTTPS tunnel...`)

    tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', localUrl], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    const timeout = setTimeout(() => {
      if (!publicOrigin) {
        console.error('Timed out waiting for trycloudflare.com URL after 30s.')
        shutdown(1)
      }
    }, 30000)

    const onOutput = (chunk) => {
      const text = chunk.toString('utf8')
      if (publicOrigin) return
      const url = extractTryCloudflareUrl(text)
      if (!url) return
      publicOrigin = url
      clearTimeout(timeout)
      console.log('')
      console.log('KTV Tower is live!')
      console.log(`  Public HTTPS : ${url}`)
      console.log(`  Local server : ${localUrl}`)
      console.log(`  Sources      : ${enabledSources(env)}`)
      console.log(
        '  Open the Public HTTPS link on your computer/TV, then scan the QR code on phones.'
      )
      console.log('  Press Ctrl+C to stop.')
      console.log('')
      if (args.open && !process.env.CI && !process.env.SSH_CONNECTION) {
        const [cmd, cmdArgs] = openCommand(process.platform, url)
        spawn(cmd, cmdArgs, { stdio: 'ignore', detached: true }).unref()
      }
    }

    tunnel.stdout.on('data', onOutput)
    tunnel.stderr.on('data', onOutput)
    tunnel.on('error', (err) => {
      clearTimeout(timeout)
      console.error('Failed to start cloudflared:', err.message)
      shutdown(1)
    })
    tunnel.on('exit', (code) => {
      clearTimeout(timeout)
      if (!shuttingDown) {
        console.error(`cloudflared exited unexpectedly (code ${code ?? 'unknown'}).`)
        shutdown(code || 1)
      }
    })
  })
}

if (import.meta.main) start()
