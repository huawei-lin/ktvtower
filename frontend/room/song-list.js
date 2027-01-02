import { tr } from './language.js'
import { $, icon } from '../ui.js'
import { artwork, validArtwork } from '../../shared/media.js'
import { presentation } from './live.js'

// A search result can carry fresher artwork than the room snapshot.
export function appleCover(track, cache) {
  if (track.provider === 'am' || track.provider === 'sp')
    return validArtwork(track.artwork) ? track.artwork : cache.get(track.id)
}

function fallbackArt(t) {
  const art = document.createElement('canvas')
  art.width = art.height = 88
  art.className = 'thumb'
  art.getContext('2d').drawImage($('cover'), 0, 0, 88, 88)
  art.style.filter =
    'hue-rotate(' + [...t.id].reduce((n, c) => n + c.charCodeAt(0), 0) * 17 + 'deg)'
  return art
}

export function songArt(t, appleArt) {
  const cover = document.createElement('span')
  cover.className = 'songArt'
  const src = artwork(t.id) || appleCover(t, appleArt)
  if (src) {
    cover.classList.add('photo')
    const img = new Image()
    img.alt = ''
    img.loading = 'lazy'
    img.decoding = 'async'
    img.referrerPolicy = 'no-referrer'
    img.onerror = () => {
      img.remove()
      cover.classList.remove('photo')
      if (!cover.querySelector('canvas')) cover.append(fallbackArt(t))
    }
    img.src = src
    cover.append(img)
  } else {
    cover.append(fallbackArt(t))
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

function queueButtons(item, track, first, control, myId, send) {
  const actions = document.createElement('div')
  actions.className = 'queueActions'
  const available = presentation.queueActions(first, control, control || item.peer === myId)
  const suffix = ' ' + track.title + (item.name ? ' · ' + item.name : '')
  for (const [key, label, op] of available) {
    const button = action(key, label, op, () => send(op, item.seq))
    button.setAttribute('aria-label', tr(label) + suffix)
    actions.append(button)
  }
  return actions
}

export function renderSongs(
  root,
  { state, view, entries, connected, control, myId, enabled, appleArt, openSearch, send, addSong }
) {
  if (!entries.length) {
    root.replaceChildren()
    return showEmpty(root, view, connected, state.ready, openSearch)
  }
  const fragment = document.createDocumentFragment()
  const browsing = view === 'library'
  const tracks = browsing ? null : new Map(state.tracks.map((track) => [track.id, track]))
  const queue = new Set(state.queue.map((entry) => entry.id))
  for (const item of entries) {
    const row = document.createElement('div')
    row.className = 'row'
    const t = browsing ? item : tracks.get(item.id)
    row.dataset.trackId = t.id
    if (view === 'queue') row.dataset.seq = String(item.seq)
    const meta = document.createElement('div')
    meta.className = 'meta'
    meta.innerHTML = '<strong></strong><small></small>'
    meta.querySelector('strong').textContent = t.title
    row.append(meta)
    const current = state.current?.id === item.id
    const queued = queue.has(item.id)
    row.prepend(songArt(t, appleArt))
    row.classList.toggle('singing', current && view === 'library')
    const source = tr(
      { yt: 'YouTube', am: 'Apple Music' }[t.provider] || (t.lyrics ? '同步歌词' : '无歌词')
    )
    const small = meta.querySelector('small')
    if (browsing) {
      const parts = []
      if (t.edition === '其他版本') {
        parts.push(tr('其他版本'))
      } else if (t.edition === '伴奏' || t.catalogEdition === 'karaoke') {
        const tag = document.createElement('span')
        tag.className = 'edTag karaoke'
        tag.textContent = tr('伴奏')
        parts.push(tag)
      } else if (t.catalogEdition === 'original') {
        const tag = document.createElement('span')
        tag.className = 'edTag original'
        tag.textContent = tr('原唱')
        parts.push(tag)
      }
      for (const text of [source.startsWith(t.artist) ? null : t.artist, source]) {
        if (text) parts.push(text)
      }
      if (t.mv) {
        const mvTag = document.createElement('span')
        mvTag.className = 'edTag mv'
        mvTag.textContent = 'MV'
        parts.push(mvTag)
      }
      for (const text of [t.source, current ? tr('正在播放') : queued ? tr('已点') : null]) {
        if (text) parts.push(text)
      }
      parts.forEach((part, index) => {
        if (index) small.append(' · ')
        small.append(part)
      })
    } else {
      small.textContent = tr('来自 {0}', item.name)
    }
    if (view === 'queue') {
      const actions = queueButtons(item, t, item === state.queue[0], control, myId, send)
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
    fragment.append(row)
  }
  root.replaceChildren(fragment)
}
