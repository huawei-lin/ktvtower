import { random } from '../../shared/sealed.js'
import { claimHost, hostSession, remembered } from '../session.js'
import { home } from '../home/home.js'
import { $, modal, close, icon, toast } from '../ui.js'
import { invitations } from './invitation.js'
import { quickJoin } from './quick.js'
import { landscape } from '../landscape.js'
import { invite, connect } from './pair.js'
import { catalog } from './catalog.js'
import { artwork, media } from '../../shared/media.js'
import { displayName } from '../../shared/name.js'
import { searchFor, stopSearches } from './online.js'
import { openMembers, updateMembers } from './members.js'
import { picker, lookup } from './picker.js'
import { createVideo } from './video.js'
import { lines } from './lyrics.js'

function paint() {
  const land = $('land')
  land.width = Math.min(2400, Math.round(innerWidth * devicePixelRatio))
  land.height = Math.round((land.width * innerHeight) / innerWidth)
  landscape(land)
}
const homePage = $('home')
function enterStage() {
  homePage.remove()
  document.body.classList.remove('landing')
  window.scrollTo(0, 0)
  paint()
  landscape($('cover'), true)
  let resize
  window.onresize = () => {
    clearTimeout(resize)
    resize = setTimeout(paint, 150)
  }
}
// Browsing the homepage keeps the same worker, invitation and peer connections.
function browseHome() {
  close()
  if (state.current) {
    pendingSeek = position()
    switchTrack(true)
    savePlayback()
  }
  clearTimeout(quietTimer)
  document.body.classList.remove('hosting', 'quiet')
  document.body.classList.add('landing')
  document.body.prepend(homePage)
  homePage.hidden = false
  $('toast').hidden = true
  home(resumeRoom)
  $('createRoom').firstChild.textContent = '回到房间 '
  $('homeHint').textContent = '房间 ' + roomNumber + ' 仍开放，手机可以继续点歌。回到房间后再播放。'
  window.scrollTo(0, 0)
  tick(true)
}
function resumeRoom() {
  if (!checkExpiry()) return
  history.replaceState(
    null,
    '',
    location.pathname + location.search + (session.data.offline ? '#offline' : '')
  )
  enterStage()
  document.body.classList.add('hosting')
  wake()
  tick(true)
}
const audio = $('audio')
let library = new Map()
const providers = ['yt', 'bv', 'qq', 'jm']
let enabled = providers,
  hasJamendo = false
let previewTrack
const peers = new Map(),
  offsets = new Map()
let joinCode = location.hash.startsWith('#join=') ? location.hash.slice(6) : ''
let sharedCode = location.hash.startsWith('#r=') ? location.hash.slice(3) : ''
const guest = !!(joinCode || sharedCode)
// A visual label only. Each invitation has independent routing and key material.
let roomNumber,
  session,
  restoring,
  leaving = false
let state = { tracks: [], queue: [], history: [], count: 0 }
let worker,
  admission,
  channel,
  myId = 'host',
  admin = !guest,
  view = 'library',
  nickname = ''
let track,
  playback = {},
  scrubbing = false
