import { execFileSync } from 'node:child_process'

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
let blocked = false
function reject(reason) {
  console.error('Commit blocked: ' + reason)
  blocked = true
}

for (const role of ['AUTHOR', 'COMMITTER']) {
  if (
    !/<[\w.+-]+@users\.noreply\.github\.com> \d+ [+-]\d{4}\s*$/i.test(
      git('var', 'GIT_' + role + '_IDENT')
    )
  )
    reject('use a GitHub noreply email for the ' + role.toLowerCase())
}

// Inspect the index. An unstaged edit may have removed a secret that Git will still commit.
const names = git('diff', '--cached', '--name-only', '-z', '--diff-filter=ACMRT', '--no-renames')
const privateFile =
  /^(?:\.env(?:\..*)?|\.dev\.vars(?:\..*)?|wrangler.*\.(?:jsonc?|toml)|.*\.(?:key|p8|pem|p12|pfx))$/i
const patterns = [
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----(?:\s|\\n)+[A-Za-z0-9+/]{24,}/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[\w]{60,}|AIza[\w-]{35}|cf[aus]t_[\w-]{30,})\b/,
  /\b(?:CLOUDFLARE_API_(?:TOKEN|KEY)|CF_API_(?:TOKEN|KEY)|GITHUB_TOKEN|YOUTUBE_API_KEY|APPLE_PRIVATE_KEY)["']?\s*[:=]\s*["']?[\w+/.-]{20,}/i,
  /\bFEEDBACK_TO["']?\s*[:=]\s*["']?[\w.+-]+@(?!(?:[\w-]+\.)*example\.(?:com|org|net)\b)[\w.-]+/i,
  /#r=[\w.-]{24,}/,
]
for (const name of names.split('\0').filter(Boolean)) {
  const base = name.split('/').at(-1)
  if (privateFile.test(base) && name !== 'wrangler.example.jsonc') {
    reject('local config or key file ' + JSON.stringify(name))
    continue
  }
  const content = git('cat-file', 'blob', ':' + name)
  if (patterns.some((pattern) => pattern.test(content)))
    reject('possible credential or private invitation in ' + JSON.stringify(name))
}
if (blocked) process.exitCode = 1
