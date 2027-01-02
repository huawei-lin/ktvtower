import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, freemem, tmpdir } from 'node:os'
import { join } from 'node:path'
import { verify } from './controls.mjs'

if (process.argv[2] === '--verify-controls') {
  const dir = process.argv[3]
  if (!dir) throw Error('Usage: node test/all.mjs --verify-controls <dir> [--expected-shards N]')
  const expectedIndex = process.argv.indexOf('--expected-shards')
  const expectedShards = expectedIndex > 0 ? Number(process.argv[expectedIndex + 1]) : 0
  const files = readdirSync(dir).filter((name) => name.endsWith('.json'))
  if (!files.length) throw Error('No control audit JSON files found in ' + dir)
  if (expectedShards > 0 && files.length !== expectedShards) {
    throw Error(`Expected ${expectedShards} shard control files, found ${files.length}`)
  }
  const collected = new Set()
  for (const name of files) {
    for (const key of JSON.parse(readFileSync(join(dir, name), 'utf8'))) collected.add(key)
  }
  verify(collected)
  process.exit(0)
}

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
  const byCpu = Math.max(1, availableParallelism())
  const memGb = availableMemoryGb()
  const byMem = memGb >= 8 ? 4 : memGb >= 5 ? 3 : memGb >= 3 ? 2 : 1
  return Math.min(4, byCpu, byMem)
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

// Five LPT-balanced shards for GitHub Actions matrix runners; local full runs combine them
// into up to 4 parallel lanes scaled automatically to available RAM and CPU cores.
const shards = [
  {
    // Run room-capacity alone first so its 12-phone burst never collides with other suites on 127.0.0.1.
    serial: [{ file: 'room-capacity.mjs', useSite: true }],
    lanes: [
      [{ file: 'browser.mjs', useSite: false, label: 'browser.mjs (http)' }],
      [
        { file: 'nickname.mjs', useSite: true },
        { file: 'capacity.mjs', useSite: true },
      ],
    ],
  },
  {
    serial: [],
    lanes: [
      [{ file: 'browser.mjs', useSite: true, label: 'browser.mjs (https)' }],
      [
        { file: 'branding.mjs', useSite: true },
        { file: 'readings.mjs', useSite: true },
        { file: 'host-access.mjs', useSite: true },
        { file: 'guide.mjs', useSite: true },
      ],
    ],
  },
  {
    serial: [],
    lanes: [[{ file: 'video.mjs', useSite: true }]],
  },
  {
    serial: [],
    lanes: [[{ file: 'network.mjs', useSite: true }], [{ file: 'layout.mjs', useSite: true }]],
  },
  {
    serial: [],
    lanes: [[{ file: 'reactions.mjs', useSite: true }], [{ file: 'updates.mjs', useSite: true }]],
  },
]

const shardEnv = process.env.KTV_TEST_SHARD
const shardNumber = shardEnv ? Number(shardEnv) : 0
if (shardEnv && (!Number.isInteger(shardNumber) || shardNumber < 1 || shardNumber > shards.length))
  throw Error(`Invalid KTV_TEST_SHARD=${shardEnv}; expected 1..${shards.length}`)

const collected = new Set()
try {
  const serialSuites = shardNumber
    ? shards[shardNumber - 1].serial
    : shards.flatMap((shard) => shard.serial)
  const groups = shardNumber
    ? shards[shardNumber - 1].lanes
    : shards.map((shard) => shard.lanes.flat())

  let nextIndex = 0
  for (const suite of serialSuites) {
    for (const key of await runSuite(suite.file, suite, nextIndex++)) collected.add(key)
  }

  const concurrency = Math.min(groups.length, pickConcurrency())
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

  if (process.env.KTV_CONTROL_SUMMARY_OUT) {
    writeFileSync(process.env.KTV_CONTROL_SUMMARY_OUT, JSON.stringify([...collected]))
  }
  if (!shardNumber) verify(collected)
} finally {
  rmSync(auditDir, { recursive: true, force: true })
}
