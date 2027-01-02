#!/usr/bin/env node
// Offline YouTube catalog sync & verification CLI using official YouTube Data API v3.
// Produces idempotent SQL batches for Cloudflare D1 (never queries undocumented endpoints).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { loadEnv } from './serve.mjs'
import {
  buildSongRecords,
  createPinyinFn,
  parseYouTubeEntry,
  renderUpsertSql,
} from './catalog-parse.mjs'

const CHANNELS_URL = new URL('./catalog-channels.json', import.meta.url)

function parseArgs(argv) {
  const opts = {
    maxSongs: 3000,
    perChannel: 0,
    maxPages: 0,
    chunkSize: 0,
    channels: null,
    region: null,
    edition: null,
    out: null,
    state: null,
    verify: null,
    dryRun: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--max-songs') opts.maxSongs = Number(argv[++i])
    else if (arg === '--per-channel') opts.perChannel = Number(argv[++i])
    else if (arg === '--max-pages') opts.maxPages = Number(argv[++i])
    else if (arg === '--chunk-size') opts.chunkSize = Number(argv[++i])
    else if (arg === '--channels') opts.channels = argv[++i].split(',').map((s) => s.trim())
    else if (arg === '--region') opts.region = argv[++i]
    else if (arg === '--edition') opts.edition = argv[++i]
    else if (arg === '--out') opts.out = argv[++i]
    else if (arg === '--state') opts.state = argv[++i]
    else if (arg === '--verify') opts.verify = argv[++i]
    else if (arg === '--dry-run') opts.dryRun = true
    else if (arg === '--help' || arg === '-h') opts.help = true
    else throw Error('Unknown argument: ' + arg)
  }
  return opts
}

async function ytJson(path, params, apiKey) {
  const url = 'https://www.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams(params)
  const response = await fetch(url, {
    redirect: 'manual',
    headers: { 'X-Goog-Api-Key': apiKey },
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw Error(`YouTube API ${path} returned HTTP ${response.status}`)
  return response.json()
}

function uploadsPlaylistId(channelId) {
  return channelId.startsWith('UC') ? 'UU' + channelId.slice(2) : channelId
}

async function fetchVideos(ids, apiKey) {
  const data = await ytJson(
    'videos',
    {
      part: 'snippet,contentDetails,status',
      id: ids.join(','),
      fields:
        'items(id,snippet/title,contentDetails(duration,definition),status(embeddable,privacyStatus))',
    },
    apiKey
  )
  return data.items || []
}

async function runVerify(vidsPath, outPath, apiKey) {
  const vids = JSON.parse(readFileSync(vidsPath, 'utf8'))
  if (!Array.isArray(vids)) throw Error('--verify file must contain a JSON array of video IDs')
  const now = Math.floor(Date.now() / 1000)
  const keep = []
  const drop = []

  for (let i = 0; i < vids.length; i += 50) {
    const batch = vids.slice(i, i + 50)
    const items = await fetchVideos(batch, apiKey)
    const byId = new Map(items.map((item) => [item.id, item]))
    for (const vid of batch) {
      const item = byId.get(vid)
      if (item?.status?.embeddable === true && item.status?.privacyStatus === 'public')
        keep.push(vid)
      else drop.push(vid)
    }
  }

  const sql = []
  const quote = (v) => "'" + String(v).replaceAll("'", "''") + "'"
  for (let i = 0; i < drop.length; i += 50) {
    const list = drop
      .slice(i, i + 50)
      .map(quote)
      .join(', ')
    sql.push(
      `DELETE FROM song_keys WHERE song_id IN (SELECT id FROM songs WHERE vid IN (${list}));`
    )
    sql.push(`DELETE FROM songs WHERE vid IN (${list});`)
  }
  for (let i = 0; i < keep.length; i += 50) {
    const list = keep
      .slice(i, i + 50)
      .map(quote)
      .join(', ')
    sql.push(`UPDATE songs SET verified_at = ${now} WHERE vid IN (${list});`)
  }

  const text = sql.join('\n') + (sql.length ? '\n' : '')
  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true })
    writeFileSync(outPath, text)
  }
  console.log(JSON.stringify({ checked: vids.length, keep: keep.length, drop: drop.length }))
}

