import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

// Record only stable action names in this process. No user data, URLs or room IDs.
const used = new Set()
if (process.env.KTV_CONTROL_OUT) {
  process.on('exit', () => {
    try {
      writeFileSync(process.env.KTV_CONTROL_OUT, JSON.stringify([...used]))
    } catch {
      // Ignore temp cleanup races on abnormal exit.
    }
  })
}
export async function observe(page) {
  if (!process.env.KTV_CONTROL_AUDIT) return
  await page.exposeFunction('recordControl', (key) => {
    used.add(key)
  })
  await page.addInitScript(() => {
    if (window !== top) return
    const record = (e) => {
      const el = e.target.closest?.('button, input, textarea, summary, a')
      if (!el || el.disabled) return
      if (e.type === 'click' && el.matches('input,textarea')) return
      const key =
        el.id ||
        el.dataset.cmd ||
        el.dataset.mode ||
        el.dataset.action ||
        (el.closest('#demoSongs') ? 'preview' : null)
      if (key) window.recordControl(key)
      else if (el.tagName === 'SUMMARY')
        window.recordControl(el.closest('#faq') ? 'faq' : 'details')
      else if (el.tagName === 'A')
        window.recordControl(el.hash || (el.matches('.source') ? 'github' : 'unknown'))
      else window.recordControl('unknown')
    }
    document.addEventListener('click', record, true)
    document.addEventListener('input', record, true)
  })
}

export function verify(extra = []) {
  for (const key of extra) used.add(key)
  const expected = new Set([
    'preview',
    'pickTab',
    'pickGroup',
    'pickSong',
    'pickArtist',
    'clap',
    'cheer',
    'flower',
    'heart',
    'six',
    'party',
    'add',
    'top',
    'up',
    'remove',
    'library',
    'faq',
    'details',
    'github',
    'kick',
    'grant',
    'revoke',
    '#guide',
    '#faq',
    '#home',
    '#privacy',
    'langSwitch',
  ])
  for (const name of readdirSync('frontend', { recursive: true }).filter((n) =>
    /\.(js|html)$/.test(n)
  )) {
    const src = readFileSync('frontend/' + name, 'utf8')
    for (const [tag] of src.matchAll(/<(?:button|input|textarea)\b[^>]*>/g)) {
      if (/\breadonly\b/.test(tag)) continue
      const key = tag.match(/(?:id|data-mode|data-cmd)="([^"]+)"/)?.[1]
      assert.ok(key, 'Control has no test identifier in ' + name + ': ' + tag)
      expected.add(key)
    }
  }
  assert.ok(!used.has('unknown'), 'Assign a stable action to the dynamic control')
  const missing = [...expected].filter((id) => !used.has(id))
  console.log(
    'Exercised ' + (expected.size - missing.length) + ' of ' + expected.size + ' control types'
  )
  assert.deepEqual(missing, [], 'Controls missing interactions: ' + missing.join(', '))
}
