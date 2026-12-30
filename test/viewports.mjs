import assert from 'node:assert/strict'

export const sizes = [
  [320, 568],
  [360, 640],
  [390, 844],
  [430, 932],
  [667, 375],
  [768, 1024],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
]

// Exercise the real bottom sheet in place. A short viewport may need vertical
// scrolling, but its controls must remain reachable without horizontal panning.
export async function checkPlaybackLayout(phone, state) {
  const original = phone.viewportSize()
  await phone.waitForFunction(() => !document.querySelector('#panel').getAnimations().length)
  for (const [width, height] of sizes) {
    await phone.setViewportSize({ width, height })
    const issues = await phone.locator('#panel').evaluate((panel, disabled) => {
      const issues = []
      const get = (selector) => panel.querySelector(selector)
      const visible = (el) => el.getClientRects().length > 0
      const panelRect = panel.getBoundingClientRect()
      if (Math.abs(panelRect.bottom - innerHeight) > 2 || panel.scrollWidth > panel.clientWidth + 1)
        issues.push('sheet bounds')
      const sections = [
        '#mobileSong',
        '#mobileLine',
        '#phoneTime',
        '#phoneNext',
        '#controlGroup',
        '.commentLabel',
        '.commentRow',
        '#reactions',
      ]
        .map(get)
        .filter(visible)
      for (const [index, el] of sections.entries()) {
        if (
          index &&
          sections[index - 1].getBoundingClientRect().bottom > el.getBoundingClientRect().top + 1
        )
          issues.push('overlap before ' + (el.id || el.className))
      }
      const buttons = [...panel.querySelectorAll('#reactions button')]
      if (
        buttons.length !== 6 ||
        !buttons.every(
          (b) =>
            visible(b) &&
            b.offsetTop === buttons[0].offsetTop &&
            b.offsetWidth >= 44 &&
            b.offsetHeight >= 44
        )
      )
        issues.push('emoji targets')
      if (
        !visible(get('#reactionHint')) ||
        !visible(get('#commentText')) ||
        !visible(get('#sendComment'))
      )
        issues.push('missing interaction controls')
      if (
        get('#commentText').matches(':disabled') !== disabled ||
        buttons.some((b) => b.matches(':disabled') !== disabled)
      )
        issues.push('interaction state')
      for (const el of panel.querySelectorAll('button,input,#reactionHint,#phoneNext')) {
        if (!visible(el)) continue
        el.scrollIntoView({ block: 'center', behavior: 'instant' })
        const r = el.getBoundingClientRect()
        const name = el.id || el.dataset.action || el.dataset.cmd
        if (r.left < 0 || r.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 2)
          issues.push('clipped ' + name)
        if (
          el.matches('button,input') &&
          !el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
        )
          issues.push('covered ' + name)
      }
      panel.scrollTop = 0
      return issues
    }, state !== 'active')
    assert.deepEqual(issues, [], state + ' ' + width + 'x' + height + ' ' + issues.join(', '))
  }
  await phone.setViewportSize(original)
}
