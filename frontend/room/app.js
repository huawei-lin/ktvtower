import { random } from '../../shared/sealed.js'
import { phoneMemory, monitorConnection } from './recovery.js'
import { claimHost, hostSession, remembered } from '../session.js'
import { home } from '../home/home.js'
import { $, modal, close, icon, toast } from '../ui.js'
import { invitations, copyInvite } from './invitation.js'
import { quickJoin, validInvitation, checkRoom } from './quick.js'
import { landscape } from '../landscape.js'
import { catalog } from './catalog.js'
import { artwork, media, providers, videoProviders } from '../../shared/media.js'
import { displayName } from '../../shared/name.js'
import { searchFor, stopSearches } from './online.js'
import { openMembers, updateMembers } from './members.js'
import { picker, lookup } from './picker.js'
import { desktopPlayer } from './lx.js'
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
  if (lx.active) lx.dispose()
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
  history.replaceState(null, '', location.pathname + location.search)
  enterStage()
  document.body.classList.add('hosting')
  wake()
  tick(true)
}
const audio = $('audio')
let library = new Map()
let enabled = providers,
  hasJamendo = false

const peers = new Map(),
  offsets = new Map()
let shareUrl
let sharedCode = location.hash.startsWith('#r=') ? location.hash.slice(3) : ''
const guest = location.hash.startsWith('#r=')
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
// A reconnect ticket belongs to one connection, never to a nickname.
// Only the host and that phone see it. Retain at most 64 recent receipts.
const tickets = new Map()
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
  tickets.delete(target.ticket)
  target.leave()
  peer.send({ type: 'kicked' })
  setTimeout(() => peer.stop(), 500)
  session.touch()
  admission.configure(session.data.locked, session.data.localOnly)
  notify('已移除成员，旧邀请已失效')
}
function setManager(id, value) {
  const member = members.get(id)
  if (!member || !member.name || member.admin === value) return
  member.admin = value
  worker.postMessage({ type: 'manager', peer: id, admin: value })
  peers.get(id).send({ type: 'role', admin: value })
  publishMembers()
  toast(value ? '已设为管理员' : '已撤销管理员权限')
}
function register(id, peer) {
  if (!checkExpiry()) {
    peer.stop()
    return
  }
  peers.set(id, peer)
  const search = searchFor(peer, () => session.touch())
  function leave() {
    if (peers.get(id) !== peer) return
    search.cancel()
    peers.delete(id)
    members.delete(id)
    worker.postMessage({ type: 'leave', peer: id })
    publishMembers()
  }
  const member = { id, ticket: random(24), admin: false, number: ++memberNumber, name: '', leave }
  const welcome = () =>
    peer.send({
      type: 'welcome',
      ticket: member.ticket,
      id,
      admin: member.admin,
      roomNumber,
      enabled,
      url: admission.url(),
    })
  welcome()
  worker.postMessage({ type: 'join', peer: id, admin: false })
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
      if (cmd.op === 'ping') return peer.send({ type: 'pong' })
      if (cmd.op === 'restoreName' && !member.name) {
        const previous = tickets.get(cmd.ticket)
        if (previous && previous !== id) {
          tickets.delete(cmd.ticket)
          const stale = members.get(previous)
          if (stale) {
            const socket = peers.get(previous)
            stale.leave()
            socket.send({ type: 'replaced' })
            setTimeout(() => socket.stop(), 500)
          }
        }
        worker.postMessage({
          type: 'command',
          peer: id,
          previous,
          cmd: { op: 'name', id: 'restore', value: cmd.value },
        })
        return
      }
      if (cmd.op === 'hello') {
        welcome()
        if (member.admin) publishMembers()
        return
      }
      if (lx.active && ['add', 'next', 'pause', 'resume', 'restart'].includes(cmd.op))
        return peer.send({ type: 'notice', message: '大屏正在使用 LX Music，已暂停网页点歌' })
      const requested = cmd.op === 'add' && media(cmd.id)
      if (requested && !enabled.includes(requested.provider))
        return peer.send({ type: 'notice', message: '房主已关闭该音乐来源' })
      if (cmd.op === 'kick') return member.admin ? kick(cmd.id, id) : undefined
      if (cmd.op === 'search')
        return search.run(cmd, hasJamendo ? enabled : enabled.filter((p) => p !== 'jm'))
      if (cmd.op === 'cancelSearch') return search.cancel()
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
const lx = desktopPlayer(() => {
  if (!leaving) tick()
})
let video
const paused = () => video?.paused ?? audio.paused
const position = () => video?.position ?? (bufferUrl ? audio.currentTime || 0 : pendingSeek)
function savePlayback() {
  if (leaving || !session || !state.ready) return
  session.capture(state, position())
}
function host(saved) {
  session = hostSession(saved)
  lookup('sources')
    .then((info) => {
      hasJamendo = !!info.jamendo
    })
    .catch(() => {})
  if (Array.isArray(session.data.enabled)) {
    enabled = providers.filter((p) => session.data.enabled.includes(p))
    if (session.data.enabled.includes('bv') && !enabled.some((p) => videoProviders.includes(p)))
      enabled.push('qq')
  }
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
      lx.dispose()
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
    if (msg.type === 'nameResult') {
      const member = members.get(msg.peer)
      if (!member) return
      if (!msg.error) {
        member.name = msg.name
        tickets.set(member.ticket, member.id)
        if (tickets.size > 64) tickets.delete(tickets.keys().next().value)
        publishMembers()
      }
      return peers.get(msg.peer).send(msg)
    }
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
      const next = state.queue[0]
      const shortTitle = (entry) => song(entry.id).title.split(' · ')[0]
      $('mvTitle').textContent = state.current ? shortTitle(state.current) : ''
      $('mvSinger').textContent = state.current?.name || ''
      $('mvNext').textContent = next ? shortTitle(next) : '暂无待播'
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
      if (state.ready) {
        restoring = null
        savePlayback()
      }
      tick(true)
    }
  }
  loadCatalog()
  admission = invitations(register, session, (url) => broadcast({ type: 'invitation', url }))
  setVolume(0.8)
  tick()
}
async function loadCatalog() {
  // Optional hosted tracks must never block provider search or room restoration.
  library = await catalog().catch(() => new Map())
  publishLibrary()
}
function phone() {
  const memory = phoneMemory(sharedCode)
  let ended = false,
    replaced = false,
    ticket,
    retryTimer,
    retries = 0,
    checking = false,
    joining = false,
    preferRelay = false,
    kicked = false
  document.body.classList.add('guest', 'offline')
  $('presence').textContent = '未连接'
  $('mobile').hidden = false
  $('nickname').hidden = false
  $('nickname').querySelector('span').textContent = nickname
  const tabs = document.querySelector('#mobile .tabs')
  function controls(connected) {
    tabs.hidden = $('nickname').hidden = $('phoneList').hidden = !connected
    $('online').disabled = !connected
    $('retry').hidden = $('checkRoom').hidden = $('phoneHome').hidden = true
  }
  $('phoneHome').onclick = () => {
    ended = true
    clearTimeout(retryTimer)
    memory.clear()
    history.replaceState(null, '', location.pathname)
    location.reload()
  }
  $('checkRoom').onclick = () => check()
  let joined = false
  const alive = monitorConnection(
    () => channel,
    () => {
      if (!ended && joined && !joining && !checking) {
        retries = 0
        check()
      }
    }
  )
  function retry(action) {
    if (!joined || ended || document.hidden || !navigator.onLine || retries >= 5) return
    retryTimer = setTimeout(action, Math.min(12000, 1200 * 2 ** retries++))
  }
  async function check(result) {
    if (ended || channel || checking || joining) return
    clearTimeout(retryTimer)
    checking = true
    controls(false)
    $('presence').textContent = '未连接'
    $('mobileSong').textContent = '正在检查房间…'
    $('mobileLine').textContent = ''
    $('nowLabel').textContent = '手机点歌台'
    result ||= await checkRoom(sharedCode).catch(() => 'unknown')
    checking = false
    if (ended || channel) return
    $('phoneHome').hidden = false
    if (result === 'available') {
      $('mobileSong').textContent = joined ? '连接已断开' : '大屏连接失败'
      $('mobileLine').textContent = sharedCode.endsWith('.x')
        ? '房间仍在开放，可以重新连接。'
        : '房间仍在开放。请连接大屏所在的 Wi-Fi 后重试。'
      $('retry').hidden = false
      if (joined && retries < 5) $('mobileLine').textContent = '正在恢复连接，点歌记录已保留。'
      retry(join)
    } else if (result === 'unknown') {
      $('mobileSong').textContent = '暂时无法确认房间状态'
      $('mobileLine').textContent = '请检查网络连接，稍后再检查房间状态。'
      $('checkRoom').hidden = false
      retry(check)
    } else {
      $('mobileSong').textContent =
        result === 'invalid'
          ? '邀请链接已失效'
          : joined
            ? '大屏已离线或邀请已失效'
            : '房间不存在或邀请已失效'
      $('mobileLine').textContent = '请确认大屏已开启，并扫描最新二维码。'
      if (joined && result === 'missing') {
        $('checkRoom').hidden = false
        retry(check)
      } else memory.clear()
    }
  }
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
      joining = false
      joined = true
      preferRelay = !!peer.relayed
      alive()
      controls(true)
      channel = peer
      if (!myId || myId === 'host') channel.send({ op: 'hello' })
      document.body.classList.remove('offline')
      $('presence').textContent = '已连接'
    },
    message(msg) {
      if (ended) return
      alive()
      if (msg.type === 'pong') return
      if (msg.type === 'results') return findSongs?.receive?.(msg)
      if (msg.type === 'nameResult') {
        if (!msg.error) {
          nickname = msg.name
          memory.remember(nickname, ticket)
          $('nickname').querySelector('span').textContent = nickname
        }
        if (msg.request === 'restore' && msg.error) {
          memory.clear()
          editName()
          toast(msg.error)
        }
        if (pendingName?.id === msg.request) pendingName.finish(msg.error)
        return
      }
      if (msg.type === 'role') {
        admin = msg.admin
        if (!admin) {
          updateMembers([])
          if ($('memberList') || $('confirmKick')) close()
        }
        if (view === 'queue' || view === 'history') show(view)
        $('remote').hidden =
          !!playback.browsing || !state.current || !(admin || state.sharedControls)
        toast(admin ? '你已成为管理员' : '管理员权限已撤销')
        return
      }
      if (msg.type === 'invitation' || msg.type === 'welcome') {
        const token = msg.url?.split('#r=')[1]
        if ($('shareText')?.value && msg.url !== shareUrl) close()
        shareUrl = validInvitation(token)
          ? location.origin + location.pathname + '#r=' + token
          : null
        if ($('phoneCopy')) $('phoneCopy').disabled = !shareUrl
        if (shareUrl && token !== sharedCode) {
          memory.rotate(token)
          sharedCode = token
          history.replaceState(null, '', shareUrl)
        }
        if (msg.type === 'invitation') return
      }
      if (msg.type === 'members' && admin) return updateMembers(msg.list)
      if (msg.type === 'ended' || msg.type === 'kicked' || msg.type === 'replaced') {
        replaced = msg.type === 'replaced'
        memory.clear()
        clearTimeout(retryTimer)
        kicked = msg.type === 'kicked'
        ended = true
        close()
        history.replaceState(null, '', location.pathname)
        sharedCode = ''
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
        retries = 0
        ticket = msg.ticket
        myId = msg.id
        admin = msg.admin
        $('nickname').querySelector('span').textContent = '填写昵称'
        const saved = memory.previous
        if (saved && ticket)
          channel.send({ op: 'restoreName', value: saved.name, ticket: saved.ticket })
        else editName()
        if (view === 'queue' || view === 'history') show(view)
        else renderList()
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
      alive()
      close()
      updateMembers([])
      findSongs?.dispose?.()
      shareUrl = null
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
        $('phoneHome').hidden = false
        findSongs = null
        $('toast').hidden = true
        $('mobileSong').textContent = replaced
          ? '已在另一个页面连接'
          : kicked
            ? '已被房主移出房间'
            : '房间已结束'
        $('mobileLine').textContent = kicked
          ? '如需重新加入，请联系房主。'
          : '如需加入其他房间，请扫描新房间的二维码。'
        $('nickname').hidden = true
        $('online').disabled = true
        $('phoneList').replaceChildren()
        document.querySelector('#mobile .tabs').hidden = true
        return
      }
      check()
    },
  }
  function join() {
    if (ended || channel || joining || checking) return
    clearTimeout(retryTimer)
    controls(false)
    if (!validInvitation(sharedCode)) return check('invalid')
    joining = true
    const internet = sharedCode.endsWith('.x')
    $('presence').textContent = '连接中'
    $('mobileSong').textContent = '正在加入房间…'
    $('mobileLine').textContent = internet
      ? '正在连接大屏…'
      : '请和电脑连接同一 Wi-Fi，无需输入房间号。'
    quickJoin(
      sharedCode,
      client,
      (_, reason) => {
        joining = false
        preferRelay = false
        check(reason)
      },
      () => {
        $('mobileLine').textContent = '正在重新连接大屏…'
      },
      preferRelay
    )
  }
  $('retry').onclick = () => {
    if (!$('retry').hidden) join()
  }
  $('online').onclick = () => {
    if (!channel && !$('retry').hidden) join()
    else if (channel) toast('已连接到房间，声音从大屏播放')
  }
  join()
}
let pendingName,
  nameRequest = 0
