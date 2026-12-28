import { $, modal, close, icon, toast } from './ui.js'
import { landscape } from './landscape.js'
import { invite, connect } from './pair.js'
import { parseLrc, lines, demoLrc } from './lyrics.js'

function paint() {
  const land = $('land')
  land.width = Math.min(2400, Math.round(innerWidth * devicePixelRatio))
  land.height = Math.round((land.width * innerHeight) / innerWidth)
  landscape(land)
}
paint()
landscape($('cover'), true)
let resize
window.onresize = () => {
  clearTimeout(resize)
  resize = setTimeout(paint, 150)
}

const audio = $('audio')
const library = new Map([
  [
    'demo',
    {
      id: 'demo',
      title: '晚风来信',
      artist: 'KTVtower · 试唱伴奏',
      src: audio.src,
      rows: parseLrc(demoLrc),
      duration: 50,
    },
  ],
])
const peers = new Map(),
  offsets = new Map()
const joinCode = location.hash.startsWith('#join=') ? location.hash.slice(6) : ''
const guest = !!joinCode
let state = { tracks: [], queue: [], history: [], count: 0 }
let worker,
  channel,
  myId = 'host',
  admin = !guest,
  view = 'library',
  nickname = '歌友'
let track = library.get('demo'),
  playback = {},
  scrubbing = false
const song = (id) => state.tracks.find((t) => t.id === id)
const send = (op, id, value) => {
  const cmd = { op, id, value }
  if (guest) {
    if (!channel?.send(cmd)) toast('请重新配对')
  } else worker.postMessage({ type: 'command', peer: 'host', cmd })
}
function register(id, admin, peer) {
  peers.set(id, peer)
  peer.send({ type: 'welcome', id, admin })
  worker.postMessage({ type: 'join', peer: id, admin })
  let windowStart = 0,
    burst = 0
  return {
    message(cmd) {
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
  worker.postMessage({ type: 'library', tracks })
}
function host() {
  worker = new Worker(URL.createObjectURL(new Blob([ROOM_WORKER], { type: 'text/javascript' })))
  worker.onmessage = ({ data: msg }) => {
    if (msg.type === 'notice') {
      if (msg.peer === 'host') toast(msg.message)
      else peers.get(msg.peer)?.send(msg)
    } else if (msg.type === 'control') {
      if (msg.cmd.op === 'volume') setVolume(Number(msg.cmd.value))
      else run(msg.cmd.op)
    } else {
      const changed = state.current?.seq !== msg.state.current?.seq
      state = msg.state
      $('presence').textContent = state.count ? state.count + ' 人在线' : '房间已开启'
      $('first').hidden = !!state.current
      $('amount').textContent = state.queue.length
      $('nextUp').hidden = !state.queue.length
      if (state.queue.length)
        $('nextUp').textContent =
          '下一首  ·  ' + song(state.queue[0].id).title + '   来自 ' + state.queue[0].name
      broadcast(msg)
      if (changed) switchTrack()
      tick(true)
      renderList()
    }
  }
  publishLibrary()
  setVolume(0.8)
  tick()
}
function phone() {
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
    if (e.target.dataset.cmd) send(e.target.dataset.cmd)
  }
  show('library')
  connect(joinCode, {
    open(peer) {
      channel = peer
      document.body.classList.remove('offline')
      $('presence').textContent = '已直连'
      toast('连接成功，可以点歌了')
    },
    message(msg) {
      if (msg.type === 'welcome') {
        myId = msg.id
        admin = msg.admin
        $('remote').hidden = !admin
        nickname = '歌友' + myId.slice(-3)
        $('nickname').querySelector('span').textContent = nickname
        channel.send({ op: 'name', value: nickname })
      }
      if (msg.type === 'notice') toast(msg.message)
      if (msg.type === 'state') {
        state = msg.state
        renderList()
      }
      if (msg.type === 'tick') {
        $('nowLabel').textContent = msg.idle ? '等你开唱' : msg.paused ? '已暂停' : '正在唱'
        $('mobileSong').textContent = msg.title
        $('mobileLine').textContent = msg.lyric
        $('remote').querySelector('[data-cmd=play]').textContent = msg.paused ? '继续' : '暂停'
      }
    },
    leave() {
      channel = null
      $('presence').textContent = '已断开'
      document.body.classList.add('offline')
      $('mobileSong').textContent = '连接已断开'
      $('mobileLine').textContent = '请房主重新邀请你，已点歌曲仍保留在电脑上'
      $('remote').hidden = true
    },
  })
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
    send('name', null, nickname)
    close()
  }
}
function joinDialog() {
  modal(
    '加入房间',
    '<p class="help">粘贴电脑生成的邀请链接，当前页面将切换为手机点歌器。</p><textarea id="raw" rows="4" placeholder="邀请链接或配对信息"></textarea><div class="actions"><button id="go" class="primary">生成回执</button></div>'
  )
  $('go').onclick = () => {
    const raw = $('raw').value.trim().split('#join=').pop()
    if (!/^1\.[a-f0-9]{12}\.[\w-]{10,5000}$/.test(raw)) return toast('邀请格式无效')
    location.hash = 'join=' + raw
    location.reload()
  }
}