const song = (id) => state.tracks.find((t) => t.id === id)
const send = (op, id, value) => {
  const cmd = {
    op,
    id: op === 'next' && id == null ? state.current?.seq : id,
    value,
    control: state.control,
    order: state.order,
  }
  if (guest) {
    if (!channel?.send(cmd)) toast('请重新配对')
  } else worker.postMessage({ type: 'command', peer: 'host', cmd })
}
function checkExpiry() {
  if (leaving || !session) return false
  if (Date.now() < session.data.expires) return true
  changeRoom()
  return false
}
const members = new Map()
let memberNumber = 0
function publishMembers() {
  const list = Array.from(members.values(), ({ id, admin, name, number }) => ({
    id,
    admin,
    name,
    number,
  }))
  updateMembers(list)
  for (const member of members.values())
    if (member.admin) peers.get(member.id)?.send({ type: 'members', list })
}
function kick(id, actor = 'host') {
  const target = members.get(id)
  const notify = (message) =>
    actor === 'host' ? toast(message) : peers.get(actor)?.send({ type: 'notice', message })
  if (!target || target.admin) return notify('成员已离开或无法移除')
  const peer = peers.get(id)
  target.leave()
  peer.send({ type: 'kicked' })
  setTimeout(() => peer.stop(), 500)
  session.touch()
  admission.configure(session.data.locked, session.data.localOnly)
  notify('已移除成员，旧邀请已失效')
}
function register(id, admin, peer) {
  if (!checkExpiry()) {
    peer.stop()
    return
  }
  peers.set(id, peer)
  const welcome = () => peer.send({ type: 'welcome', id, admin, roomNumber, enabled })
  welcome()
  worker.postMessage({ type: 'join', peer: id, admin })
  const search = searchFor(peer, () => session.touch())
  function leave() {
    if (peers.get(id) !== peer) return
    search.cancel()
    peers.delete(id)
    members.delete(id)
    worker.postMessage({ type: 'leave', peer: id })
    publishMembers()
  }
  const member = { id, admin, number: ++memberNumber, name: '', leave }
  members.set(id, member)
  publishMembers()
  let windowStart = 0,
    burst = 0
  return {
    message(cmd) {
      if (peers.get(id) !== peer || !cmd || !checkExpiry()) return
      if (performance.now() - windowStart > 500) {
        windowStart = performance.now()
        burst = 0
      }
      if (++burst > 12 || JSON.stringify(cmd).length > 512) return
      if (cmd.op === 'hello') {
        welcome()
        if (admin) publishMembers()
        return
      }
      const requested = cmd.op === 'add' && media(cmd.id)
      if (requested && !enabled.includes(requested.provider))
        return peer.send({ type: 'notice', message: '房主已关闭该音乐来源' })
      if (cmd.op === 'kick') return admin ? kick(cmd.id, id) : undefined
      if (cmd.op === 'search')
        return search.run(cmd, hasJamendo ? enabled : enabled.filter((p) => p !== 'jm'))
      if (cmd.op === 'cancelSearch') return search.cancel()
      if (cmd.op === 'name' && displayName(cmd.value)) {
        member.name = displayName(cmd.value)
        publishMembers()
      }
      worker.postMessage({ type: 'command', peer: id, cmd })
    },
    leave,
  }
}
function broadcast(payload) {
  for (const p of peers.values()) p.send(payload)
}
function publishLibrary() {
  const tracks = Array.from(library.values(), ({ title, artist, id, rows }) => ({
    title,
    artist,
    id,
    lyrics: !!rows.length,
  }))
  worker.postMessage({ type: 'library', tracks, saved: restoring })
}
let video
const paused = () => video?.paused ?? audio.paused
const position = () => video?.position ?? (bufferUrl ? audio.currentTime || 0 : pendingSeek)
function savePlayback() {
  if (leaving || !session || !state.tracks.length) return
  session.capture(state, position())
}
function host(saved, offline) {
  session = hostSession(saved, offline)
  lookup('sources')
    .then((info) => {
      hasJamendo = !!info.jamendo
    })
    .catch(() => {})
  if (Array.isArray(session.data.enabled))
    enabled = providers.filter((p) => session.data.enabled.includes(p))
  restoring = session.data.playlist
  // Timers can be suspended when a laptop sleeps. Check before accepting input too.
  function deadline() {
    if (checkExpiry()) setTimeout(deadline, Math.max(1, session.data.expires - Date.now()))
  }
  deadline()
  document.addEventListener('visibilitychange', checkExpiry)
  window.addEventListener('focus', checkExpiry)
  for (const event of ['click', 'keydown', 'input'])
    document.addEventListener(
      event,
      (e) => {
        if (leaving) return e.stopImmediatePropagation()
        if (!e.isTrusted) return
        if (!checkExpiry()) return e.stopImmediatePropagation()
        if (!homePage.contains(e.target) || e.target.closest('#createRoom')) session.touch()
      },
      true
    )
  window.addEventListener(
    'pagehide',
    () => {
      stopSearches()
      admission?.stop()
      if (!leaving) {
        savePlayback()
        session.save()
      }
      leaving = true
    },
    { once: true }
  )
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload()
  })
  document.addEventListener('visibilitychange', savePlayback)
  setInterval(() => {
    if (!leaving && !paused()) savePlayback()
  }, 5000)

  enterStage()
  document.body.classList.add('hosting')
  roomNumber = session.data.number
  $('roomNumber').hidden = false
  $('roomNumber').textContent = $('pinRoom').textContent = '房间 ' + roomNumber
  document.title = 'KTV Tower · 房间 ' + roomNumber
  worker = new Worker(URL.createObjectURL(new Blob([ROOM_WORKER], { type: 'text/javascript' })))
  worker.onmessage = ({ data: msg }) => {
    if (!checkExpiry()) return
    if (msg.activity || msg.type === 'control') session.touch()
    if (msg.type === 'notice') {
      if (msg.peer === 'host') toast(msg.message)
      else peers.get(msg.peer)?.send(msg)
    } else if (msg.type === 'control') {
      if (msg.cmd.id === state.current?.seq) run(msg.cmd.op)
    } else {
      const changed = state.current?.seq !== msg.state.current?.seq
      if (changed && state.current) pendingSeek = 0
      state = msg.state
      $('presence').textContent = state.count ? state.count + ' 人在线' : ''
      $('first').hidden = !!state.current
      const next = state.queue[0]
      $('ahead').textContent = next
        ? '下一首 · 来自 ' + next.name
        : state.current
          ? '下一首'
          : '等待点歌'
      $('upNext').textContent = next
        ? song(next.id).title
        : state.current
          ? '暂无待播歌曲'
          : '用手机扫码选歌'
      document.body.classList.toggle('performing', !!state.current)
      broadcast(msg)
      if (changed) {
        if (restoring) {
          const pos = restoring.current?.id === state.current?.id ? restoring.position : 0
          pendingSeek = Number.isFinite(pos)
            ? Math.max(0, Math.min(pos, library.get(state.current.id)?.duration ?? 86400))
            : 0
        }
        switchTrack(!!restoring)
      }
      if (state.tracks.length) {
        restoring = null
        savePlayback()
      }
      tick(true)
    }
  }
  loadCatalog()
  admission = invitations(register, session)
  setVolume(0.8)
  tick()
}
async function loadCatalog() {
  $('try').disabled = true
  $('line').textContent = '正在连接在线曲库…'
  $('hint').hidden = true
  try {
    library = await catalog()
    previewTrack = track = library.values().next().value
    publishLibrary()
    tick()
    $('try').disabled = false
  } catch {
    $('line').textContent = '暂时连不上曲库'
    $('hint').textContent = '检查网络后，点击重试'
    $('hint').hidden = false
  }
}
function phone() {
  let ended = false,
    kicked = false
  document.body.classList.add('guest', 'offline')
  $('presence').textContent = '未连接'
  $('mobile').hidden = false
  $('nickname').hidden = false
  $('nickname').querySelector('span').textContent = nickname
  $('online').onclick = () => toast('请扫描大屏上的邀请二维码重新配对')
  $('online').title = '连接状态'
  $('nickname').onclick = () => editName()
  $('mobileSong').textContent = '等待连接电脑'
  $('mobileLine').textContent = '请扫描房主提供的邀请，或点左上方的连接状态'
  for (const [key, page] of [
    ['pick', 'library'],
    ['pending', 'queue'],
    ['lyricsTab', 'lyrics'],
    ['recommend', 'recommend'],
  ]) {
    $(key).onclick = () => show(page)
  }
  $('remote').onclick = (e) => {
    const op = e.target.closest('button')?.dataset.cmd
    if (!op || !state.current) return
    send(op === 'play' ? (playback.paused ? 'resume' : 'pause') : op, state.current.seq)
  }
  show('library')
  const client = {
    open(peer) {
      $('retry').hidden = true
      channel = peer
      if (!myId || myId === 'host') channel.send({ op: 'hello' })
      document.body.classList.remove('offline')
      $('presence').textContent = peer.relayed ? '加密中转' : '已直连'
    },
    message(msg) {
      if (ended) return
      if (msg.type === 'results') return findSongs?.receive?.(msg)
      if (msg.type === 'members' && admin) return updateMembers(msg.list)
      if (msg.type === 'ended' || msg.type === 'kicked') {
        kicked = msg.type === 'kicked'
        ended = true
        close()
        history.replaceState(null, '', location.pathname)
        joinCode = sharedCode = ''
        channel?.stop()
        client.leave()
        return
      }
      if (msg.type === 'sources' || msg.type === 'welcome') {
        enabled = Array.isArray(msg.enabled) ? msg.enabled : providers
        if (msg.type === 'sources') {
          if (findSongs?.reset) findSongs.reset()
          else renderList()
          return
        }
        if (myId === msg.id) return
        const label = /^[1-9]\d{5}$/.test(msg.roomNumber) ? '房间 ' + msg.roomNumber : ''
        $('phoneRoom').textContent = label
        if (label) document.title = 'KTV Tower · ' + label
        myId = msg.id
        admin = msg.admin
        $('nickname').querySelector('span').textContent = '填写昵称'
        editName()
        renderList()
      }
      if (msg.type === 'notice') toast(msg.message)
      if (msg.type === 'state') {
        state = msg.state
        $('remote').hidden =
          !!playback.browsing || !state.current || !(admin || state.sharedControls)
        const next = state.queue[0]
        $('phoneNext').hidden = !next
        if (next)
          $('phoneNext').textContent = '下一首　' + song(next.id).title + ' · 来自 ' + next.name
        renderList()
      }
      if (msg.type === 'tick') {
        $('remote').hidden = !!msg.browsing || !state.current || !(admin || state.sharedControls)
        $('remote').querySelector('[data-cmd="play"]').hidden = !!msg.manual
        $('remote').classList.toggle('manual', !!msg.manual)
        $('nowLabel').textContent = msg.browsing
          ? '等待大屏返回'
          : msg.manual
            ? 'MV'
            : msg.idle
              ? '等待点歌'
              : msg.paused
                ? '已暂停'
                : '正在唱'
        $('mobileSong').textContent = msg.title
        $('mobileLine').textContent = msg.lyric
        playback = msg
        renderPhoneLyrics()
        $('playLabel').textContent = msg.paused ? '继续' : '暂停'
        icon($('playIcon'), msg.paused ? 'Play' : 'Pause', $('playLabel').textContent)
      }
    },
    leave() {
      close()
      updateMembers([])
      findSongs?.dispose?.()
      channel = null
      $('presence').textContent = ended ? '已结束' : '已断开'
      document.body.classList.add('offline')
      $('remote').hidden = true
      $('phoneNext').hidden = true
      $('nowLabel').textContent = '手机点歌台'
      state = { tracks: [], queue: [], history: [], count: 0 }
      playback = {}
      admin = false
      myId = nickname = ''
      document.title = 'KTV Tower · 手机点歌'
      $('phoneNext').textContent =
        $('phoneRoom').textContent =
        $('nickname').querySelector('span').textContent =
          ''
      if (ended) {
        $('body').replaceChildren()
        $('heading').textContent = $('toast').textContent = ''
        $('retry').hidden = true
        findSongs = null
        $('toast').hidden = true
        $('mobileSong').textContent = kicked ? '已被房主移出房间' : '房间已结束'
        $('mobileLine').textContent = kicked
          ? '如需重新加入，请联系房主。'
          : '如需加入其他房间，请扫描新房间的二维码。'
        $('nickname').hidden = true
        $('online').disabled = true
        $('phoneList').replaceChildren()
        document.querySelector('#mobile .tabs').hidden = true
        return
      }
      show('library')
      $('mobileSong').textContent = '连接已断开'
      $('mobileLine').textContent = sharedCode
        ? '请重新连接，或扫描电脑上的最新二维码。'
        : '请联系房主重新邀请，已点歌曲仍保留在大屏上'
      $('retry').hidden = !sharedCode
    },
  }
  if (!sharedCode) return connect(joinCode, client)
  const internet = sharedCode.endsWith('.x')
  function join() {
    $('retry').hidden = true
    $('presence').textContent = '连接中'
    $('mobileSong').textContent = '正在加入房间…'
    $('mobileLine').textContent = internet
      ? '正在尝试直连大屏，移动网络也可以加入。'
      : '请和电脑连接同一 Wi-Fi，无需输入房间号。'
    quickJoin(
      sharedCode,
      client,
      (answered) => {
        $('retry').hidden = false
        $('presence').textContent = '未连接'
        $('mobileSong').textContent = answered ? '大屏连接失败' : '暂时无法加入房间'
        $('mobileLine').textContent = internet
          ? '请检查网络，并向房主确认仍允许加入，或扫描最新二维码。'
          : answered
            ? '请确认两台设备使用同一个 Wi-Fi，避开访客网络后重试。'
            : '请检查网络或重新扫大屏上的码。房主也可以在邀请页选择「双向扫码」。'
      },
      () => {
        $('mobileLine').textContent = '暂时无法直连，正在尝试加密中转…'
      }
    )
  }
  $('retry').onclick = join
  $('online').onclick = () => {
    if (!channel && !$('retry').hidden) join()
    else if (channel)
      toast(
        channel.relayed
          ? '点歌消息经 Cloudflare 加密中转，声音从大屏播放'
          : '已和电脑直连，声音从电脑播放'
      )
  }
  join()
}
function editName(added) {
  if (!channel) return toast('请先连接大屏')
  modal(
    nickname ? '修改昵称' : '填写昵称',
    '<p class="help">昵称将显示在歌单中，所有房间成员可见。</p><input id="name" maxlength="16" autocomplete="off" placeholder="填写昵称" aria-label="昵称" enterkeyhint="done"><div class="actions"><button class="primary" id="save"></button></div>'
  )
  const input = $('name')
  input.value = nickname
  input.focus()
  $('save').textContent = added ? '确认并点歌' : nickname ? '保存' : '开始点歌'
  input.onkeydown = (e) => {
    if (!e.isComposing && e.key === 'Enter') $('save').click()
  }
  $('save').onclick = () => {
    const name = displayName(input.value)
    if (!name) {
      input.focus()
      return toast('请填写昵称')
    }
    nickname = name
    $('nickname').querySelector('span').textContent = nickname
    send('name', 'edit', nickname)
    close()
    $('toast').hidden = true
    added?.()
  }
}
function changeRoom(keep = false) {
  if (leaving) return
  if (keep) savePlayback()
  leaving = true
  const ended = !keep
  if (!keep) session?.remember(false)
  if (ended) {
    // Mark this navigation as an explicit exit before any unload handlers run.
    history.replaceState(
      { ended: true },
      '',
      location.pathname + location.search + (session?.data.offline ? '#offline' : '')
    )
    if ($('returnHome')) $('returnHome').textContent = '正在解散…'
  }
  stopSearches()
  admission?.stop()
  worker?.terminate()
  download?.abort()
  playAttempt++
  video?.destroy()
  audio.pause()
  if (!keep) broadcast({ type: 'ended' })
  // Give connected phones time to receive the notice before unloading.
  setTimeout(
    () => {
      if (!ended)
        history.replaceState(
          null,
          '',
          location.pathname + location.search + (location.hash === '#offline' ? '#offline' : '')
        )
      location.reload()
    },
    peers.size ? 350 : 0
  )
}
let findSongs
function renderPhoneLyrics() {
  if (!$('phoneLyrics')) return
  const lines = playback.lines || [
    '',
    playback.idle || !state.current
      ? '暂无播放歌曲'
      : playback.platform
        ? '请在大屏查看 MV 歌词'
        : '暂无同步歌词',
    '',
  ]
  for (const [i, el] of [...$('phoneLyrics').children].entries()) el.textContent = lines[i]
}
function show(page) {
  findSongs?.dispose?.()
  findSongs = null
  view = page
  const playing = page === 'queue' || page === 'history'
  $('mobile').dataset.view = playing ? 'queue' : page
  for (const [i, b] of [...$('mobile').querySelectorAll('.tabs button')].entries()) {
    const active =
      i === ['queue', 'lyrics', 'library', 'recommend'].indexOf($('mobile').dataset.view)
    b.classList.toggle('active', active)
    if (active) b.setAttribute('aria-current', 'page')
    else b.removeAttribute('aria-current')
  }
  window.scrollTo(0, 0)
  const area = $('phoneList')
  if (page === 'lyrics') {
    area.innerHTML = '<div id="phoneLyrics"><span></span><strong></strong><span></span></div>'
    return renderPhoneLyrics()
  }
  area.innerHTML = '<div id="songs"></div>'
  if (playing) {
    $('songs').insertAdjacentHTML(
      'beforebegin',
      '<div class="queueTools"><button id="waiting">待播</button><button id="sung">已唱</button>' +
        (admin ? '<button id="phoneManage">管理成员</button>' : '') +
        '</div>'
    )
    $(page === 'history' ? 'sung' : 'waiting').setAttribute('aria-pressed', 'true')
    $('waiting').onclick = () => show('queue')
    $('sung').onclick = () => show('history')
    if (admin) $('phoneManage').onclick = () => openMembers((id) => send('kick', id))
  } else
    findSongs = picker(
      $('songs'),
      renderList,
      (cmd) => channel?.send(cmd),
      page === 'recommend',
      () => enabled
    )
  renderList()
}
function renderList() {
  $('queueCount').textContent = '已点 ' + state.queue.length
  $('queueCount').hidden = !state.queue.length
  const root = $('songs')
  if (!root || (!guest && !$('panel').open)) return
  const query = $('search')?.value.trim() || ''
  const entries = findSongs ? findSongs(state.tracks) : state[view]
  root.replaceChildren()

  if (!entries.length) {
    root.innerHTML =
      '<div class="empty">' +
      {
        library: query
          ? '未找到匹配歌曲，请更换歌手名或关键词'
          : channel || !guest
            ? '曲库加载中，请稍候'
            : '连接后，曲库会显示在这里',
        recommend: channel ? '当前来源暂无推荐 MV' : '连接大屏后可查看推荐',
        queue: '还没有待播歌曲',
        history: '唱完的歌会出现在这里',
      }[view] +
      '</div>'
    if (view === 'queue') {
      const more = document.createElement('button')
      more.dataset.action = 'library'
      more.className = 'secondary'
      more.textContent = '去点歌'
      more.onclick = () => show('library')
      root.firstChild.append(document.createElement('br'), more)
    }
    return
  }
  for (const item of entries) {
    const row = document.createElement('div')
    row.className = 'row'
    row.innerHTML = '<div class="meta"><strong></strong><small></small></div>'
    const t = findSongs ? item : song(item.id)
    const current = state.current?.id === item.id
    const queued = state.queue.some((s) => s.id === item.id)
    const art = document.createElement('canvas')
    art.width = art.height = 88
    art.className = 'thumb'
    art.getContext('2d').drawImage($('cover'), 0, 0, 88, 88)
    art.style.filter =
      'hue-rotate(' + [...item.id].reduce((n, c) => n + c.charCodeAt(0), 0) * 17 + 'deg)'
    const cover = document.createElement('span')
    cover.className = 'songArt'
    cover.append(art)
    const src = artwork(t.id)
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
    row.prepend(cover)
    row.classList.toggle('singing', current && view === 'library')
    row.querySelector('strong').textContent = t.title
    if (t.provider === 'jm') {
      const details = document.createElement('a')
      details.href = 'https://www.jamendo.com/track/' + t.id.slice(3)
      details.rel = 'noopener noreferrer'
      details.target = '_blank'
      details.textContent = '查看许可 ↗'
      row.querySelector('.meta').append(details)
    }
    const source =
      { yt: 'YouTube MV', qq: 'QQ 音乐 MV · 手动切歌', bv: '哔哩哔哩 · 手动切歌', jm: 'Jamendo' }[
        t.provider
      ] || (t.lyrics ? '同步歌词' : '无歌词')
    const line = [
      source.startsWith(t.artist) ? null : t.artist,
      source,
      t.source,
      current ? '正在唱' : queued ? '已点' : null,
    ]
    row.querySelector('small').textContent = findSongs
      ? line.filter(Boolean).join(' · ')
      : '来自 ' + item.name
    function action(key, label, op, id) {
      const b = document.createElement('button')
      b.dataset.action = op
      icon(b, key, label)
      b.onclick = () => {
        if (op === 'add' && !channel) return toast('请先连接大屏')
        const submit = () =>
          send(op, id, op === 'add' && t.provider ? t.label || t.title : undefined)
        if (op === 'add' && !nickname) return editName(submit)
        submit()
      }
      row.append(b)
      return b
    }
    if (view === 'queue') {
      if (item === state.queue[0]) {
        const next = document.createElement('small')
        next.textContent = '下一首'
        next.className = 'nextTag'
        row.append(next)
      } else if (admin || state.sharedControls) {
        const top = action('ArrowUpToLine', '顶歌', 'top', item.seq)
        top.append('顶歌')
        top.className = 'topSong'
      }
      if (admin || item.peer === myId) action('X', '撤回', 'remove', item.seq)
    } else {
      const b = action(current || queued ? 'Check' : 'Plus', '点歌 ' + t.title, 'add', t.id)
      if (t.provider)
        b.setAttribute('aria-label', '点歌 ' + t.title + ' · ' + t.artist + ' · ' + source)
      b.className = 'add'
      b.disabled = current || queued || !!(t.provider && !enabled.includes(t.provider))
    }
    root.append(row)
  }
}
const fmt = (sec) =>
  [Math.floor(sec / 60), Math.floor(sec % 60)].map((n) => String(n).padStart(2, '0')).join(':')
