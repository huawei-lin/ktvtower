import { bindTemplate, label as setLabel } from './language.js'
import portraits from './recommendation-art.json' with { type: 'json' }
import groups from './recommendations.json' with { type: 'json' }
import { videoProviders } from '../../shared/media.js'

export const songCategories = [
  ['KTV 必唱', '抖音神曲', '情歌对唱', '影视金曲'],
  ['80 年代', '90 年代', '00 年代', '10 年代', '20 年代'],
  ['粤语', '英语', '日语', '韩语'],
  ['乐队金曲', '华语男声', '华语女声'],
]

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
  b.value = label
  if (label) setLabel(b, label)
  b.onclick = click
  return b
}

function thumbnail(name, album) {
  const frame = document.createElement('span')
  frame.className = 'pickArt'
  frame.setAttribute('aria-hidden', 'true')
  frame.dataset.initial = Array.from(name)[0]
  const mid = album || portraits[name]
  if (mid) {
    const image = new Image(150, 150)
    image.alt = ''
    image.loading = 'lazy'
    image.decoding = 'async'
    image.referrerPolicy = 'no-referrer'
    image.onerror = () => image.remove()
    image.src =
      'https://y.gtimg.cn/music/photo_new/' +
      (album ? 'T002' : 'T001') +
      'R150x150M000' +
      mid +
      '.jpg'
    frame.append(image)
  }
  return frame
}

export function recommendations(root, memory, search, render) {
  const section = document.createElement('section')
  section.className = 'picks'
  section.innerHTML = `
    <div class="pickTabs" role="group" aria-label="推荐类型"></div>
    <div class="pickGroups" role="group" aria-label="推荐分类"></div>
    <div class="pickToolbar"><p class="muted"></p>
    <div class="pickPager" hidden>
      <button id="previousPicks">上一页</button>
      <span role="status"></span>
      <button id="nextPicks">下一页</button>
    </div></div>
    <div class="pickNames"></div>`
  bindTemplate(section)
  root.before(section)
  const [tabs, categories, toolbar, names] = section.children
  const [hint, pager] = toolbar.children
  const [previous, counter, next] = pager.children
  const pageSize = 12
  const featured = '精选 MV'
  const types = [featured, ...Object.keys(groups)]
  const active = Object.keys(groups).find((type) => Object.hasOwn(groups[type], memory.collection))
  const last = new Map()
  if (active) last.set(active, memory.collection)

  function choose(type, category) {
    last.set(type, category)
    memory.collection = category
    for (const b of categories.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.value === category))
    const items = groups[type][category]
    const total = Math.ceil(items.length / pageSize)
    pager.hidden = total <= 1
    setLabel(hint, type === '歌曲' ? '共 {0} 首' : '共 {0} 位', items.length)
    function page(index) {
      memory.collectionPage = index
      previous.disabled = index === 0
      next.disabled = index === total - 1
      counter.textContent = index + 1 + ' / ' + total
      names.replaceChildren()
      for (const item of items.slice(index * pageSize, (index + 1) * pageSize)) {
        const [name, artist, album] = Array.isArray(item) ? item : [item]
        const b = button(artist ? 'pickSong' : 'pickArtist', '', () => search(name))
        const label = document.createElement('span')
        label.textContent = name
        b.append(thumbnail(name, album), label)
        if (artist) {
          const detail = document.createElement('small')
          detail.textContent = artist
          label.append(detail)
        }
        names.append(b)
      }
    }
    previous.onclick = () => page(memory.collectionPage - 1)
    next.onclick = () => page(memory.collectionPage + 1)
    page(Math.min(memory.collectionPage, total - 1))
  }
  function select(type) {
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.value === type))
    root.hidden = type !== featured
    categories.hidden = names.hidden = !root.hidden
    categories.replaceChildren()
    names.replaceChildren()
    if (type === featured) {
      pager.hidden = true
      memory.collection = ''
      setLabel(hint, '点歌名查看其他版本，点「＋」直接点歌')
      return
    }
    const songs = type === '歌曲'
    categories.classList.toggle('songGroups', songs)
    const rows = songs ? songCategories : [Object.keys(groups[type])]
    for (const row of rows) {
      const parent = songs ? document.createElement('div') : categories
      for (const group of row) parent.append(button('pickGroup', group, () => choose(type, group)))
      if (songs) categories.append(parent)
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
  tabs.onclick =
    categories.onclick =
    pager.onclick =
      () => {
        names.firstElementChild?.scrollIntoView({ block: 'nearest' })
      }
  select(active || featured)
}