function show(page) {
  view = page
  if (!guest) {
    modal(
      page === 'library' ? '本地曲库' : '点歌队列',
      page === 'library'
        ? '<div class="actions"><button class="primary" id="import">选择音频和歌词文件</button></div><p class="help">请一起选中同名文件，比如「晚风.mp3」和「晚风.lrc」。文件留在电脑上，刷新后需重新选择。</p><div id="list"></div>'
        : '<div class="tabs"><button id="waiting">待播</button><button id="history">已唱</button></div><div id="list"></div>'
    )
    if (page === 'library') $('import').onclick = () => $('files').click()
    else {
      $('waiting').onclick = () => show('queue')
      $('history').onclick = () => show('history')
      $(page === 'queue' ? 'waiting' : 'history').classList.add('active')
    }
  } else {
    for (const [i, b] of [...$('mobile').querySelectorAll('.tabs button')].entries()) {
      b.classList.toggle('active', i === ['library', 'queue', 'history'].indexOf(page))
    }
  }
  const area = guest ? $('phoneList') : $('list')
  area.innerHTML =
    (view === 'library'
      ? '<input id="search" type="search" placeholder="搜索歌名或歌手" aria-label="搜索歌名或歌手">'
      : '') + '<div id="songs"></div>'
  if ($('search')) $('search').oninput = renderList
  renderList()
}
function renderList() {
  const root = $('songs')
  if (!root || (!guest && !$('panel').open)) return
  const query = $('search')?.value.trim().toLowerCase() || ''
  const entries =
    view === 'library'
      ? state.tracks.filter((t) => (t.title + ' ' + t.artist).toLowerCase().includes(query))
      : state[view]
  root.replaceChildren()
  if (guest) $('pending').textContent = '已点 ' + state.queue.length
  if (!entries.length) {
    root.innerHTML =
      '<div class="empty">' +
      {
        library: query
          ? '没有找到这首歌，试试歌手名'
          : channel || !guest
            ? '房主还没导入歌曲'
            : '连接后，曲库会显示在这里',
        queue: '还没有待播歌曲',
        history: '唱完的歌会出现在这里',
      }[view] +
      '</div>'
    if (view === 'queue') {
      const more = document.createElement('button')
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
    const t = song(item.id)
    const current = state.current?.id === item.id
    const queued = state.queue.some((s) => s.id === item.id)
    const art = document.createElement('canvas')
    art.width = art.height = 88
    art.className = 'thumb'
    art.getContext('2d').drawImage($('cover'), 0, 0, 88, 88)
    art.style.filter = 'hue-rotate(' + Number(t.id === 'demo' ? 0 : t.id) * 57 + 'deg)'
    row.prepend(art)
    row.classList.toggle('singing', current && view === 'library')
    row.querySelector('strong').textContent = t.title
    row.querySelector('small').textContent =
      view === 'library'
        ? t.artist +
          ' · ' +
          (current ? '正在唱' : queued ? '已点' : t.lyrics ? '同步歌词' : '无歌词')
        : '来自 ' + item.name
    function action(key, label, op, id) {
      const b = document.createElement('button')
      icon(b, key, label)
      b.onclick = () => send(op, id)
      row.append(b)
      return b
    }
    if (view === 'queue') {
      if (admin) action('ArrowUpToLine', '设为下一首', 'top', item.seq)
      if (admin || item.peer === myId) action('X', '撤回', 'remove', item.seq)
    } else {
      const b = action(current || queued ? 'Check' : 'Plus', '点歌 ' + t.title, 'add', t.id)
      b.className = 'add'
      b.disabled = current || queued
    }
    root.append(row)
  }
}
$('files').onchange = async (e) => {
  const files = Array.from(e.target.files)
  e.target.value = ''
  const stem = (f) => f.name.replace(/\.[^.]+$/, '')
  const lrc = new Map(files.filter((f) => /\.lrc$/i.test(f.name)).map((f) => [stem(f), f]))
  let added = 0,
    synced = 0
  const read = async (file) => (file && file.size < 1000000 ? parseLrc(await file.text()) : [])
  for (const t of library.values()) {
    if (t.file && lrc.has(t.file)) {
      t.rows = await read(lrc.get(t.file))
      synced++
    }
  }
  for (const f of files) {
    if (!f.type.startsWith('audio/') && !/\.(mp3|wav|ogg|aac|m4a|flac|opus)$/i.test(f.name))
      continue
    if (library.size >= 100) break
    const file = stem(f)
    const parts = file.split(' - ')
    const title = parts.pop().slice(0, 50)
    const artist = parts.join(' - ').slice(0, 40) || '本地歌曲'
    const rows = await read(lrc.get(file))
    const id = String(library.size)
    library.set(id, { id, file, artist, title, rows, src: URL.createObjectURL(f) })
    added++
    if (rows.length) synced++
  }
  publishLibrary()
  toast(
    '导入 ' +
      added +
      ' 首 · 匹配 ' +
      synced +
      ' 份歌词' +
      (library.size >= 100 ? ' · 曲库已满' : '')
  )
}
const fmt = (sec) =>
  [Math.floor(sec / 60), Math.floor(sec % 60)].map((n) => String(n).padStart(2, '0')).join(':')
function range(el, value) {
  el.value = value
  el.style.setProperty('--percent', (100 * el.value) / el.max + '%')
}
function tick(force = false) {
  const { current } = state
  const pos = audio.currentTime || 0
  const duration = Number.isFinite(audio.duration) ? audio.duration : track.duration || 0
  const preview = !current && track.id === 'demo'
  const line = lines(track.rows, preview ? 5 : pos + (offsets.get(track.id) || 0), track.title)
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
  icon($('play'), audio.paused ? 'Play' : 'Pause', audio.paused ? '播放' : '暂停')
  $('next').disabled = !current
  const msg = {
    type: 'tick',
    title: current ? track.title + ' · 来自 ' + current.name : '想唱哪首歌？',
    lyric: current ? line[1] : '点歌曲旁的 ＋，音乐会在电脑上播放',
    paused: audio.paused,
    idle: !current,
  }
  if (force || JSON.stringify(playback) !== JSON.stringify(msg)) broadcast(msg)
  playback = msg
}
function setVolume(value) {
  if (!Number.isFinite(value)) return
  audio.volume = Math.max(0, Math.min(1, value))
  range($('volume'), audio.volume)
  icon($('mute'), audio.volume ? 'Volume2' : 'VolumeX', audio.volume ? '静音' : '恢复声音')
}
let pendingSeek = 0
function switchTrack() {
  audio.pause()
  $('hint').hidden = true
  const selected = library.get(state.current?.id || 'demo')
  if (selected !== track) audio.src = selected.src
  track = selected
  audio.currentTime = pendingSeek
  pendingSeek = 0
  if (state.current) start()
}
async function start() {
  try {
    await audio.play()
    $('hint').hidden = true
  } catch (e) {
    if (e.name === 'NotAllowedError') {
      $('hint').textContent = '请在电脑上点击播放，开启声音'
      $('hint').hidden = false
    }
  }
}
function run(op) {
  if (!state.current) return send('add', track.id)
  if (op === 'restart') audio.currentTime = 0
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
audio.onended = () => send('next')
audio.onerror = () => {
  if (state.current) {
    toast('音频无法播放，已跳过')
    send('next')
  }
}
$('seek').oninput = (e) => {
  scrubbing = true
  range(e.target, e.target.value)
}
$('seek').onchange = (e) => {
  scrubbing = false
  if (!state.current) {
    pendingSeek = Number(e.target.value)
    send('add', track.id)
  } else audio.currentTime = e.target.value
}
$('volume').oninput = (e) => setVolume(Number(e.target.value))
$('mute').onclick = () => setVolume(audio.volume ? 0 : 0.8)
$('play').onclick = () => run('play')
$('try').onclick = () => run('play')
$('upload').onclick = () => show('library')
$('restart').onclick = () => run('restart')
$('next').onclick = () => send('next')
$('library').onclick = () => show('library')
$('queue').onclick = $('nextUp').onclick = () => show('queue')
$('invite').onclick = () => invite(register)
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
  if (document.fullscreenElement)
    quietTimer = setTimeout(() => {
      if (!$('panel').open && !audio.paused) document.body.classList.add('quiet')
    }, 3500)
}
document.onpointermove = document.onpointerdown = wake
document.onkeydown = (e) => {
  wake()
  if (!guest && !$('panel').open && e.code === 'Space' && e.target === document.body) {
    e.preventDefault()
    run('play')
  }
}
$('settings').onclick =
  $('info').onclick =
  $('online').onclick =
    () => {
      modal(
        '房间设置',
        '<div class="bar"><span>歌词时间</span><span id="offset"></span></div>' +
          '<div class="actions"><button id="early">提前 0.5 秒</button><button id="reset">重置</button><button id="late">延后 0.5 秒</button></div>' +
          '<h3>WebRTC 直连 · ' +
          peers.size +
          ' 人在线</h3><p class="help">请在同一 Wi-Fi 下配对。刷新会断开当前连接并清空曲库。房主码只给自己的手机，请勿投屏展示。</p>' +
          '<div class="actions"><button id="admin">配对房主手机</button><button id="join">加入其他房间</button></div>' +
          '<div class="actions"><button id="end">结束房间</button></div>'
      )
      function offset(d) {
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
      $('end').onclick = () => {
        if (confirm('结束房间将断开手机并清空本次曲库和队列，确定吗？')) {
          peers.forEach((p) => p.stop())
          location.reload()
        }
      }
    }
if (guest) phone()
else host()
