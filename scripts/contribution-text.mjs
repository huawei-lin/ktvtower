import { readFileSync } from 'node:fs'

// Catch obvious language mismatches. Reviewers still check meaning and accuracy.
// Allow localized UI examples in inline code, and snippets in fenced blocks.
export function englishProse(text) {
  const prose = text
    .replace(/<!--[^]*?-->/g, '')
    .replace(/```[^]*?```/g, '')
    .replace(/`[^`\n]*`/g, '')
    .replace(/https?:\/\/\S+/g, '')
  return (
    /[a-z]{2}/i.test(prose) &&
    !/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}\s]/u.test(prose)
  )
}

const sections = (text) =>
  text
    .replace(/<!--[^]*?-->/g, '')
    .split(/^## /m)
    .slice(1)
    .map((section) => {
      const [title, ...body] = section.split('\n')
      return {
        title: title.trim(),
        body: body
          .filter((line) => !/^\s*[-*] \[[ xX]\]/.test(line))
          .join('\n')
          .trim(),
      }
    })

export function checkPullRequest({ title, body }, template) {
  const issues = []
  if (!englishProse(title || '')) issues.push('Write the PR title in English.')
  const actual = sections(body || '')
  const expected = sections(template)
  if (
    actual.length !== expected.length ||
    expected.some(({ title }, i) => title !== actual[i].title)
  ) {
    issues.push('Use the headings in .github/pull_request_template.md in order.')
    return issues
  }
  if (!englishProse(body))
    issues.push('Write the PR description in English. Put localized examples in backticks.')
  for (const { title, body } of actual) {
    if (
      !englishProse(body) ||
      /^(?:[-*]\s*)?(?:none|todo|tbd|n\/?a|pending|\.\.\.)[.!]?$/i.test(body)
    )
      issues.push('Add an explanation under ' + title + '.')
  }
  return issues
}

export function checkMessage(path) {
  const message = readFileSync(path, 'utf8').replace(/^#.*$/gm, '').trim()
  if (!englishProse(message.split('\n')[0]) || !englishProse(message))
    throw Error('Write the commit subject and body in English.')
}
