// Only the dictionary is downloaded. No text is sent to a pronunciation API.
export async function loadReadings(language) {
  try {
    if (language === 'ja') return (await import('./romaji.js')).romaji
    if (language === 'yue') return (await import('./jyutping.js')).jyutping
  } catch {
    // A missing optional dictionary must not block lyrics, playback or timing.
  }
}

export function annotate(node, read) {
  const text = node.textContent
  if (!text || !read || node.querySelector('ruby')) return
  const fragment = document.createDocumentFragment()
  for (const [word, sound] of read(text)) {
    if (!sound) {
      fragment.append(word)
      continue
    }
    const ruby = document.createElement('ruby')
    const rt = document.createElement('rt')
    rt.setAttribute('aria-hidden', 'true')
    const tone = sound.match(/[1-6]$/)?.[0]
    if (tone) {
      const sup = document.createElement('sup')
      sup.textContent = tone
      rt.append(sound.slice(0, -1), sup)
    } else rt.textContent = sound
    ruby.append(word, rt)
    fragment.append(ruby)
  }
  node.replaceChildren(fragment)
}
