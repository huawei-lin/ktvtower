import { checkPullRequest, englishProse } from '../scripts/contribution-text.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

const read = (path) => readFileSync(path, 'utf8')
test('contribution guides cover the same behaviors, tests and required checks', () => {
  const ids = 'CODE HOME ROOM LIFE QUEUE LIMIT FIND PLAY SYNC DATA RELEASE'.split(' ')
  const template = read('.github/pull_request_template.md')
  const tests = [
    ['CONTRIBUTING.md', 'README.zh.md'],
    ['CONTRIBUTING.en.md', 'README.md'],
  ].map(([file, readme]) => {
    const guide = read(file)
    assert.ok(read(readme).includes('](' + file + ')'))
    assert.ok(guide.includes('](' + readme + ')'))
    assert.ok(template.includes('/' + file))
    assert.deepEqual(
      [...guide.matchAll(/^### ([A-Z]+) ·/gm)].map((m) => m[1]),
      ids
    )
    const rows = [...guide.matchAll(/^\| ([A-Z]+) \|.*\(test\//gm)]
    assert.deepEqual(
      rows.map((m) => m[1]),
      ids
    )
    const links = [...guide.matchAll(/\]\(([^)#]+)/g)].map((m) => m[1])
    for (const path of links) assert.ok(existsSync(path), path)
    for (const name of ['KTV full regression', 'KTV review policy']) assert.ok(guide.includes(name))
    return links.filter((p) => p.startsWith('test/'))
  })
  assert.deepEqual(tests[0], tests[1])
  assert.ok(template.includes('npm run test:all'))
  assert.ok(template.includes('## Responsive layout evidence'))
  for (const [file, job] of [
    ['regression', 'KTV full regression'],
    ['review', 'KTV review policy'],
  ]) {
    const workflow = read('.github/workflows/' + file + '.yml')
    assert.ok(workflow.includes('name: ' + job))
    assert.match(workflow, /pull_request:\s+branches: \[main\]/)
    assert.doesNotMatch(workflow, /pull_request_target|secrets\.|:\s*write\b/)
    if (file === 'regression') assert.match(workflow, /npm run test:all/)
    else assert.doesNotMatch(workflow, /actions\/checkout/)
  }
})

test('English PR evidence is mandatory in each section even with all boxes checked', () => {
  const template = read('.github/pull_request_template.md')
  assert.doesNotMatch(template, /\p{Script=Han}/u)
  const sample = {
    title: 'Improve recommendations',
    body: template.replace(/^(## .+)$/gm, '$1\n\nVerified on a test device.'),
  }
  assert.deepEqual(checkPullRequest(sample, template), [])
  for (const body of [
    null,
    '',
    template,
    template.replaceAll('[ ]', '[x]'),
    sample.body.replace('## Changes', '## Other'),
    sample.body.replace(
      '## Responsive layout evidence\n\nVerified on a test device.',
      '## Responsive layout evidence'
    ),
    sample.body.replace('Verified on a test device.', 'TBD'),
    sample.body.replace('Verified on a test device.', '修复了问题'),
  ])
    assert.ok(checkPullRequest({ ...sample, body }, template).length)
  assert.ok(checkPullRequest({ ...sample, title: '改进推荐' }, template).length)
  assert.ok(englishProse('Fix the `推荐` tab'))
  assert.ok(!englishProse('Fix the 推荐 tab'))
})

test('README and contribution guide links resolve to files and section headings', () => {
  const documents = ['README.md', 'README.zh.md', 'CONTRIBUTING.md', 'CONTRIBUTING.en.md']
  for (const file of documents) {
    for (const [, link] of read(file).matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^https?:/.test(link)) continue
      const [path, fragment] = link.split('#')
      const target = path || file
      assert.ok(existsSync(target), file + ' links to missing ' + target)
      if (!fragment || !documents.includes(target)) continue
      const anchors = [...read(target).matchAll(/^#+ (.+)$/gm)].map(([, heading]) =>
        heading
          .toLowerCase()
          .replace(/[^\p{L}\p{N} _-]/gu, '')
          .replaceAll(' ', '-')
      )
      assert.ok(anchors.includes(fragment), file + ' links to missing ' + link)
    }
  }
})
