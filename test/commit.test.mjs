import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

test('pre-commit inspects staged bytes, filenames and both emails without printing values', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'ktv-git-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = { ...process.env }
  for (const key of Object.keys(env))
    if (key.startsWith('GIT_') || key.startsWith('GITHUB_')) delete env[key]
  const git = (...args) => execFileSync('git', args, { cwd, env })
  const check = (overrides = {}, ...args) =>
    spawnSync(process.execPath, [resolve('scripts/check-commit.mjs'), ...args], {
      cwd,
      env: { ...env, ...overrides },
      encoding: 'utf8',
    })
  git('init', '-q')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', '123+test@users.noreply.github.com')
  const stage = (name, data) => {
    writeFileSync(join(cwd, name), data)
    git('add', '-f', name)
  }
  stage('wrangler.example.jsonc', '{}')
  assert.equal(check().status, 0)
  for (const role of ['AUTHOR', 'COMMITTER'])
    assert.equal(check({ ['GIT_' + role + '_EMAIL']: 'personal@example.org' }).status, 1)
  for (const name of [
    'AGENTS.md',
    '产品设计.md',
    '.env.local',
    '.dev.vars',
    'private.p8',
    'wrangler.production.jsonc',
    'wrangler.test.jsonc',
  ]) {
    stage(name, '{}')
    assert.match(check().stderr, /local config or key file/)
    git('rm', '--cached', '-q', name)
  }
  const sample = 'sensitive'.repeat(5)
  for (const prefix of [
    'ghp_',
    'CLOUDFLARE_API_TOKEN=',
    '#r=',
    '-----BEGIN PRIVATE KEY-----\n',
    'FEEDBACK_TO=to@',
  ]) {
    stage('a file.txt', prefix + sample)
    writeFileSync(join(cwd, 'a file.txt'), 'clean')
    const result = check()
    assert.equal(result.status, 1)
    assert.match(result.stderr, /a file.txt/)
    assert.ok(!result.stderr.includes(sample))
  }
  git('add', 'a file.txt')
  assert.equal(check().status, 0)
  const commit = () => {
    git('commit', '-qm', 'test')
    return git('rev-parse', 'HEAD').toString().trim()
  }
  const base = commit()
  stage('a file.txt', 'safe')
  const clean = commit()
  const range = (head) => check({}, '--range', base, head)
  assert.equal(range(clean).status, 0)
  assert.notEqual(range('--all').status, 0)
  stage('a file.txt', '#r=' + sample)
  commit()
  stage('a file.txt', 'safe')
  const history = range(commit())
  assert.equal(history.status, 1)
  assert.match(history.stderr, /possible credential/)
  assert.ok(!history.stderr.includes(sample))
  const before = git('rev-parse', 'HEAD').toString().trim()
  stage('a file.txt', 'another change')
  git('commit', '-qm', '修复推荐')
  assert.match(
    check({}, '--range', before, git('rev-parse', 'HEAD').toString().trim()).stderr,
    /use English/
  )
  git('config', 'user.email', 'personal@example.org')
  stage('a file.txt', 'safe again')
  const identity = check({}, '--range', git('rev-parse', 'HEAD').toString().trim(), commit())
  assert.equal(identity.status, 1)
  assert.match(identity.stderr, /noreply emails/)
  assert.ok(!identity.stderr.includes('personal@example.org'))
})