function range(el, value) {
  el.value = value
  el.style.setProperty('--percent', (100 * el.value) / el.max + '%')
}
function tick(force = false) {
  if (!track) return
  const { current } = state
  const pos = position()
  const duration = Number.isFinite(audio.duration) ? audio.duration : track.duration || 0
  const preview = !current
  const line = lines(
    track.rows || [],
    preview ? 5 : pos + (offsets.get(track.id) || 0),
    track.title
  )
  for (const [i, id] of ['before', 'line', 'after'].entries()) {
    if ($(id).textContent !== line[i]) $(id).textContent = line[i]
  }
  $('line').classList.toggle('long', line[1].length > 16)
  $('title').textContent = track.title
  $('artist').textContent = track.artist + (current ? ' · 来自 ' + current.name : '')
  $('elapsed').textContent = fmt(pos)
  $('duration').textContent = fmt(duration)
  $('seek').max = duration || 1
  if (!scrubbing) range($('seek'), pos)
  if ($('localPlay')) {
    $('localPlay').textContent = video?.manual ? '请在视频中操作' : paused() ? '继续' : '暂停'
    $('localPlay').disabled = !!video?.manual
  }
  if ($('volume')) $('volume').disabled = !!video?.manual
  if ($('early')) {
    $('early').parentElement.hidden = !!track.provider
    $('offset').parentElement.hidden = !!track.provider
  }
  if (video || !paused() || !current) $('hint').hidden = true
  else if ($('hint').hidden) {
    $('hint').textContent = '已暂停 · 点击继续'
    $('hint').hidden = false
  }
  const msg = {
    type: 'tick',
    title: current ? track.title + ' · 来自 ' + current.name : '请选择歌曲',
    manual: !!video?.manual,
    platform: { yt: 'YouTube', qq: 'QQ 音乐', bv: '哔哩哔哩' }[track.provider],
    lines: current && track.rows?.length ? line : null,
    browsing: homePage.isConnected,
    lyric: homePage.isConnected
      ? '大屏在首页，可以继续点歌，回到房间后播放'
      : (video?.notice ?? (current ? line[1] : '点击歌曲旁的 ＋，在大屏播放')),
    paused: paused(),
    idle: !current,
  }
  if (force || JSON.stringify(playback) !== JSON.stringify(msg)) broadcast(msg)
  playback = msg
}
function setVolume(value) {
  if (!Number.isFinite(value)) return
  audio.volume = Math.max(0, Math.min(1, value))
  video?.volume(audio.volume)
  if ($('volume')) range($('volume'), audio.volume)
}
let pendingSeek = 0,
  bufferUrl,
  loading,
  download
