import { readFileSync } from 'node:fs'
import { checkPullRequest, englishProse } from './contribution-text.mjs'
import { execFileSync } from 'node:child_process'

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
let blocked = false
function reject(reason) {
  console.error('Commit blocked: ' + reason)
  blocked = true
}

const noreply = /^[\w.+-]+@users\.noreply\.github\.com$/i
const privateFile =
  /^(?:\.env(?:\..*)?|\.dev\.vars(?:\..*)?|wrangler.*\.(?:jsonc?|toml)|.*\.(?:key|p8|pem|p12|pfx))$/i
const patterns = [
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----(?:\s|\\n)+[A-Za-z0-9+/]{24,}/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[\w]{60,}|AIza[\w-]{35}|cf[aus]t_[\w-]{30,})\b/,
  /\b(?:CLOUDFLARE_API_(?:TOKEN|KEY)|CF_API_(?:TOKEN|KEY)|GITHUB_TOKEN|YOUTUBE_API_KEY|APPLE_PRIVATE_KEY)["']?\s*[:=]\s*["']?[\w+/.-]{20,}/i,
  /\bFEEDBACK_TO["']?\s*[:=]\s*["']?[\w.+-]+@(?!(?:[\w-]+\.)*example\.(?:com|org|net)\b)[\w.-]+/i,
  /#r=[\w.-]{24,}/,
]
function checkFiles(names, revision) {
  for (const name of names.split('\0').filter(Boolean)) {
    const base = name.split('/').at(-1)
    const local = /^(?:AGENTS\.md$|产品设计\.md$|(?:test-results|\.wrangler|\.agents|\.codex)\/)/
    if (local.test(name) || (privateFile.test(base) && name !== 'wrangler.example.jsonc')) {
      reject('local config or key file ' + JSON.stringify(name))
      continue
    }
    const content = git('cat-file', 'blob', revision + ':' + name)
    if (patterns.some((pattern) => pattern.test(content)))
      reject('possible credential or private invitation in ' + JSON.stringify(name))
  }
}

const changes = ['--name-only', '-z', '--diff-filter=ACMRT', '--no-renames']
const args = process.argv.slice(2)
if (!args.length) {
  // Inspect the index even if the working copy was subsequently cleaned up.
  for (const role of ['AUTHOR', 'COMMITTER']) {
    const email = git('var', 'GIT_' + role + '_IDENT').match(/<([^<>]+)> \d+ [+-]\d{4}\s*$/)?.[1]
    if (!noreply.test(email)) reject('use a GitHub noreply email for the ' + role.toLowerCase())
  }
  checkFiles(git('diff', '--cached', ...changes), '')
} else {
  const [option, base, head] = args
  if (
    option !== '--range' ||
    args.length !== 3 ||
    ![base, head].every((s) => /^[a-f0-9]{40}$/.test(s))
  )
    throw Error('Expected --range and two full commit IDs')
  if (process.env.GITHUB_EVENT_NAME === 'pull_request') {
    const { pull_request } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
    const template = readFileSync('.github/pull_request_template.md', 'utf8')
    for (const issue of checkPullRequest(pull_request, template)) reject(issue)
  }
  // Check every PR commit. A later deletion does not remove a secret from history.
  for (const sha of git('rev-list', base + '..' + head)
    .split('\n')
    .filter(Boolean)) {
    const message = git('show', '-s', '--format=%B', sha).trim()
    if (!englishProse(message.split('\n')[0]) || !englishProse(message))
      reject('use English for commit ' + sha.slice(0, 8))
    const [author, committer] = git('show', '-s', '--format=%ae%x00%ce', sha).trim().split('\0')
    if (!noreply.test(author) || (!noreply.test(committer) && committer !== 'noreply@github.com'))
      reject('use GitHub noreply emails in commit ' + sha.slice(0, 8))
    checkFiles(
      git(
        'diff-tree',
        '--root',
        '--no-commit-id',
        '--diff-merges=first-parent',
        '-r',
        ...changes,
        sha
      ),
      sha
    )
  }
}
if (blocked) process.exitCode = 1
