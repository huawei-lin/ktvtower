import { random } from '../shared/sealed.js'
import { claimHost, hostSession, remembered, forget } from './session.js'
import { home } from './home.js'
import { updates } from './updates.js'
import { $, modal, close, icon, toast } from './ui.js'
import { invitations } from './invitation.js'
import { quickJoin, validInvitation } from './quick.js'
import { landscape } from './landscape.js'
import { invite, connect } from './pair.js'
import { catalog } from './catalog.js'
import { publishedSong } from './search.js'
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
  home(resumeRoom, joinDialog)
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
  nickname = '歌友'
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
function register(id, admin, peer) {
  if (!checkExpiry()) {
    peer.stop()
    return
  }
  peers.set(id, peer)
  peer.send({ type: 'welcome', id, admin, roomNumber })
  worker.postMessage({ type: 'join', peer: id, admin })
  let windowStart = 0,
    burst = 0
  return {
    message(cmd) {
      if (!checkExpiry()) return
      if (performance.now() - windowStart > 500) {
        windowStart = performance.now()
        burst = 0
      }
      if (++burst > 12 || JSON.stringify(cmd).length > 512) return
      worker.postMessage({ type: 'command', peer: id, cmd })
    },
    leave() {
      peers.delete(id)
      worker.postMessage({ type: 'leave', peer: id })
    },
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
          ? '等你来点'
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
    $('hint').textContent = '检查网络后，点这里重试'
    $('hint').hidden = false
  }
}
function phone() {
  let ended = false
  document.body.classList.add('guest', 'offline')
  $('presence').textContent = '未连接'
  $('mobile').hidden = false
  $('nickname').hidden = false
  $('nickname').querySelector('span').textContent = nickname
  $('online').onclick = joinDialog
  $('online').title = '重新配对'
  $('nickname').onclick = editName
  $('mobileSong').textContent = '等待连接电脑'
  $('mobileLine').textContent = '请扫描房主提供的邀请，或点左上方的连接状态'
  for (const [key, page] of [
    ['pick', 'library'],
    ['pending', 'queue'],
    ['sung', 'history'],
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
      document.body.classList.remove('offline')
      $('presence').textContent = peer.relayed ? '加密中转' : '已直连'
    },
    message(msg) {
      if (ended) return
      if (msg.type === 'ended') {
        ended = true
        close()
        history.replaceState(null, '', location.pathname)
        joinCode = sharedCode = ''
        channel?.stop()
        client.leave()
        return
      }
      if (msg.type === 'welcome') {
        const label = /^[1-9]\d{5}$/.test(msg.roomNumber) ? '房间 ' + msg.roomNumber : ''
        $('phoneRoom').textContent = label
        if (label) document.title = 'KTV Tower · ' + label
        toast(label ? '已加入' + label + '，可以点歌了' : '连接成功，可以点歌了')
        myId = msg.id
        admin = msg.admin
        nickname =
          ['小海豚', '小鹿', '海星', '小橘子', '小浣熊', '小月亮', '萤火虫', '小鲸鱼'][
            parseInt(myId.slice(-1), 16) % 8
          ] +
          ((parseInt(myId.slice(-3), 16) % 90) + 10)
        $('nickname').querySelector('span').textContent = nickname
        channel.send({ op: 'name', value: nickname })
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
            ? 'MV · 哔哩哔哩'
            : msg.idle
              ? '等你开唱'
              : msg.paused
                ? '已暂停'
                : '正在唱'
        $('mobileSong').textContent = msg.title
        $('mobileLine').textContent = msg.lyric
        playback = msg
        $('playLabel').textContent = msg.paused ? '继续' : '暂停'
        icon($('playIcon'), msg.paused ? 'Play' : 'Pause', $('playLabel').textContent)
      }
    },
    leave() {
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
        $('mobileSong').textContent = '房间已结束'
        $('mobileLine').textContent = '想继续唱？请用手机相机扫描大屏上的新二维码。'
        $('nickname').hidden = true
        $('online').disabled = true
        $('phoneList').replaceChildren()
        document.querySelector('#mobile .tabs').hidden = true
        return
      }
      show('library')
      $('mobileSong').textContent = '连接已断开'
      $('mobileLine').textContent = sharedCode
        ? '试试重新连接，或扫描电脑上的最新二维码。'
        : '请房主重新邀请你，已点歌曲仍保留在电脑上'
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
        $('mobileSong').textContent = answered ? '没能连上电脑' : '暂时进不了房间'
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
function editName() {
  modal(
    '修改昵称',
    '<input id="name" maxlength="16" placeholder="你的昵称"><div class="actions"><button class="primary" id="save">保存</button></div>'
  )
  $('name').value = nickname
  $('save').onclick = () => {
    nickname = $('name').value.trim() || nickname
    $('nickname').querySelector('span').textContent = nickname
    send('name', 'edit', nickname)
    close()
  }
}
function changeRoom(invitation, restart = false, keep = false) {
  if (leaving) return
  if (keep) savePlayback()
  leaving = true
  const ended = !keep && !restart && !invitation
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
          restart ? { restart: true } : null,
          '',
          location.pathname +
            location.search +
            (invitation ? '#' + invitation : location.hash === '#offline' ? '#offline' : '')
        )
      location.reload()
    },
    peers.size ? 350 : 0
  )
}
function joinDialog() {
  modal(
    '加入房间',
    '<p class="help">用手机相机扫描大屏上的二维码即可点歌。也可以在下方粘贴邀请链接或双向配对信息。</p><textarea id="raw" rows="4" placeholder="邀请链接或配对信息"></textarea><div class="actions"><button id="go" class="primary">加入房间</button></div>'
  )
  $('go').onclick = () => {
    const raw = $('raw').value.trim().split('#').pop()
    const code = raw.replace(/^join=/, '')
    const quick = raw.startsWith('r=') && validInvitation(raw.slice(2))
    if (!quick && !/^1\.[a-f0-9]{12}\.[\w-]{10,5000}$/.test(code))
      return toast('请粘贴完整邀请，房间号仅供核对')
    if (
      !guest &&
      (peers.size || state.current || state.history.length) &&
      !confirm('加入其他房间会结束当前房间并清空歌单。继续吗？')
    )
      return
    $('go').disabled = true
    changeRoom(quick ? raw : 'join=' + code)
  }
}

