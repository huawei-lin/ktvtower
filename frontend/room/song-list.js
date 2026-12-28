import { tr } from './language.js'
import { $, icon } from '../ui.js'
import { artwork, validArtwork } from '../../shared/media.js'
import { presentation } from './live.js'

// A search result can carry fresher artwork than the room snapshot.
export function appleCover(track, cache) {
  if (track.provider === 'am')
    return validArtwork(track.artwork) ? track.artwork : cache.get(track.id)
}

export function songArt(t, appleArt) {
  const art = document.createElement('canvas')
  art.width = art.height = 88
  art.className = 'thumb'
  art.getContext('2d').drawImage($('cover'), 0, 0, 88, 88)
  art.style.filter =
    'hue-rotate(' + [...t.id].reduce((n, c) => n + c.charCodeAt(0), 0) * 17 + 'deg)'
  const cover = document.createElement('span')
  cover.className = 'songArt'
  cover.append(art)
  const src = artwork(t.id) || appleCover(t, appleArt)
  if (src) {
    cover.classList.add('photo')
    const img = new Image()
    img.alt = ''
    img.loading = 'lazy'
    img.referrerPolicy = 'no-referrer'
    img.onerror = () => {
      const backup = artwork(t.id, true)
      if (backup && backup !== img.src) img.src = backup
      else img.remove()
    }
    img.onload = () => {
      // Tencent can return its 213×120 "no picture" placeholder with HTTP 200.
      if (t.provider === 'qq' && img.naturalWidth === 213 && img.naturalHeight === 120)
        img.onerror()
    }
    img.src = src
    cover.append(img)
  }
  return cover
}
function showEmpty(root, view, connected, ready, openSearch) {
  const labels = {
    library: $('search')?.value.trim()
      ? '未找到匹配歌曲，请尝试其他关键词'
      : connected
        ? ready
          ? '暂无曲目，请搜索或检查音乐来源'
          : '正在加载曲库…'
        : '连接大屏后可查看曲库',
    recommend: connected ? '当前来源暂无推荐 MV' : '连接大屏后可查看推荐',
    queue: '待播列表为空',
    history: '暂无已唱歌曲',
  }
  const empty = document.createElement('div')
  empty.className = 'empty'
  empty.textContent = tr(labels[view])
  if (view === 'queue') {
    const more = document.createElement('button')
    more.dataset.action = 'library'
    more.className = 'secondary'
    more.textContent = tr('搜索歌曲')
    more.onclick = () => openSearch('')
    empty.append(document.createElement('br'), more)
  }
  root.append(empty)
}

function action(key, label, op, onClick) {
  const button = document.createElement('button')
  button.dataset.action = op
  icon(button, key, label)
  button.onclick = onClick
  return button
}

function queueButtons(item, first, control, myId, send) {
  const actions = document.createElement('div')
  actions.className = 'queueActions'
  const available = presentation.queueActions(first, control, control || item.peer === myId)
  for (const [key, label, op] of available) {
    actions.append(action(key, label, op, () => send(op, item.seq)))
  }
  return actions
}

export function renderSongs(
  root,
  { state, view, entries, connected, control, myId, enabled, appleArt, openSearch, send, addSong }
) {
  root.replaceChildren()
  if (!entries.length) return showEmpty(root, view, connected, state.ready, openSearch)
  const browsing = view === 'library' || view === 'recommend'
  const tracks = browsing ? null : new Map(state.tracks.map((track) => [track.id, track]))
  const queue = new Set(state.queue.map((entry) => entry.id))
  for (const item of entries) {
    const row = document.createElement('div')
    row.className = 'row'
    const t = browsing ? item : tracks.get(item.id)
    const meta = document.createElement(view === 'recommend' ? 'button' : 'div')
    meta.className = 'meta'
    meta.innerHTML = '<strong></strong><small></small>'
    meta.querySelector('strong').textContent = t.title
    if (view === 'recommend') {
      meta.dataset.action = 'pickMV'
      meta.onclick = () => openSearch(t.title)
    }
    row.append(meta)
    const current = state.current?.id === item.id
    const queued = queue.has(item.id)
    row.prepend(songArt(t, appleArt))
    row.classList.toggle('singing', current && view === 'library')
    if (t.provider === 'jm') {
      const details = document.createElement('a')
      details.href = 'https://www.jamendo.com/track/' + t.id.slice(3)
      details.rel = 'noopener noreferrer'
      details.target = '_blank'
      details.textContent = tr('查看许可 ↗')
      meta.append(details)
    }
    const source = tr(
      { yt: 'YouTube MV', qq: 'QQ 音乐 MV', jm: 'Jamendo', am: 'Apple Music' }[t.provider] ||
        (t.lyrics ? '同步歌词' : '无歌词')
    )
    const line = [
      tr(t.edition),
      source.startsWith(t.artist) ? null : t.artist,
      source,
      t.source,
      t.definition === 'hd' ? tr('高清') : null,
      current ? tr('正在播放') : queued ? tr('已点') : null,
    ]
    meta.querySelector('small').textContent = browsing
      ? line.filter(Boolean).join(' · ')
      : tr('来自 {0}', item.name)
    if (view === 'queue') {
      const actions = queueButtons(item, item === state.queue[0], control, myId, send)
      if (actions.childElementCount) row.append(actions)
    } else {
      const b = action(current || queued ? 'Check' : 'Plus', tr('点歌 {0}', t.title), 'add', () =>
        addSong(t)
      )
      if (t.provider)
        b.setAttribute('aria-label', tr('点歌 {0}', t.title) + ' · ' + t.artist + ' · ' + source)
      row.append(b)
      b.className = 'add'
      b.disabled = current || queued || !!(t.provider && !enabled.includes(t.provider))
    }
    root.append(row)
  }
}
