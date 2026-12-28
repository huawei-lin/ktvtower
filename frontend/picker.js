import { $, toast } from './ui.js'
import { searchSongs, singers } from './search.js'
import { media } from '../shared/media.js'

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

let sources
export function picker(root, render) {
  root.insertAdjacentHTML(
    'beforebegin',
    `
    <input id="search" type="search" maxlength="80" enterkeyhint="search" placeholder="搜歌名、歌手或拼音首字母" aria-label="搜索歌名、歌手或拼音首字母">
    <div id="filters">
      <button data-mode="all" aria-pressed="true">全部</button>
      <button data-mode="singer" aria-pressed="false">歌手</button>
      <button data-mode="mv" aria-pressed="false">MV</button>
      <button data-mode="lyrics" aria-pressed="false">同步歌词</button>
    </div>
    <div id="singers" hidden></div>
    <div id="searchTools"><span id="matches" role="status"></span><button id="onlineSearch" hidden>在线搜索</button></div>
    <p id="searchStatus" hidden role="status"></p>`
  )
  root.insertAdjacentHTML(
    'afterend',
    '<button class="secondary" id="more" hidden>显示更多</button>'
  )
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
    providers = []
  function select(next) {
    mode = next
    for (const b of filters.children)
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
    artists.hidden = mode !== 'singer'
    if (mode === 'singer') input.value = ''
    reset()
  }
  for (const artist of singers) {
    const b = document.createElement('button')
    b.textContent = artist
    b.onclick = () => {
      input.value = artist
      select('all')
    }
    artists.append(b)
  }
  filters.onclick = (e) => {
    if (e.target.dataset.mode) select(e.target.dataset.mode)
  }
  function reset() {
    request?.abort()
    online = []
    limit = 18
    external.disabled = false
    external.hidden = !providers.length || !input.value.trim() || mode !== 'all'
    status.hidden = true
    render()
  }
  input.oninput = () => (mode === 'singer' ? select('all') : reset())
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) input.blur()
  }
  more.onclick = () => {
    limit += 24
    render()
  }
  sources ??= lookup('sources').catch(() => ({}))
  sources.then((data) => {
    if (!input.isConnected) return
    providers = ['youtube', 'jamendo'].filter((key) => data[key])
    external.hidden = !providers.length || !input.value.trim() || mode !== 'all'
    external.textContent =
      '搜索 ' + providers.map((x) => (x === 'youtube' ? 'YouTube' : 'Jamendo')).join(' / ')
  })
  external.onclick = async () => {
    const q = input.value.trim()
    if (!q || /:\/\//.test(q)) return toast('请输入歌名或歌手')
    const controller = (request = new AbortController())
    external.disabled = true
    status.hidden = false
    status.textContent = '正在搜索在线曲库…'
    const replies = await Promise.allSettled(
      providers.map((p) => lookup(p + '?q=' + encodeURIComponent(q), controller.signal))
    )
    if (controller.signal.aborted || !input.isConnected) return
    external.disabled = false
    online = replies
      .flatMap((r) => r.value?.tracks || [])
      .map((t) => media(t.id, t.title))
      .filter(Boolean)
    limit += online.length
    status.textContent = online.length
      ? '已合并在线结果，点 ＋ 加入歌单。'
      : replies.some((r) => r.status === 'rejected')
        ? '在线搜索暂时不可用，仍可点选内置曲目。'
        : '在线曲库没有更多匹配，试试歌手名。'
    render()
  }
  return (tracks) => {
    const browse = mode === 'singer'
    root.hidden = browse
    $('searchTools').hidden = browse
    if (browse) {
      more.hidden = true
      return []
    }
    const results = tracks.length ? searchSongs(tracks, input.value, mode, online) : []
    $('matches').textContent = !tracks.length
      ? ''
      : (input.value.trim() ? '找到 ' + results.length + ' 首' : '共 ' + results.length + ' 首') +
        ' · 点 ＋ 排歌'
    more.hidden = limit >= results.length
    return results.slice(0, limit)
  }
}
