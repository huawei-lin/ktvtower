import { media, parseShare } from '../shared/media.js'
import { $, toast } from './ui.js'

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
export function picker(input, render, add) {
  input.insertAdjacentHTML(
    'afterend',
    `
    <div class="sources">
      <a id="youtube" target="_blank" rel="noopener noreferrer">YouTube ↗</a>
      <a id="bili" target="_blank" rel="noopener noreferrer">哔哩哔哩 ↗</a>
      <button id="paste">粘贴链接</button>
    </div>
    <button hidden id="jamendo" class="secondary">搜索 Jamendo</button>
    <p id="pickHint"></p><div id="results" aria-live="polite"></div>`
  )
  const results = $('results'),
    hint = $('pickHint'),
    songs = $('songs'),
    jamendo = $('jamendo')
  let version = 0,
    enabled = false
  sources ??= lookup('sources').catch(() => ({}))
  sources.then((data) => {
    if (!input.isConnected) return
    enabled = !!data.jamendo
    jamendo.hidden = !enabled || !input.value.trim() || songs.hidden
  })
  $('paste').onclick = async () => {
    try {
      const content = await navigator.clipboard.readText()
      if (!content || !parseShare(content)) return toast('请先复制 YouTube 或哔哩哔哩的视频链接')
      if (!input.isConnected) return
      input.value = content.slice(0, 1600)
      update()
    } catch {
      input.focus()
      toast('请长按输入框，选择「粘贴」')
    }
  }
  function preview(track) {
    results.innerHTML =
      '<div class="preview"><small></small><input aria-label="显示名称" maxlength="64"><button class="primary">点这首</button></div>'
    results.querySelector('small').textContent = track.artist + ' · 可修改显示名称'
    const name = results.querySelector('input')
    name.value = track.title
    results.querySelector('button').onclick = () => add(media(track.id, name.value))
    hint.textContent =
      track.provider === 'bv'
        ? '请在大屏播放器暂停或继续，播完后手动切歌。'
        : '请选择允许嵌入的 MV，歌词以视频画面为准。'
    return name
  }
  async function update() {
    const current = ++version
    const query = input.value.trim()
    const track = parseShare(query)
    const link = !!track || /https?:\/\//i.test(query)
    const term = link ? '' : encodeURIComponent(query.slice(0, 100))
    $('youtube').href = 'https://www.youtube.com/' + (term ? 'results?search_query=' + term : '')
    $('bili').href = 'https://search.bilibili.com/all' + (term ? '?keyword=' + term : '')
    results.replaceChildren()
    songs.hidden = link
    jamendo.hidden = !enabled || !query || link
    render()
    if (!link) {
      hint.textContent = query
        ? '点上方平台搜索，复制视频链接回这里点歌。'
        : '想唱 MV？去平台找带歌词的视频，复制链接回来点歌。'
      return
    }
    if (!track) {
      hint.textContent = '没认出这个链接，请粘贴 YouTube 或哔哩哔哩的单个视频链接。'
      return
    }
    if (track.short) {
      hint.textContent = '正在识别哔哩哔哩短链接…'
      try {
        const { id } = await lookup('b23?code=' + track.short)
        if (current === version) preview(media(id, track.title))
      } catch {
        if (current === version) hint.textContent = '短链接解析失败，请粘贴完整视频网址或 BV 号。'
      }
      return
    }
    if (track.provider === 'jm') {
      hint.textContent = '正在检查 Jamendo 曲目…'
      try {
        const { tracks } = await lookup('jamendo?metadata=1&id=' + track.id)
        if (current === version) jamendoList(tracks)
      } catch {
        if (current === version) hint.textContent = '本站暂时无法播放这首 Jamendo 歌曲。'
      }
      return
    }
    const name = preview(track)
    if (track.provider === 'yt' && track.title === media(track.id).title) {
      try {
        const { title } = await lookup('title?id=' + track.id)
        if (current === version && name.value === track.title && document.activeElement !== name)
          name.value = title || track.title
      } catch {
        /* An unavailable title does not prevent a manual name. */
      }
    }
  }
  function jamendoList(tracks) {
    hint.textContent = tracks.length
      ? 'Jamendo · 请仅在许可范围内非商业使用。点曲名查看授权。'
      : '没有找到曲目，换个关键词试试。'
    for (const track of tracks) {
      const row = document.createElement('div')
      row.className = 'row'
      row.innerHTML =
        '<a class="meta" target="_blank" rel="noopener noreferrer"></a><button class="add">＋</button>'
      const a = row.querySelector('a')
      a.href = 'https://www.jamendo.com/track/' + track.id.slice(3)
      a.textContent = track.title
      row.querySelector('button').onclick = () => add(media(track.id, track.title))
      results.append(row)
    }
  }
  jamendo.onclick = async () => {
    const current = ++version
    hint.textContent = '正在搜索 Jamendo…'
    results.replaceChildren()
    songs.hidden = true
    try {
      const { tracks } = await lookup(
        'jamendo?q=' + encodeURIComponent(input.value.trim().slice(0, 80))
      )
      if (current === version) jamendoList(tracks)
    } catch {
      if (current === version) hint.textContent = '暂时无法搜索 Jamendo，请稍后重试。'
    }
  }
  input.oninput = update
  update()
}
