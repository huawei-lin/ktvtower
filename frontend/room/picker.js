import { bindTemplate, label, tr } from './language.js'
import { $, toast } from '../ui.js'
import { presentation } from './live.js'
import { resultTrack } from './online.js'
import { validQuery } from '../../shared/media.js'
import { browseSongs, recommendations } from './recommendations.js'

export async function lookup(path, signal) {
  const response = await fetch('/api/' + path, {
    credentials: 'omit',
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(7500)])
      : AbortSignal.timeout(7500),
  })
  if (!response.ok) throw Error('查询失败')
  return response.json()
}

let serial = 0
export function picker(root, render, send, enabled, memory, openSearch) {
  function matches(state, query, mode, online) {
    const tracks = presentation
      .searchSongs(state.tracks, query, mode, online)
      .filter((t) => !t.provider || enabled().includes(t.provider))
    return query.trim() ? tracks : browseSongs(tracks, state)
  }
  if (openSearch) {
    recommendations(root, memory, openSearch, render)
    return (state, ready) => (ready && !root.hidden ? matches(state, '', 'mv').slice(0, 20) : [])
  }
  root.insertAdjacentHTML(
    'beforebegin',
    `
    <div class="searchBox"><input id="search" type="search" maxlength="80" enterkeyhint="search" placeholder="搜歌名、歌手或拼音首字母" aria-label="搜索歌名、歌手或拼音首字母"><button class="primary" id="onlineSearch">搜索</button></div>
    <div id="filters">
      <button data-mode="all" aria-pressed="true">全部</button>
      <button data-mode="original" aria-pressed="false">原唱</button>
      <button data-mode="karaoke" aria-pressed="false">伴奏</button>
      <button data-mode="singer" aria-pressed="false">歌手</button>
      <button data-mode="mv" aria-pressed="false">MV</button>
      <button data-mode="lyrics" aria-pressed="false">同步歌词</button>
    </div>
    <div id="singers" hidden></div>
    <div id="searchTools"><span id="matches" role="status"></span><span id="editionHint" hidden></span></div>
    <p id="searchStatus" hidden role="status"></p>`
  )
  root.insertAdjacentHTML(
    'afterend',
    '<button class="secondary" id="more" hidden>显示更多</button>'
  )
  bindTemplate(root.parentElement)
  const input = $('search'),
    filters = $('filters'),
    artists = $('singers'),
    more = $('more'),
    external = $('onlineSearch'),
    status = $('searchStatus')
  let limit = 18,
    mode = 'all',
    online = [],
    request,
    requestKey = '',
    searchedKey = '',
    deadline
  function select(next, restoring = false) {
    const prev = mode
    mode = next
    memory?.visit('library', mode)
    for (const b of filters.children)
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
    artists.hidden = mode !== 'singer'
    if (restoring) return
    if (mode === 'singer') {
      input.value = ''
      reset()
      return
    }
    if (mode === 'lyrics') {
      cancel()
      note('')
      render()
      return
    }
    const q = input.value.trim()
    if (!q) {
      reset()
      return
    }
    if (!validQuery(q)) {
      cancel()
      online = []
      searchedKey = ''
      note('请输入歌名或歌手，请勿输入链接。')
      render()
      return
    }
    if (prev === 'singer' || prev === 'lyrics' || searchedKey !== q) {
      if (!request) note('按回车或点「搜索」在线查询')
    }
    render()
  }
  function drawArtists() {
    artists.replaceChildren()
    for (const artist of presentation.singers) {
      const b = document.createElement('button')
      b.textContent = artist
      b.onclick = () => {
        input.value = artist
        select('all', true)
        reset(true)
      }
      artists.append(b)
    }
  }
  drawArtists()
  filters.onclick = (e) => {
    if (e.target.dataset.mode) select(e.target.dataset.mode)
  }
  function cancel() {
    clearTimeout(deadline)
    if (request) send({ op: 'cancelSearch' })
    request = null
    requestKey = ''
  }
  function note(text) {
    status.hidden = !text
    label(status, text)
  }
  function reset(immediate = false, composing = false) {
    const q = input.value.trim()
    const key = (mode === 'mv' ? 'mv:' : 'all:') + q
    if (immediate && request && requestKey === key) return
    cancel()
    online = []
    searchedKey = ''
    limit = 18
    note('')
    if (mode !== 'lyrics' && mode !== 'singer' && q && !composing) {
      if (!validQuery(q)) note('请输入歌名或歌手，请勿输入链接。')
      else if (immediate) {
        note('正在搜索多个平台…')
        request = ++serial
        requestKey = key
        if (!send({ op: 'search', id: request, q, mv: mode === 'mv' })) {
          request = null
          requestKey = ''
          note('连接大屏后可在线搜索。')
          render()
          return
        }
        deadline = setTimeout(() => {
          cancel()
          note('搜索超时，请重试。')
          render()
        }, 10000)
      } else {
        note('按回车或点「搜索」在线查询')
      }
    }
    render()
  }
  input.oninput = (e) => {
    if (mode === 'singer') select('all')
    reset(false, e.isComposing)
  }
  input.oncompositionend = () => reset()
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) external.click()
  }
  external.onclick = () => {
    if (!input.value.trim()) return toast('请输入歌名或歌手')
    input.blur()
    reset(true)
  }
  more.onclick = () => {
    limit += 24
    render()
  }
  function results(state, ready) {
    const lyricsFilter = filters.querySelector('[data-mode=lyrics]')
    lyricsFilter.hidden = !state.tracks.some((t) => t.lyrics)
    if (ready && lyricsFilter.hidden && mode === 'lyrics') {
      mode = 'all'
      memory?.visit('library')
      for (const b of filters.children)
        b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
    }

    const browse = mode === 'singer'
    root.hidden = browse
    $('searchTools').hidden = browse
    if (browse) {
      more.hidden = true
      return []
    }
    const results = ready ? matches(state, input.value, mode, online) : []
    $('matches').textContent = !ready
      ? ''
      : input.value.trim()
        ? results[0]?.edition === '其他版本'
          ? tr('仅找到其他版本')
          : tr('找到 {0} 首', results.length)
        : tr('共 {0} 首', results.length)
    const hint = $('editionHint')
    hint.hidden = mode !== 'original' && mode !== 'karaoke'
    hint.textContent = tr(mode === 'original' ? '按标题筛选，可能含翻唱' : '根据标题和伴奏目录筛选')
    root.hidden = !results.length && !!status.textContent
    more.hidden = limit >= results.length
    return results.slice(0, limit)
  }

  results.refresh = drawArtists
  results.reset = reset
  results.dispose = cancel
  results.receive = (msg) => {
    if (!request || msg.id !== request || !input.isConnected) return
    online.push(...msg.tracks.map(resultTrack).filter(Boolean))
    if (msg.done) {
      clearTimeout(deadline)
      request = null
      requestKey = ''
      searchedKey = input.value.trim()
      note(
        msg.limited
          ? '搜索繁忙，请稍后再试。'
          : msg.partial
            ? '部分平台暂不可用，已显示可用结果。'
            : ''
      )
    }
    render()
  }
  if (memory && memory.filter !== 'all') select(memory.filter, true)
  return results
}
