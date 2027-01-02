import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { availableParallelism, freemem, tmpdir } from 'node:os'
import { join } from 'node:path'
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

function availableMemoryGb() {
  try {
    const line = readFileSync('/proc/meminfo', 'utf8').match(/^MemAvailable:\s+(\d+)\s+kB/m)
    if (line) return Number(line[1]) / (1024 * 1024)
  } catch {
    // Non-Linux platforms fall back to os.freemem().
  }
  return freemem() / (1024 * 1024 * 1024)
}

function pickConcurrency() {
  const override = Number(process.env.KTV_TEST_CONCURRENCY)
  if (Number.isInteger(override) && override >= 1) return Math.min(4, override)
  const byCpu = Math.max(1, Math.floor(availableParallelism() / 2))
  const memGb = availableMemoryGb()
  const byMem = memGb >= 6 ? 3 : memGb >= 3 ? 2 : 1
  return Math.min(3, byCpu, byMem)
}

const auditDir = mkdtempSync(join(tmpdir(), 'ktv-controls-'))

function runSuite(file, { useSite = true, label = file } = {}, index) {
  const outFile = join(auditDir, `${index}.json`)
  const env = { ...process.env, KTV_CONTROL_AUDIT: '1', KTV_CONTROL_OUT: outFile }
  if (useSite) env.TEST_SITE = site
  else delete env.TEST_SITE
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join('test', file)], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    let err = ''
    child.stdout.on('data', (chunk) => (out += chunk))
    child.stderr.on('data', (chunk) => (err += chunk))
    child.on('error', reject)
    child.on('close', (code) => {
      if (out) process.stdout.write(out)
      if (err) process.stderr.write(err)
      if (code !== 0) reject(Error(`Suite failed (${label}): exit code ${code}`))
      else {
        const keys = existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : []
        resolve(keys)
      }
    })
  })
}

const collected = new Set()
try {
  // Run room-capacity alone first so its 12-phone burst never collides with other suites on 127.0.0.1.
  for (const key of await runSuite('room-capacity.mjs', { useSite: true }, 0)) collected.add(key)

  // Three LPT-balanced groups keep browser.mjs HTTP/HTTPS in the same lane (non-overlapping)
  // and automatically scale from 1 lane (low-RAM hosts) up to 3 lanes (CI / desktops with >= 6 GB free).
  const groups = [
    [
      { file: 'video.mjs', useSite: true },
      { file: 'network.mjs', useSite: true },
      { file: 'branding.mjs', useSite: true },
    ],
    [
      { file: 'browser.mjs', useSite: false, label: 'browser.mjs (http)' },
      { file: 'browser.mjs', useSite: true, label: 'browser.mjs (https)' },
      { file: 'nickname.mjs', useSite: true },
      { file: 'capacity.mjs', useSite: true },
    ],
    [
      { file: 'reactions.mjs', useSite: true },
      { file: 'updates.mjs', useSite: true },
      { file: 'layout.mjs', useSite: true },
      { file: 'readings.mjs', useSite: true },
      { file: 'host-access.mjs', useSite: true },
      { file: 'guide.mjs', useSite: true },
    ],
  ]

  const concurrency = pickConcurrency()
  let nextIndex = 1
  let failed = null
  let nextGroup = 0
  async function worker() {
    while (!failed && nextGroup < groups.length) {
      const group = groups[nextGroup++]
      for (const suite of group) {
        if (failed) return
        const idx = nextIndex++
        try {
          for (const key of await runSuite(suite.file, suite, idx)) collected.add(key)
        } catch (error) {
          failed ||= error
          return
        }
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  if (failed) throw failed
  verify(collected)
} finally {
  rmSync(auditDir, { recursive: true, force: true })
}