let releasePlayer,
  claiming,
  playAttempt = 0
// A second tab on the same origin must not start another room's audio
// through the same browser. Keep ownership while the song is paused.
function claimPlayer() {
  if (!navigator.locks || releasePlayer) return Promise.resolve(true)
  if (claiming) return claiming
  claiming = new Promise((resolve) => {
    navigator.locks
      .request('ktvtower-player', { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(false)
          return
        }
        return new Promise((release) => {
          releasePlayer = release
          resolve(true)
        })
      })
      .catch(() => resolve(false))
  }).finally(() => (claiming = null))
  return claiming
}
function switchTrack(restored = false) {
  playAttempt++
  video?.destroy()
  video = null
  audio.pause()
  $('hint').hidden = true
  download?.abort()
  loading = null
  if (bufferUrl?.startsWith('blob:')) URL.revokeObjectURL(bufferUrl)
  bufferUrl = null
  audio.removeAttribute('src')
  audio.load()
  track = state.current ? library.get(state.current.id) || song(state.current.id) : previewTrack
  $('timeline').hidden = ['yt', 'bv', 'qq'].includes(track?.provider)
  wake()
  if (state.current) {
    if (!restored) start()
  } else {
    releasePlayer?.()
    releasePlayer = null
  }
}
async function start() {
  if (homePage.isConnected || leaving) return
  const attempt = ++playAttempt
  const acquired = await claimPlayer()
  if (attempt !== playAttempt) {
    if (!state.current) {
      releasePlayer?.()
      releasePlayer = null
    }
    return
  }
  if (!acquired) {
    $('hint').textContent = '另一个标签页正在播放。请先解散该房间，再点击继续。'
    $('hint').hidden = false
    return
  }
  try {
    if (['yt', 'bv', 'qq'].includes(track.provider)) {
      if (video) return video.play()
      const seq = state.current.seq
      video = createVideo(
        track,
        pendingSeek,
        audio.volume,
        () => tick(),
        () => {
          if (state.current?.seq === seq) send('finished', seq)
        }
      )
      pendingSeek = 0
      tick(true)
      return
    }
    // The host's CDN may ignore Range headers. Buffer this short track
    // once in memory to make seeking reliable without writing files.
    if (!bufferUrl) {
      $('hint').textContent = '正在加载歌曲…'
      $('hint').hidden = false
      if (!loading) {
        download = new AbortController()
        const signal = AbortSignal.any([download.signal, AbortSignal.timeout(20000)])
        loading =
          track.provider === 'jm'
            ? lookup('jamendo?id=' + track.id, signal).then(({ tracks }) => {
                if (!tracks?.[0]?.stream) throw Error('Song unavailable')
                return tracks[0].stream
              })
            : fetch(track.src, { signal, cache: 'no-store' }).then((response) => {
                if (!response.ok) throw Error('Song unavailable')
                return response.blob()
              })
      }
      const source = await loading
      if (attempt !== playAttempt) return
      bufferUrl = track.provider === 'jm' ? source : URL.createObjectURL(source)
      audio.src = bufferUrl
      audio.currentTime = pendingSeek
      pendingSeek = 0
    }
    await audio.play()
    if (attempt === playAttempt) $('hint').hidden = true
  } catch (e) {
    if (attempt === playAttempt && e.name === 'NotAllowedError') {
      $('hint').textContent = '点击这里开启声音'
      $('hint').hidden = false
    } else if (attempt === playAttempt && track.provider === 'jm') {
      toast('Jamendo 曲目不可用，已跳过')
      send('finished', state.current.seq)
    } else if (attempt === playAttempt && !bufferUrl) {
      loading = null
      $('hint').textContent = '歌曲加载失败，检查网络后点击重试'
      $('hint').hidden = false
    }
  }
}
function run(op) {
  if (!track || homePage.isConnected) return
  if (!state.current) return send('add', track.id)
  if (video) {
    if (op === 'restart') {
      if (video.manual) switchTrack()
      else video.restart()
    } else if (!video.manual) {
      if (op === 'pause' || (op === 'play' && !video.paused)) video.pause()
      else video.play()
    }
    return
  }
  if (op === 'pause') {
    playAttempt++
    return audio.pause()
  }
  if (op === 'restart') {
    audio.currentTime = 0
    pendingSeek = 0
  }
  if (audio.paused) start()
  else if (op === 'play') audio.pause()
}
audio.ontimeupdate =
  audio.onpause =
  audio.onplay =
  audio.onloadedmetadata =
    () => {
      if (!guest) tick()
    }