async function runSync(opts, apiKey) {
  const manifest = JSON.parse(readFileSync(CHANNELS_URL, 'utf8'))
  let channels = manifest.channels
  if (opts.channels?.length)
    channels = channels.filter(
      (c) => opts.channels.includes(c.handle) || opts.channels.includes(c.channelId)
    )
  if (opts.region) channels = channels.filter((c) => c.region.includes(opts.region))
  if (opts.edition) channels = channels.filter((c) => c.edition === opts.edition)

  const state =
    opts.state && existsSync(opts.state)
      ? JSON.parse(readFileSync(opts.state, 'utf8'))
      : { cursors: {}, done: {} }

  const entries = []
  let pages = 0
  let scanned = 0

  for (const channel of channels) {
    if (entries.length >= opts.maxSongs) break
    if (state.done[channel.channelId]) continue
    let pageToken = state.cursors[channel.channelId] || ''
    const playlistId = uploadsPlaylistId(channel.channelId)
    let channelCount = 0
    let channelPages = 0

    while (entries.length < opts.maxSongs) {
      if (opts.perChannel > 0 && channelCount >= opts.perChannel) break
      if (opts.maxPages > 0 && channelPages >= opts.maxPages) break
      const params = {
        part: 'contentDetails',
        playlistId,
        maxResults: '50',
        fields: 'nextPageToken,items/contentDetails/videoId',
      }
      if (pageToken) params.pageToken = pageToken
      const page = await ytJson('playlistItems', params, apiKey)
      pages++
      channelPages++
      const ids = (page.items || []).map((item) => item.contentDetails?.videoId).filter(Boolean)
      if (ids.length) {
        const videos = await fetchVideos(ids, apiKey)
        scanned += videos.length
        for (const video of videos) {
          const parsed = parseYouTubeEntry(video, channel)
          if (parsed) {
            entries.push(parsed)
            channelCount++
          }
          if (entries.length >= opts.maxSongs) break
          if (opts.perChannel > 0 && channelCount >= opts.perChannel) break
        }
      }
      pageToken = page.nextPageToken || ''
      if (pageToken) state.cursors[channel.channelId] = pageToken
      else {
        delete state.cursors[channel.channelId]
        state.done[channel.channelId] = true
        break
      }
    }
  }

  const pinyinFn = await createPinyinFn()
  const records = buildSongRecords(entries, pinyinFn)
  const keyRows = records.reduce((sum, r) => sum + r.keys.length, 0)
  const files = []

  if (!opts.dryRun) {
    if (opts.out) {
      if (opts.chunkSize > 0) {
        mkdirSync(opts.out, { recursive: true })
        for (let i = 0; i < records.length; i += opts.chunkSize) {
          const index = String(Math.floor(i / opts.chunkSize) + 1).padStart(3, '0')
          const file = `${opts.out.replace(/\/$/, '')}/batch-${index}.sql`
          writeFileSync(file, renderUpsertSql(records.slice(i, i + opts.chunkSize)))
          files.push(file)
        }
      } else {
        mkdirSync(dirname(opts.out), { recursive: true })
        writeFileSync(opts.out, renderUpsertSql(records))
        files.push(opts.out)
      }
    }
    if (opts.state) {
      mkdirSync(dirname(opts.state), { recursive: true })
      writeFileSync(opts.state, JSON.stringify(state, null, 2) + '\n')
    }
  }

  console.log(
    JSON.stringify({
      channels: channels.length,
      pages,
      scanned,
      accepted: records.length,
      estimatedWriteRows: records.length + keyRows,
      files: files.length,
      dryRun: opts.dryRun,
    })
  )
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    console.log(
      'Usage: node scripts/catalog-sync.mjs [--max-songs 3000] [--region zh|hk|en] [--edition karaoke|original] [--channels @jaychou,...] [--out batch.sql] [--state sync-state.json] [--verify vids.json] [--dry-run]'
    )
    return
  }
  const env = loadEnv('.env', process.env)
  const apiKey = env.YOUTUBE_API_KEY
  if (!apiKey) throw Error('Missing YOUTUBE_API_KEY in environment or .env')
  if (opts.verify) await runVerify(opts.verify, opts.out, apiKey)
  else await runSync(opts, apiKey)
}

if (import.meta.url === 'file://' + process.argv[1]) {
  main().catch((err) => {
    console.error(err.message)
    process.exit(1)
  })
}
