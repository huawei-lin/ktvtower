// Progressive enhancement for the static music platform guide.
// All content remains readable and navigable when JavaScript is disabled.
const navLinks = [...document.querySelectorAll('[data-guide-nav]')]
const cards = [...document.querySelectorAll('.platformCard')]
const langSwitch = document.getElementById('guideLangSwitch')
const copiedText = document.body.dataset.copied || 'Copied'
const manualText = document.body.dataset.manual || 'Copy manually'
let currentId = ''

function validHash(raw) {
  const id = raw.replace(/^#/, '')
  return id && document.getElementById(id)?.matches('.platformCard') ? '#' + id : ''
}

function syncNavigation(fromUser = false) {
  const hash = validHash(location.hash) || '#' + (cards[0]?.id || 'youtube')
  const activeId = hash.slice(1)
  const changed = currentId && currentId !== activeId
  currentId = activeId
  for (const card of cards) card.hidden = card.id !== activeId
  for (const link of navLinks) {
    if (link.dataset.guideNav === activeId) link.setAttribute('aria-current', 'location')
    else link.removeAttribute('aria-current')
  }
  if (langSwitch) {
    const base = langSwitch.getAttribute('href').split('#')[0]
    langSwitch.setAttribute('href', base + (validHash(location.hash) || ''))
  }
  if (fromUser && changed) window.scrollTo({ top: 0, behavior: 'instant' })
}

addEventListener('hashchange', () => syncNavigation(true))
syncNavigation(false)

for (const button of document.querySelectorAll('[data-cmd="copyPrompt"]')) {
  button.addEventListener('click', async () => {
    const id = button.dataset.platform
    const source = document.getElementById('prompt-' + id)
    const status = document.getElementById('status-' + id)
    const manual = document.getElementById('manual-' + id)
    if (!source || !status || !manual) return
    const text = source.textContent
    try {
      if (!navigator.clipboard?.writeText) throw Error('clipboard unavailable')
      await navigator.clipboard.writeText(text)
      manual.hidden = true
      status.classList.remove('warn')
      status.textContent = copiedText
      status.hidden = false
    } catch {
      status.classList.add('warn')
      status.textContent = manualText
      status.hidden = false
      manual.hidden = false
      const box = manual.querySelector('textarea')
      if (box) {
        box.value = text
        box.focus()
        box.select()
      }
    }
  })
}