audio.onended = () => {
  if (!video && audio.ended && state.current) send('finished', state.current.seq)
}
audio.onerror = () => {
  if (state.current && audio.error && audio.currentSrc === bufferUrl) {
    toast('这首歌暂时无法在线播放，已跳过')
    send('finished', state.current.seq)
  }
}
$('seek').oninput = (e) => {
  scrubbing = true
  range(e.target, e.target.value)
}
$('seek').onchange = (e) => {
  scrubbing = false
  if (!track) return
  if (!state.current || !bufferUrl) {
    pendingSeek = Number(e.target.value)
    if (state.current) {
      tick()
      return
    }
    send('add', track.id)
  } else audio.currentTime = e.target.value
}
$('hint').onclick = () => (track ? run('resume') : loadCatalog())
$('try').onclick = () => run('play')
$('enlarge').onclick = () => $('invite').click()
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    toast('请使用浏览器的全屏菜单')
  }
}
function updateFullscreen() {
  if ($('fullscreen'))
    $('fullscreen').textContent = document.fullscreenElement ? '退出全屏' : '全屏'
}
document.onfullscreenchange = () => {
  updateFullscreen()
  wake()
}
let quietTimer
function wake() {
  document.body.classList.remove('quiet')
  clearTimeout(quietTimer)
  if (!guest && state.current && !homePage.isConnected)
    quietTimer = setTimeout(() => {
      if (!$('panel').open && !paused()) document.body.classList.add('quiet')
    }, 3500)
}
document.onpointermove = document.onpointerdown = wake
document.onkeydown = (e) => {
  wake()
  if (
    worker &&
    !homePage.isConnected &&
    !$('panel').open &&
    e.code === 'Space' &&
    e.target === document.body
  ) {
    e.preventDefault()
    run('play')
  }
}
$('settings').onclick =
  $('info').onclick =
  $('online').onclick =
    () => {
      modal(
        '房间设置 · ' + roomNumber,
        '<div class="homeReturn"><button id="backHome" class="secondary">返回首页</button><span>暂停播放，保留歌单和手机连接</span></div>' +
          '<div class="bar">大屏显示<button class="secondary" id="fullscreen">全屏</button></div>' +
          '<div class="bar"><span>音量</span><input type="range" id="volume" min="0" max="1" step=".01" aria-label="音量"></div>' +
          (state.current
            ? '<div class="actions"><button id="localRestart">重唱</button><button id="localPlay">暂停</button><button id="localSkip">切歌</button></div>'
            : '') +
          '<div class="bar"><span>歌词时间</span><span id="offset"></span></div>' +
          '<div class="actions"><button id="early">提前 0.5 秒</button><button id="reset">重置</button><button id="late">延后 0.5 秒</button></div>' +
          '<details id="platforms"><summary>音乐来源</summary><p class="help">多选后立即应用于所有手机。关闭来源不会影响正在播放和待播的歌曲。原创试唱始终可用。</p>' +
          '<label class="bar">QQ 音乐 MV<input type="checkbox" id="sourceQQ" value="qq"></label>' +
          '<label class="bar">YouTube<input type="checkbox" id="sourceYT" value="yt"></label>' +
          '<label class="bar">哔哩哔哩<input type="checkbox" id="sourceBV" value="bv"></label>' +
          '<label hidden class="bar">Jamendo<input type="checkbox" id="sourceJM" value="jm"></label><p class="help">仅限使用自有或已获授权的音乐，请勿滥用。</p><a id="lxSite" href="https://lxmusic.toside.cn/" target="_blank" rel="noopener noreferrer">LX Music 官网 ↗</a><p class="help">外部网站，本站未启用 LX Music 播放。</p></details>' +
          '<label class="bar"><span>允许所有人控歌</span><input type="checkbox" id="shared"></label>' +
          '<p id="permissionHint" class="help"></p>' +
          '<label class="bar"><span>允许新成员加入</span><input type="checkbox" id="allowNew"></label>' +
          '<label class="bar"><span>允许跨网络加入</span><input type="checkbox" id="allowInternet"></label>' +
          '<p class="help" id="networkHint"></p>' +
          '<h3>已连接手机 · ' +
          peers.size +
          ' 人在线</h3><p class="help">房主手机可控歌和移除普通成员，请在投屏前用自己的手机配对。</p>' +
          '<div class="actions"><button id="admin">配对房主手机</button><button id="manage">管理成员</button></div>' +
          '<label class="bar"><span>在这台设备上记住房间</span><input type="checkbox" id="remember"></label><p class="help" id="memoryHint"></p>' +
          '<h3>管理房间</h3><p class="help">解散后会清空歌单并返回首页，之后可以重新创建房间。</p>' +
          '<div class="actions"><button id="end">解散房间</button></div>'
      )
      $('backHome').onclick = browseHome
      $('fullscreen').onclick = toggleFullscreen
      updateFullscreen()
      const panel = $('platforms')
      panel.ontoggle = () => {
        if (panel.open)
          lookup('sources')
            .then((info) => {
              hasJamendo = !!info.jamendo
              if (hasJamendo) panel.querySelector('#sourceJM').parentElement.hidden = false
            })
            .catch(() => {})
      }
      for (const input of panel.querySelectorAll('input')) {
        input.checked = enabled.includes(input.value)
        input.onchange = () => {
          stopSearches()
          enabled = Array.from(panel.querySelectorAll('input:checked'), (el) => el.value)
          session.data.enabled = enabled
          session.touch()
          broadcast({ type: 'sources', enabled })
        }
      }
      const allowNew = $('allowNew'),
        allowInternet = $('allowInternet')
      function showNetwork() {
        const manual = session.data.offline || location.protocol !== 'https:'
        allowNew.checked = !session.data.locked
        $('admin').disabled = session.data.locked
        allowInternet.checked = !manual && !session.data.localOnly
        allowInternet.disabled = manual || session.data.locked
        $('networkHint').textContent = session.data.locked
          ? '已暂停新成员加入。重新允许加入时会生成新邀请。'
          : manual
            ? '双向扫码仅支持局域网直连。'
            : (allowInternet.checked
                ? '成员可通过移动网络加入。无法直连时会自动加密中转。'
                : '仅允许局域网直连。') + '更改设置会更换邀请，已连接的成员不受影响。'
      }
      showNetwork()
      allowNew.onchange = () => {
        admission.configure(!allowNew.checked, !!session.data.localOnly)
        showNetwork()
      }
      allowInternet.onchange = () => {
        admission.configure(false, !allowInternet.checked)
        showNetwork()
      }
      const remember = $('remember')
      function showMemory() {
        remember.checked = session.enabled
        $('memoryHint').textContent = session.enabled
          ? '在本机恢复歌单和进度。共用电脑请在离开前解散房间。'
          : '关闭或刷新页面后，房间和歌单将丢失。'
      }
      showMemory()
      remember.onchange = () => {
        const requested = remember.checked
        session.remember(requested)
        savePlayback()
        if (requested && !session.enabled) toast('浏览器无法保存，请检查网站存储权限')
        showMemory()
      }
      $('volume').oninput = (e) => setVolume(Number(e.target.value))
      range($('volume'), audio.volume)
      if ($('localPlay')) {
        $('localPlay').onclick = () => run('play')
        $('localRestart').onclick = () => run('restart')
        $('localSkip').onclick = () => {
          send('next')
          close()
        }
      }
      const shared = $('shared')
      shared.checked = state.sharedControls
      const explain = () => {
        $('permissionHint').textContent = shared.checked
          ? '所有成员均可顶歌、暂停、切歌和重唱。'
          : '仅房主可控歌。其他成员可点歌或撤回自己点的待播歌曲。'
      }
      explain()
      shared.onchange = () => {
        explain()
        send('share', null, shared.checked)
      }
      function offset(d) {
        if (!track) return
        const n = d === null ? 0 : (offsets.get(track.id) || 0) + d
        offsets.set(track.id, n)
        $('offset').textContent =
          n === 0 ? '原始时间' : (n > 0 ? '提前 ' : '延后 ') + Math.abs(n) + ' 秒'
        tick()
      }
      offset(0)
      $('early').onclick = () => offset(0.5)
      $('late').onclick = () => offset(-0.5)
      $('reset').onclick = () => offset(null)
      $('manage').onclick = () => openMembers((id) => kick(id))
      $('admin').onclick = () => invite(register, true)
      $('end').onclick = () => {
        modal(
          '解散房间 ' + roomNumber + '？',
          '<p class="help">正在播放的歌曲会停止，本机房间记录将立即删除，在线手机会退出。</p>' +
            '<div class="actions"><button id="cancelEnd">取消</button><button class="primary" id="returnHome">解散并返回首页</button></div>'
        )
        $('cancelEnd').onclick = close
        $('returnHome').onclick = () => changeRoom()
      }
    }