let findSongs
function show(page) {
  view = page
  for (const [i, b] of [...$('mobile').querySelectorAll('.tabs button')].entries()) {
    b.classList.toggle('active', i === ['library', 'queue', 'history'].indexOf(page))
  }
  const area = $('phoneList')
  area.innerHTML = '<div id="songs"></div>'
  findSongs = view === 'library' ? picker($('songs'), renderList) : null
  renderList()
}
function renderList() {
  const root = $('songs')
  if (!root || (!guest && !$('panel').open)) return
  const query = $('search')?.value.trim() || ''
  const entries = findSongs ? findSongs(state.tracks) : state[view]
  root.replaceChildren()
  if (guest) $('pending').textContent = '已点 ' + state.queue.length
  if (!entries.length) {
    root.innerHTML =
      '<div class="empty">' +
      {
        library: query
          ? '没找到这首歌，试试歌手名或更短的关键词'
          : channel || !guest
            ? '曲库加载中，请稍候'
            : '连接后，曲库会显示在这里',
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
    row.prepend(art)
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
      t.provider === 'yt'
        ? 'YouTube MV'
        : t.provider === 'bv'
          ? '哔哩哔哩 · 手动切歌'
          : t.lyrics
            ? '同步歌词'
            : '无歌词'
    const line = [
      t.artist.split(' · ')[0],
      t.provider && !publishedSong(t.id) && t.provider !== 'jm' ? null : source,
      current ? '正在唱' : queued ? '已点' : null,
    ]
    row.querySelector('small').textContent =
      view === 'library' ? line.filter(Boolean).join(' · ') : '来自 ' + item.name
    function action(key, label, op, id) {
      const b = document.createElement('button')
      b.dataset.action = op
      icon(b, key, label)
      b.onclick = () => {
        if (op === 'add' && !channel) return toast('请先连接大屏')
        send(op, id, op === 'add' && t.provider ? t.label || t.title : undefined)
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
      b.disabled = current || queued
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
    title: current ? track.title + ' · 来自 ' + current.name : '想唱哪首歌？',
    manual: !!video?.manual,
    browsing: homePage.isConnected,
    lyric: homePage.isConnected
      ? '大屏在首页，可以继续点歌，回到房间后播放'
      : (video?.notice ?? (current ? line[1] : '点歌曲旁的 ＋，音乐会在电脑上播放')),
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
  $('timeline').hidden = ['yt', 'bv'].includes(track?.provider)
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
    $('hint').textContent = '另一个标签页正在播放。请先结束那边的房间，再点这里继续。'
    $('hint').hidden = false
    return
  }
  try {
    if (track.provider === 'yt' || track.provider === 'bv') {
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
      $('hint').textContent = '歌曲加载失败，检查网络后点这里重试'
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
$('videoNext').onclick = () => send('next')
$('try').onclick = () => run('play')
$('enlarge').onclick = () => $('invite').click()
$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    toast('请使用浏览器的全屏菜单')
  }
}
document.onfullscreenchange = () => {
  icon(
    $('fullscreen'),
    document.fullscreenElement ? 'Minimize' : 'Maximize',
    document.fullscreenElement ? '退出全屏' : '全屏'
  )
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
          '<div class="bar"><span>音量</span><input type="range" id="volume" min="0" max="1" step=".01" aria-label="音量"></div>' +
          (state.current
            ? '<div class="actions"><button id="localRestart">重唱</button><button id="localPlay">暂停</button><button id="localSkip">切歌</button></div>'
            : '') +
          '<div class="bar"><span>歌词时间</span><span id="offset"></span></div>' +
          '<div class="actions"><button id="early">提前 0.5 秒</button><button id="reset">重置</button><button id="late">延后 0.5 秒</button></div>' +
          '<label class="bar"><span>允许大家控歌</span><input type="checkbox" id="shared"></label>' +
          '<p id="permissionHint" class="help"></p>' +
          '<label class="bar"><span>允许新成员加入</span><input type="checkbox" id="allowNew"></label>' +
          '<label class="bar"><span>允许跨网络加入</span><input type="checkbox" id="allowInternet"></label>' +
          '<p class="help" id="networkHint"></p>' +
          '<h3>已连接手机 · ' +
          peers.size +
          ' 人在线</h3><p class="help">房主码可以管理队列，请在投屏前用自己的手机配对。</p>' +
          '<div class="actions"><button id="admin">配对房主手机</button><button id="join">加入其他房间</button></div>' +
          '<label class="bar"><span>在这台设备上记住房间</span><input type="checkbox" id="remember"></label><p class="help" id="memoryHint"></p>' +
          '<h3>管理房间</h3><p class="help">想让两组人同时唱？在另一台电脑上打开首页，点「创建房间」即可。</p>' +
          '<div class="actions"><button id="replaceRoom">新开房间</button><button id="end">解散房间</button></div>'
      )
      $('backHome').onclick = browseHome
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
                ? '朋友可以使用移动网络。无法直连时会自动加密中转。'
                : '仅允许局域网直连。') + '更改设置会更换邀请，已连接的朋友不受影响。'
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
          ? '每个人都能顶歌、暂停、切歌和重唱。'
          : '只有房主可以控歌，其他人仍能点歌和撤回自己的歌。'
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
      $('admin').onclick = () => invite(register, true)
      $('join').onclick = joinDialog
      $('replaceRoom').onclick = () => {
        modal(
          '新开房间？',
          '<p class="help">当前房间会解散，歌单会清空。朋友需要重新扫码加入新房间。</p><div class="actions"><button id="cancelNew">取消</button><button class="primary" id="newRoom">解散并新开房间</button></div>'
        )
        $('cancelNew').onclick = close
        $('newRoom').onclick = () => changeRoom(null, true)
      }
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
if (guest) {
  enterStage()
  phone()
} else {
  window.addEventListener('hashchange', () => {
    if (!worker && /^#(?:r|join)=/.test(location.hash)) location.reload()
  })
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
          home(create, joinDialog)
        }
        $('createRoom').textContent = '重新进入'
        $('homeHint').textContent = '此浏览器已有房间，请回到原标签页，或关闭原页后重新进入。'
      }
    )
  }
  if (history.state?.ended) {
    history.replaceState(null, '', location.href)
    forget()
    home(create, joinDialog)
  } else if (history.state?.restart || (navigator.locks && remembered())) {
    $('home').hidden = true
    create()
  } else home(create, joinDialog)
  updates(() => {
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
    $('confirmUpdate').onclick = () => changeRoom(null, false, keep)
  })
}
