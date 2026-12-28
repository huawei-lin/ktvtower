import groups from './recommendations.json' with { type: 'json' }
import { videoProviders } from '../../shared/media.js'

// Input is already ranked and filtered by source. Prefer a copy already in
// the room so the visible + reflects its playing/queued state.
export function browseSongs(tracks, state) {
  const selected = new Set(state.queue.map((item) => item.id))
  selected.add(state.current?.id)
  const picks = new Map()
  for (const track of tracks) {
    const key =
      videoProviders.includes(track.provider) && track.names[0] && track.singer[0]
        ? track.singer[0] + ':' + track.names[0]
        : track.id
    const previous = picks.get(key)
    if (!previous || (selected.has(track.id) && !selected.has(previous.id))) picks.set(key, track)
  }
  return [...picks.values()]
}

function button(action, label, click) {
  const b = document.createElement('button')
  b.dataset.action = action
  b.textContent = label
  b.onclick = click
  return b
}

export function recommendations(root, memory, search, render) {
  const section = document.createElement('section')
  section.className = 'picks'
  section.innerHTML = `
    <div class="pickTabs" role="group" aria-label="推荐类型"></div>
    <div class="pickGroups" role="group" aria-label="推荐分类"></div>
    <p class="muted"></p>
    <div class="pickNames"></div>`
  root.before(section)
  const [tabs, categories, hint, names] = section.children
  const featured = '精选 MV'
  const types = [featured, ...Object.keys(groups)]
  const active = Object.keys(groups).find((type) => Object.hasOwn(groups[type], memory.collection))
  const last = new Map()
  if (active) last.set(active, memory.collection)

  function choose(type, category) {
    last.set(type, category)
    memory.collection = category
    for (const b of categories.children)
      b.setAttribute('aria-pressed', String(b.textContent === category))
    names.replaceChildren()
    for (const item of groups[type][category]) {
      const [name, artist] = Array.isArray(item) ? item : [item]
      const b = button(artist ? 'pickSong' : 'pickArtist', name, () => search(name))
      if (artist) {
        const detail = document.createElement('small')
        detail.textContent = artist
        b.append(detail)
      }
      names.append(b)
    }
  }
  function select(type) {
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.textContent === type))
    root.hidden = type !== featured
    categories.hidden = names.hidden = !root.hidden
    categories.replaceChildren()
    names.replaceChildren()
    if (type === featured) {
      memory.collection = ''
      hint.textContent = '点歌名查看其他版本，点「＋」直接点歌'
      return
    }
    hint.textContent = type === '歌曲' ? '点歌名填入搜索框' : '点歌手名填入搜索框'
    for (const group of Object.keys(groups[type])) {
      categories.append(button('pickGroup', group, () => choose(type, group)))
    }
    choose(type, last.get(type) || Object.keys(groups[type])[0])
  }
  for (const type of types) {
    tabs.append(
      button('pickTab', type, () => {
        select(type)
        render()
      })
    )
  }
  // On short screens the fixed navigation can hide the entire first row.
  // Only reveal it on an explicit choice, never on refresh or reconnect.
  tabs.onclick = categories.onclick = () => {
    names.firstElementChild?.scrollIntoView({ block: 'nearest' })
  }
  select(active || featured)
}