export function launch() {
  if (guest) {
    enterStage()
    return phone()
  }
  const offline = location.hash === '#offline'
  let opening = false
  function create() {
    if (worker || opening) return
    opening = true
    claimHost(
      () => {
        const saved = navigator.locks ? remembered() : null
        const manual = offline || !!saved?.offline
        if (offline && saved && !saved.offline) saved.token = random(48)
        history.replaceState(
          null,
          '',
          location.pathname + location.search + (manual ? '#offline' : '')
        )
        host(saved, manual)
      },
      () => {
        opening = false
        if ($('home').hidden) {
          $('home').hidden = false
          home(create)
        }
        $('createRoom').textContent = '重新进入'
        $('homeHint').textContent = '此浏览器已有房间，请回到原标签页，或关闭原页后重新进入。'
      }
    )
  }
  create()
}
export function upgrade() {
  if (!worker) return location.reload()
  const keep = session.enabled
  const message = keep
    ? '更新会暂停歌曲并断开手机。房间和歌单会保留，更新后手机可重新扫码加入。'
    : '更新会结束当前房间，停止播放并清空歌单。建议唱完再更新。'
  modal(
    '更新 KTV Tower？',
    '<p class="help">' +
      message +
      '</p><div class="actions"><button id="stay">继续唱</button><button class="primary" id="confirmUpdate">' +
      (keep ? '暂停并更新' : '结束并更新') +
      '</button></div>'
  )
  $('stay').onclick = close
  $('confirmUpdate').onclick = () => changeRoom(keep)
}