function editName(added) {
  if (!channel) return toast('请先连接大屏')
  modal(
    nickname ? '修改昵称' : '填写昵称',
    '<p class="help">昵称将在歌单中显示，同一房间内不能重名。</p><input id="name" maxlength="16" autocomplete="off" placeholder="填写昵称" aria-label="昵称" enterkeyhint="done"><div class="actions"><button class="primary" id="save"></button></div>',
    () => {
      clearTimeout(pendingName?.timer)
      pendingName = null
    }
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
    const id = ++nameRequest
    const finish = (error) => {
      clearTimeout(pendingName.timer)
      pendingName = null
      if (error) {
        $('save').disabled = input.disabled = false
        input.focus()
        input.select()
        return toast(error)
      }
      close()
      $('toast').hidden = true
      added?.()
    }
    $('save').disabled = input.disabled = true
    pendingName = { id, finish, timer: setTimeout(() => finish('大屏未确认昵称，请重试'), 8000) }
    send('name', id, name)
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
    history.replaceState({ ended: true }, '', location.pathname + location.search)
    if ($('returnHome')) $('returnHome').textContent = '正在解散…'
  }
  stopSearches()
  admission?.stop()
  lx.dispose()
  worker?.terminate()
  download?.abort()
  playAttempt++
  video?.destroy()
  audio.pause()
  if (!keep) broadcast({ type: 'ended' })
  // Give connected phones time to receive the notice before unloading.
  setTimeout(
    () => {
      if (!ended) history.replaceState(null, '', location.pathname + location.search)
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
        '<button id="phoneCopy">复制邀请链接</button>' +
        (admin ? '<button id="phoneManage">管理成员</button>' : '') +
        '</div>'
    )
    $(page === 'history' ? 'sung' : 'waiting').setAttribute('aria-pressed', 'true')
    $('waiting').onclick = () => show('queue')
    $('sung').onclick = () => show('history')
    $('phoneCopy').disabled = !shareUrl
    $('phoneCopy').onclick = () => copyInvite(() => shareUrl)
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
  const entries = findSongs
    ? findSongs(state.tracks, state.ready ?? state.tracks.length > 0)
    : state[view]
  root.replaceChildren()

  if (!entries.length) {
    root.innerHTML =
      '<div class="empty">' +
      {
        library: query
          ? '未找到匹配歌曲，请更换歌手名或关键词'
          : channel || !guest
            ? state.ready
              ? '当前音乐来源暂无曲目，请检查来源设置或输入关键词'
              : '曲库加载中，请稍候'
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
      { yt: 'YouTube MV', qq: 'QQ 音乐 MV', jm: 'Jamendo' }[t.provider] ||
      (t.lyrics ? '同步歌词' : '无歌词')
    const line = [
      source.startsWith(t.artist) ? null : t.artist,
      source,
      t.source,
      t.definition === 'hd' ? '高清' : null,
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
  const { current } = state
  if (current && !track) return
  const pos = current ? position() : 0
  const duration = Number.isFinite(audio.duration) ? audio.duration : track?.duration || 0
  $('first').hidden = !!current || lx.active
  const line = lx.active
    ? lx.lines()
    : current
      ? lines(track.rows || [], pos + (offsets.get(track.id) || 0), track.title)
      : ['', '等待点歌', '请用手机扫码或打开邀请链接']
  for (const [i, id] of ['before', 'line', 'after'].entries()) {
    if ($(id).textContent !== line[i]) $(id).textContent = line[i]
  }
  $('line').classList.toggle('long', line[1].length > 16)
  $('title').textContent = track?.title || ''
  $('artist').textContent = current ? track.artist + ' · 来自 ' + current.name : ''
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
    $('early').parentElement.hidden = !track?.rows?.length
    $('offset').parentElement.hidden = !track?.rows?.length
  }
  if (lx.active || video || !paused() || !current) $('hint').hidden = true
  else if ($('hint').hidden) {
    $('hint').textContent = '已暂停 · 点击继续'
    $('hint').hidden = false
  }
  const msg = {
    type: 'tick',
    title: current ? track.title + ' · 来自 ' + current.name : '请选择歌曲',
    manual: !!video?.manual,
    platform: { yt: 'YouTube', qq: 'QQ 音乐' }[track?.provider],
    lines: current && track.rows?.length ? line : null,
    browsing: homePage.isConnected || lx.active,
    lyric: lx.active
      ? '大屏正在使用 LX Music，已暂停网页点歌'
      : homePage.isConnected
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
  track = state.current ? library.get(state.current.id) || song(state.current.id) : null
  $('timeline').hidden = videoProviders.includes(track?.provider)
  wake()
  if (state.current) {
    if (!restored) start()
  } else {
    releasePlayer?.()
    releasePlayer = null
  }
}
async function start() {
  if (lx.active || homePage.isConnected || leaving) return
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
    if (videoProviders.includes(track.provider)) {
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
  if (lx.active || !track || homePage.isConnected) return
  if (!state.current) return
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
  if (!bufferUrl) {
    pendingSeek = Number(e.target.value)
    tick()
  } else audio.currentTime = e.target.value
}
$('hint').onclick = () => run('resume')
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
          '<details id="platforms"><summary>音乐来源</summary><p class="help">只提供支持自动接歌的 MV，优先显示高清版本。关闭来源不会影响正在播放和待播的歌曲。</p>' +
          '<label class="bar">QQ 音乐 MV<input type="checkbox" id="sourceQQ" value="qq"></label>' +
          '<label class="bar">YouTube<input type="checkbox" id="sourceYT" value="yt"></label>' +
          '<label hidden class="bar">Jamendo<input type="checkbox" id="sourceJM" value="jm"></label><p class="help">仅限使用自有或已获授权的音乐，请勿滥用。</p><a id="lxSite" href="https://lxmusic.toside.cn/" target="_blank" rel="noopener noreferrer">LX Music 官网 ↗</a><p id="lxStatus" role="status" class="help"></p><div class="actions"><button id="lxPlay">连接并播放 LX Music</button><button id="lxPause" hidden>暂停并返回网页</button><button id="lxReturn" hidden>已手动暂停，返回网页</button></div></details>' +
          '<label class="bar"><span>允许所有人控歌</span><input type="checkbox" id="shared"></label>' +
          '<p id="permissionHint" class="help"></p>' +
          '<label class="bar"><span>允许新成员加入</span><input type="checkbox" id="allowNew"></label>' +
          '<label class="bar"><span>允许跨网络加入</span><input type="checkbox" id="allowInternet"></label>' +
          '<p class="help" id="networkHint"></p>' +
          '<h3>已连接手机 · ' +
          peers.size +
          ' 人在线</h3><p class="help">本机为房主，可指定多名管理员。管理员可以控歌、撤回歌曲和移除普通成员，断开后权限失效。</p>' +
          '<div class="actions"><button id="manage">管理成员</button></div>' +
          '<label class="bar"><span>在这台设备上记住房间</span><input type="checkbox" id="remember"></label><p class="help" id="memoryHint"></p>' +
          '<h3>管理房间</h3><p class="help">解散后会清空歌单并返回首页，之后可以重新创建房间。</p>' +
          '<div class="actions"><button id="end">解散房间</button></div>'
      )
      $('backHome').onclick = browseHome
      $('fullscreen').onclick = toggleFullscreen
      updateFullscreen()
      lx.bind(() => !state.current && state.ready && !leaving)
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
        allowNew.checked = !session.data.locked
        allowInternet.checked = !session.data.localOnly
        allowInternet.disabled = session.data.locked
        $('networkHint').textContent = session.data.locked
          ? '已暂停新成员加入。重新允许加入时会生成新邀请。'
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
          : '仅房主和管理员可控歌。其他成员可点歌或撤回自己点的待播歌曲。'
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
      tick()
      $('early').onclick = () => offset(0.5)
      $('late').onclick = () => offset(-0.5)
      $('reset').onclick = () => offset(null)
      $('manage').onclick = () => openMembers((id) => kick(id), setManager)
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
  let opening = false
  function create() {
    if (worker || opening) return
    opening = true
    claimHost(
      () => {
        const saved = navigator.locks ? remembered() : null
        history.replaceState(null, '', location.pathname + location.search)
        host(saved)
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
