import { windowLimit } from './frequency.js'
import { phoneLimit } from '../../shared/limits.js'
import { routes, invitationUrl } from '../routes.js'
import { bindFeedback } from './feedback.js'
import { lyricSource, lyricInbox, adjustTiming, lyricSeconds } from './song-sheet.js'
import { phoneLyrics } from './phone-lyrics.js'
import { synchronizedLyrics } from './lrclib.js'
import { random } from '../../shared/sealed.js'
import { phoneMemory, monitorConnection } from './recovery.js'
import { claimHost, hostSession, remembered } from '../session.js'
import { home } from '../home/home.js'
import { homeCopy, pageLang } from '../home/copy.js'
import { $, modal, close, icon, toast } from '../ui.js'
import { invitations, copyInvite } from './invitation.js'
import { quickJoin, validInvitation, checkRoom } from './quick.js'
import { landscape } from '../landscape.js'
import { catalog } from './catalog.js'
import { artwork, media, providers, validArtwork, videoProviders } from '../../shared/media.js'
import { displayName } from '../../shared/name.js'
import { searchFor, stopSearches } from './online.js'
import { openMembers, updateMembers } from './members.js'
import { picker, lookup } from './picker.js'
import { reactionButtons, react, clearReaction } from './reactions.js'
import { createApple } from './apple.js'
import { createVideo } from './video.js'
import { presentation, install } from './live.js'

function paint() {
  const land = $('land')
  land.width = Math.min(2400, Math.round(innerWidth * devicePixelRatio))
  land.height = Math.round((land.width * innerHeight) / innerWidth)
  landscape(land)
}
const homePage = $('home')
function enterStage() {
  history.replaceState(null, '', guest ? routes.remote + location.hash : routes.screen)
  document.title = guest ? 'KTV Tower · 点歌台' : 'KTV Tower · 房间大屏'
  homePage.remove()
  if (guest) $('hostNav').before($('update'))
  else $('hostNav').prepend($('update'))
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
  const applyPaused = (lang) => {
    const t = homeCopy[lang]
    history.replaceState(null, '', t.path)
    document.title = t.title
    const label = $('createRoom').querySelector('[data-t="createRoom"]')
    if (label) label.textContent = t.resumeButton
    else $('createRoom').firstChild.textContent = t.resumeButton + ' '
    $('homeHint').textContent = t.pausedHint(roomNumber)
  }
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
  homePage.after($('update'))
  homePage.hidden = false
  $('toast').hidden = true
  home(resumeRoom, { onLanguage: applyPaused })
  applyPaused(pageLang())
  window.scrollTo(0, 0)
  tick(true)
}
function resumeRoom() {
  if (!checkExpiry()) return
  enterStage()
  document.body.classList.add('hosting')
  wake()
  tick(true)
}
const audio = $('audio')
let library = new Map()
let enabled = providers.filter((p) => p !== 'am'),
  hasJamendo = false,
  hasApple = false
const apple = createApple()
const appleArt = new Map()
const appleLangOptions = ['zh-Hans-CN', 'zh-Hant-TW', 'en-US', 'ja-JP', 'ko-KR']

const sheets = lyricSource(),
  inbox = lyricInbox()
const peers = new Map()
let manualOffset = 0,
  timingVersion = 0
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
const send = (op, id, value, art) => {
  const cmd = {
    op,
    id: op === 'next' && id == null ? state.current?.seq : id,
    value,
    ...(art ? { artwork: art } : {}),
    control: state.control,
    order: state.order,
    timingVersion: op === 'align' ? playback.timingVersion : undefined,
  }
  if (guest) {
    if (!channel?.send(cmd)) toast('请重新连接')
  } else worker.postMessage({ type: 'command', peer: 'host', cmd })
}
function checkExpiry() {
  if (leaving || !session) return false
  if (Date.now() < session.data.expires) return true
  endRoom()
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
  admission.configure(session.data.locked)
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
  const canAdd = windowLimit(8, 10000)
  const canEdit = windowLimit(16, 10000)
  function leave() {
    if (peers.get(id) !== peer) return
    search.cancel()
    peers.delete(id)
    admission.release(peer)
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
      if (cmd.op === 'add' && !canAdd())
        return peer.send({ type: 'notice', message: '点歌过于频繁，请稍后再试。' })
      if (
        ['remove', 'up', 'top', 'next', 'restart', 'pause', 'resume'].includes(cmd.op) &&
        !canEdit()
      )
        return peer.send({ type: 'notice', message: '操作过于频繁，请稍后再试。' })
      if (cmd.op === 'react') {
        if (!member.name || !state.current || cmd.id !== state.current.seq || homePage.isConnected)
          return
        const accepted = react(cmd.value, member.name, audio.volume)
        if (accepted) session.touch()
        else if (accepted === false) peer.send({ type: 'notice', message: '请稍后再互动' })
        return
      }
      if (cmd.op === 'lyricSheet') {
        if (cmd.id && cmd.id === playback.sheet && member.lastSheet !== cmd.id) {
          member.lastSheet = cmd.id
          sheets.send(peer, cmd.id)
        }
        return
      }
      if (cmd.op === 'align') {
        if (!member.name || (!member.admin && !state.sharedControls))
          return peer.send({ type: 'notice', message: '仅管理员可校准歌词' })
        if (cmd.timingVersion == null)
          return peer.send({ type: 'notice', message: '请刷新手机页面后再校准歌词' })
        const offset = adjustTiming(cmd, playback, position())
        if (offset == null)
          return peer.send({
            type: 'notice',
            message:
              cmd.timingVersion !== timingVersion
                ? '歌词已更新，本次调整未生效'
                : '播放进度已变化，请重新校准',
          })
        manualOffset = offset
        timingVersion++
        session.touch()
        tick(true)
        return peer.send({
          type: 'notice',
          message: offset === 0 ? '已恢复原始时间' : '已同步到所有手机',
        })
      }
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
      const requested = cmd.op === 'add' && media(cmd.id)
      if (requested && !enabled.includes(requested.provider))
        return peer.send({ type: 'notice', message: '房主已关闭该音乐来源' })
      if (cmd.op === 'kick') return member.admin ? kick(cmd.id, id) : undefined
      if (cmd.op === 'search') {
        const active = enabled.filter(
          (p) => (p !== 'jm' || hasJamendo) && (p !== 'am' || apple.authorized)
        )
        const lang = appleLangOptions.includes(session?.data.appleLang)
          ? session.data.appleLang
          : 'zh-Hans-CN'
        return search.run(cmd, active, apple.authorized ? apple.storefront : undefined, lang)
      }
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
let video, applePlayer
const captions = synchronizedLyrics(() => {
  if (!leaving) tick(true)
})
const paused = () => video?.paused ?? applePlayer?.paused ?? audio.paused
const position = () =>
  video?.position ?? applePlayer?.position ?? (bufferUrl ? audio.currentTime || 0 : pendingSeek)
function savePlayback() {
  if (leaving || !session || !state.ready) return
  session.capture(state, position())
}
function restoreApple(onDone) {
  if (!hasApple || !apple.remembered || apple.authorized) return
  apple
    .restore()
    .then((restored) => {
      if (!restored || leaving) return
      if (session?.data.appleOff !== true && !enabled.includes('am')) {
        enabled = [...enabled, 'am']
        broadcast({ type: 'sources', enabled })
      }
      onDone?.()
      tick(true)
    })
    .catch(() => {})
}
const lyricSizes = [80, 90, 100, 110, 120, 130, 140]
function applyLyricSize() {
  const size = session.data.lyricSize
  $('lyricBox').style.setProperty('--lyric-scale', size / 100)
  if (!$('lyricSize')) return
  $('lyricSize').value = size + '%'
  $('smallerLyrics').disabled = size === lyricSizes[0]
  $('largerLyrics').disabled = size === lyricSizes.at(-1)
}
function stepLyricSize(direction) {
  const next = lyricSizes[lyricSizes.indexOf(session.data.lyricSize) + direction]
  if (!next) return
  session.data.lyricSize = next
  session.save()
  applyLyricSize()
}
function host(saved) {
  session = hostSession(saved)
  if (!lyricSizes.includes(session.data.lyricSize)) session.data.lyricSize = 100
  applyLyricSize()
  lookup('sources')
    .then((info) => {
      hasJamendo = !!info.jamendo
      hasApple = !!info.apple
      restoreApple()
    })
    .catch(() => {})
  if (Array.isArray(session.data.enabled)) {
    enabled = providers.filter((p) => p !== 'am' && session.data.enabled.includes(p))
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
      captions.clear()
      applePlayer?.destroy()
      applePlayer = null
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
      if (changed) manualOffset = 0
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
const memory = guest ? phoneMemory(sharedCode) : null
// A mobile keyboard can pan the document behind the nickname dialog. Its
// viewport may finish resizing after the dialog closes. Yield to the first
// user gesture so normal scrolling and search focus always take precedence.
function startPhoneAtTop() {
  const controller = new AbortController()
  const { signal } = controller
  const stop = () => controller.abort()
  const reset = () => {
    if (!signal.aborted) window.scrollTo({ top: 0, behavior: 'instant' })
  }
  for (const event of ['pointerdown', 'touchstart', 'wheel', 'keydown', 'focusin'])
    window.addEventListener(event, stop, { signal, passive: true, capture: true })
  window.visualViewport?.addEventListener('resize', reset, { signal })
  setTimeout(stop, 800)
  reset()
  requestAnimationFrame(reset)
}

const phoneTabs = { pending: 'queue', lyricsTab: 'lyrics', pick: 'library', recommend: 'recommend' }

function phone(resumingUpdate) {
  bindFeedback()
  let ended = false,
    replaced = false,
    ticket,
    retryTimer,
    retries = 0,
    checking = false,
    joining = false,
    kicked = false
  document.body.classList.add('guest', 'offline')
  $('presence').textContent = '未连接'
  $('mobile').hidden = false
  $('nickname').hidden = false
  $('nickname').querySelector('span').textContent = nickname
  const tabs = document.querySelector('#mobile .tabs')
  const card = $('playbackCard')
  const now = $('nowPlaying')
  reactionButtons($('reactions'), (kind) => {
    if (!channel || !state.current || playback.browsing) return false
    if (!nickname) return toast('请先填写昵称')
    send('react', state.current.seq, kind)
    return true
  })
  const hero = card.querySelector('.phoneHero')
  function refreshCover() {
    hero.querySelector('.songArt')?.remove()
    if (!card.hidden && state.current) hero.prepend(songArt(song(state.current.id)))
  }
  now.onclick = () => {
    if (!channel || $('panel').open) return
    modal('当前播放', '', () => {
      card.hidden = true
      $('mobile').prepend(card)
      now.setAttribute('aria-expanded', 'false')
    })
    $('body').append(card)
    card.hidden = false
    refreshCover()
    now.setAttribute('aria-expanded', 'true')
  }
  function controls(connected) {
    card.hidden = connected
    tabs.hidden = $('nickname').hidden = $('phoneList').hidden = !connected
    $('online').disabled = !connected
    $('retry').hidden = $('checkRoom').hidden = $('phoneHome').hidden = true
  }
  $('phoneHome').onclick = () => {
    ended = true
    clearTimeout(retryTimer)
    memory.clear()
    history.replaceState(null, '', routes.home)
    location.reload()
  }
  $('checkRoom').onclick = () => check()
  const retryLimit = 12
  let joined = resumingUpdate || !!memory.previous,
    firstEntry = true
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
    if (!joined || ended || document.hidden || !navigator.onLine || retries >= retryLimit) return
    retryTimer = setTimeout(action, Math.min(12000, 800 * 2 ** retries++))
  }
  async function check(result, retrying = false) {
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
    $('retry').textContent = '重新连接'
    if (result === 'full' || result === 'limited') {
      const full = result === 'full'
      $('mobileSong').textContent = full
        ? '房间已满 · ' + phoneLimit + ' / ' + phoneLimit
        : '加入过于频繁'
      $('mobileLine').textContent = full
        ? '有人离开后可重试。若房主移除了成员，请扫描最新二维码。'
        : '请稍后重试。'
      $('retry').textContent = '重新加入'
      $('retry').hidden = false
    } else if (result === 'available') {
      if (retrying && joined && !document.hidden) return join()
      $('mobileSong').textContent = joined ? '连接已断开' : '无法连接大屏'
      $('mobileLine').textContent = '房间仍开放，请重新连接。'
      $('retry').hidden = false
      if (joined && retries < retryLimit) $('mobileLine').textContent = '正在重新连接…'
      retry(join)
    } else if (result === 'unknown') {
      $('mobileSong').textContent = '暂时无法确认房间状态'
      $('mobileLine').textContent = '请检查网络后重试。'
      $('checkRoom').hidden = false
      retry(() => check(undefined, true))
    } else {
      $('mobileSong').textContent =
        result === 'invalid'
          ? '邀请链接已失效'
          : joined
            ? '大屏已离线或邀请已失效'
            : '房间不存在或邀请已失效'
      $('mobileLine').textContent = '请扫描大屏上的最新二维码。'
      if (joined && result === 'missing') {
        if (retries < retryLimit && navigator.onLine) {
          $('mobileSong').textContent = '正在等待大屏恢复连接…'
          $('mobileLine').textContent = '大屏恢复后将自动重连。'
        }
        $('checkRoom').hidden = false
        retry(() => check(undefined, true))
      } else memory.clear()
    }
  }
  $('online').title = '连接状态'
  $('nickname').onclick = () => editName()
  for (const [key, page] of Object.entries(phoneTabs)) {
    $(key).onclick = () => show(page)
  }
  $('remote').onclick = (e) => {
    const op = e.target.closest('button')?.dataset.cmd
    if (!op || !state.current) return
    send(op === 'play' ? (playback.paused ? 'resume' : 'pause') : op, state.current.seq)
  }
  show(memory.page)
  const client = {
    open(peer) {
      joining = false
      joined = true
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
      if (msg.type === 'sheet') {
        if (inbox.receive(msg)) renderPhoneLyrics()
        return
      }
      if (msg.type === 'results') {
        for (const row of msg.tracks || [])
          if (row?.id?.startsWith('am:') && validArtwork(row.artwork)) {
            appleArt.set(row.id, row.artwork)
            if (appleArt.size > 200) appleArt.delete(appleArt.keys().next().value)
          }
        return findSongs?.receive?.(msg)
      }
      if (msg.type === 'nameResult') {
        if (!msg.error) {
          nickname = msg.name
          memory.remember(nickname, ticket, msg.request === 'restore')
          $('nickname').querySelector('span').textContent = nickname
        }
        if (msg.request === 'restore' && msg.error) {
          memory.clear()
          editName()
          $('name').select()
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
        renderPhoneLyrics()
        toast(admin ? '已获得管理员权限' : '管理员权限已撤销')
        return
      }
      if (msg.type === 'invitation' || msg.type === 'welcome') {
        const token = msg.url?.split('#r=')[1]
        if ($('shareText')?.value && msg.url !== shareUrl) close()
        shareUrl = validInvitation(token) ? invitationUrl(token) : null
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
        const preferred = memory.preferredName
        if (saved && ticket)
          channel.send({ op: 'restoreName', value: saved.name, ticket: saved.ticket })
        else if (preferred) send('name', 'restore', preferred)
        else editName()
        if (firstEntry) {
          firstEntry = false
          if ($('panel').open) $('panel').addEventListener('close', startPhoneAtTop, { once: true })
          else startPhoneAtTop()
        }
        if (view === 'queue' || view === 'history') show(view)
        else renderList()
      }
      if (msg.type === 'notice') toast(msg.message)
      if (msg.type === 'state') {
        const changed = state.current?.seq !== msg.state.current?.seq
        if (changed) {
          inbox.select()
          playback = {}
        }
        state = msg.state
        if (changed) refreshCover()
        $('reactions').hidden = !state.current || !!playback.browsing
        renderPhoneLyrics()
        $('remote').hidden =
          !!playback.browsing || !state.current || !(admin || state.sharedControls)
        const next = state.queue[0]
        $('phoneNext').hidden = !next
        if (next)
          $('phoneNext').textContent = '下一首　' + song(next.id).title + ' · 来自 ' + next.name
        renderList()
      }
      if (msg.type === 'tick') {
        $('reactions').hidden = !state.current || !!msg.browsing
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
                : '正在播放'
        now.classList.toggle('playing', !msg.idle && !msg.paused && !msg.browsing)
        const title = $('mobileSong')
        if (title.textContent !== msg.title) {
          const by = state.current && ' · 来自 ' + state.current.name
          if (by && msg.title.endsWith(by)) {
            const small = document.createElement('small')
            small.textContent = by
            title.replaceChildren(msg.title.slice(0, -by.length), small)
          } else title.textContent = msg.title
        }
        $('mobileLine').textContent = msg.lyric
        renderPhoneTime(msg)
        playback = msg
        playback.receivedAt = performance.now()
        inbox.select(msg.sheet)
        renderPhoneLyrics()
        $('playLabel').textContent = msg.paused ? '继续' : '暂停'
        icon($('playIcon'), msg.paused ? 'Play' : 'Pause', $('playLabel').textContent)
      }
    },
    leave() {
      alive()
      close()
      controls(false)
      now.classList.remove('playing')
      hero.querySelector('.songArt')?.remove()
      updateMembers([])
      findSongs?.dispose?.()
      shareUrl = null
      channel = null
      $('presence').textContent = ended ? '已结束' : '已断开'
      document.body.classList.add('offline')
      $('reactions').hidden = true
      $('remote').hidden = true
      $('phoneNext').hidden = true
      $('nowLabel').textContent = '手机点歌台'
      state = { tracks: [], queue: [], history: [], count: 0 }
      renderPhoneTime({})
      playback = {}
      inbox.select()
      renderPhoneLyrics()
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
        $('mobileLine').textContent = kicked ? '请联系房主获取新邀请。' : '扫描新码可加入其他房间。'
        $('nickname').hidden = true
        $('online').disabled = true
        lyricView?.dispose()
        lyricView = null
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
    $('presence').textContent = '连接中'
    $('mobileSong').textContent = '正在加入房间…'
    $('mobileLine').textContent = ''
    quickJoin(sharedCode, client, (reason) => {
      joining = false
      check(reason)
    })
  }
  $('retry').onclick = () => {
    if (!$('retry').hidden) join()
  }
  $('online').onclick = () => {
    if (!channel && !$('retry').hidden) join()
    else if (channel) toast('音频由大屏播放')
  }
  join()
}
let pendingName,
  nameRequest = 0
function editName(added) {
  if (!channel) return toast('请先连接大屏')
  modal(
    nickname ? '修改昵称' : '填写昵称',
    '<p class="help">此浏览器会记住昵称，加入其他房间时自动使用。房间内不能重名。</p><input id="name" maxlength="16" autocomplete="off" placeholder="填写昵称" aria-label="昵称" enterkeyhint="done"><div class="actions"><button class="primary" id="save"></button></div>',
    () => {
      clearTimeout(pendingName?.timer)
      pendingName = null
    }
  )
  const input = $('name')
  input.value = nickname || memory.preferredName
  input.focus({ preventScroll: true })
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
function endRoom() {
  clearReaction()
  if (leaving) return
  leaving = true
  captions.clear()
  session?.end()
  history.replaceState({ ended: true }, '', homeCopy[pageLang()].path)
  if ($('returnHome')) $('returnHome').textContent = '正在解散…'
  stopSearches()
  admission?.stop()
  worker?.terminate()
  download?.abort()
  playAttempt++
  video?.destroy()
  applePlayer?.destroy()
  applePlayer = null
  audio.pause()
  broadcast({ type: 'ended' })
  // Give connected phones time to receive the notice before unloading.
  setTimeout(() => location.reload(), peers.size ? 350 : 0)
}
let findSongs, lyricView
function renderPhoneLyrics() {
  if (!lyricView) return
  const text = inbox.read((id) => channel?.send({ op: 'lyricSheet', id }))
  const lines = playback.lines || [
    '',
    playback.idle || !state.current ? '暂无播放' : '暂无同步歌词',
    '',
  ]
  lyricView.render(text, playback, lines, inbox.times, admin || state.sharedControls)
}
function openSearch(name) {
  show('library', name)
}
function show(page, query = '') {
  lyricView?.dispose()
  lyricView = null
  findSongs?.dispose?.()
  findSongs = null
  view = page
  if (memory.page !== page) memory.visit(page)
  const playing = page === 'queue' || page === 'history'
  $('mobile').dataset.view = playing ? 'queue' : page
  for (const [id, target] of Object.entries(phoneTabs)) {
    const b = $(id)
    const active = target === $('mobile').dataset.view
    b.classList.toggle('active', active)
    if (active) b.setAttribute('aria-current', 'page')
    else b.removeAttribute('aria-current')
  }
  window.scrollTo(0, 0)
  const area = $('phoneList')
  if (page === 'lyrics') {
    lyricView = phoneLyrics(area, (id, value) => send('align', id, value))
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
      () => enabled,
      memory,
      page === 'recommend' ? openSearch : null
    )
  if (query) {
    $('search').value = query
    findSongs.reset()
    $('onlineSearch').focus()
    return
  }
  renderList()
}
function songArt(t) {
  const art = document.createElement('canvas')
  art.width = art.height = 88
  art.className = 'thumb'
  art.getContext('2d').drawImage($('cover'), 0, 0, 88, 88)
  art.style.filter =
    'hue-rotate(' + [...t.id].reduce((n, c) => n + c.charCodeAt(0), 0) * 17 + 'deg)'
  const cover = document.createElement('span')
  cover.className = 'songArt'
  cover.append(art)
  const src =
    artwork(t.id) ||
    (t.provider === 'am' ? (validArtwork(t.artwork) ? t.artwork : appleArt.get(t.id)) : undefined)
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
function renderList() {
  $('queueCount').textContent = '已点 ' + state.queue.length
  $('queueCount').hidden = !state.queue.length
  const root = $('songs')
  if (!root || (!guest && !$('panel').open)) return
  const query = $('search')?.value.trim() || ''
  const entries = findSongs ? findSongs(state, state.ready ?? state.tracks.length > 0) : state[view]
  root.replaceChildren()

  if (!entries.length) {
    root.innerHTML =
      '<div class="empty">' +
      {
        library: query
          ? '未找到匹配歌曲，请尝试其他关键词'
          : channel || !guest
            ? state.ready
              ? '暂无曲目，请搜索或检查音乐来源'
              : '正在加载曲库…'
            : '连接大屏后可查看曲库',
        recommend: channel ? '当前来源暂无推荐 MV' : '连接大屏后可查看推荐',
        queue: '待播列表为空',
        history: '暂无已唱歌曲',
      }[view] +
      '</div>'
    if (view === 'queue') {
      const more = document.createElement('button')
      more.dataset.action = 'library'
      more.className = 'secondary'
      more.textContent = '搜索歌曲'
      more.onclick = () => show('library')
      root.firstChild.append(document.createElement('br'), more)
    }
    return
  }
  for (const item of entries) {
    const row = document.createElement('div')
    row.className = 'row'
    const t = findSongs ? item : song(item.id)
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
    const queued = state.queue.some((s) => s.id === item.id)
    row.prepend(songArt(t))
    row.classList.toggle('singing', current && view === 'library')
    if (t.provider === 'jm') {
      const details = document.createElement('a')
      details.href = 'https://www.jamendo.com/track/' + t.id.slice(3)
      details.rel = 'noopener noreferrer'
      details.target = '_blank'
      details.textContent = '查看许可 ↗'
      meta.append(details)
    }
    const source =
      { yt: 'YouTube MV', qq: 'QQ 音乐 MV', jm: 'Jamendo', am: 'Apple Music' }[t.provider] ||
      (t.lyrics ? '同步歌词' : '无歌词')
    const line = [
      t.edition,
      source.startsWith(t.artist) ? null : t.artist,
      source,
      t.source,
      t.definition === 'hd' ? '高清' : null,
      current ? '正在播放' : queued ? '已点' : null,
    ]
    meta.querySelector('small').textContent = findSongs
      ? line.filter(Boolean).join(' · ')
      : '来自 ' + item.name
    function action(key, label, op, id) {
      const b = document.createElement('button')
      b.dataset.action = op
      icon(b, key, label)
      b.onclick = () => {
        if (op === 'add' && !channel) return toast('请先连接大屏')
        const submit = () =>
          send(
            op,
            id,
            op === 'add' && t.provider ? t.label || t.title : undefined,
            op === 'add' && t.provider === 'am'
              ? validArtwork(t.artwork)
                ? t.artwork
                : appleArt.get(t.id)
              : undefined
          )
        if (op === 'add' && !nickname) return editName(submit)
        submit()
      }
      return b
    }
    if (view === 'queue') {
      const actions = document.createElement('div')
      actions.className = 'queueActions'
      const available = presentation.queueActions(
        item === state.queue[0],
        admin || state.sharedControls,
        admin || state.sharedControls || item.peer === myId
      )
      for (const [key, label, op] of available) actions.append(action(key, label, op, item.seq))
      if (actions.childElementCount) row.append(actions)
    } else {
      const b = action(current || queued ? 'Check' : 'Plus', '点歌 ' + t.title, 'add', t.id)
      if (t.provider)
        b.setAttribute('aria-label', '点歌 ' + t.title + ' · ' + t.artist + ' · ' + source)
      row.append(b)
      b.className = 'add'
      b.disabled = current || queued || !!(t.provider && !enabled.includes(t.provider))
    }
    root.append(row)
  }
}
const fmt = (sec) =>
  [Math.floor(sec / 60), Math.floor(sec % 60)].map((n) => String(n).padStart(2, '0')).join(':')
function renderPhoneTime({ elapsed, duration }) {
  const visible = Number.isFinite(elapsed)
  const total = Number.isFinite(duration) && duration > 0
  $('phoneTime').hidden = !visible
  $('phoneElapsed').textContent = visible ? fmt(elapsed) : ''
  $('phoneDuration').textContent = total ? fmt(duration) : ''
  const bar = $('phoneProgress')
  bar.hidden = !total
  bar.max = total ? duration : 1
  bar.value = visible && total ? Math.min(elapsed, duration) : 0
}
function range(el, value) {
  el.value = value
  el.style.setProperty('--percent', (100 * el.value) / el.max + '%')
}
let stageSheet, stageIndex
function showNearbyLyrics(rows, sheet, index) {
  if (sheet === stageSheet && index === stageIndex) return
  stageSheet = sheet
  stageIndex = index
  for (const direction of [-1, 1]) {
    const lines = []
    for (let i = index + direction; rows[i] && lines.length < 5; i += direction) {
      if (!rows[i].text) continue
      const span = document.createElement('span')
      span.textContent = rows[i].text
      lines.push(span)
    }
    if (direction < 0) lines.reverse()
    $(direction < 0 ? 'before' : 'after').replaceChildren(...lines)
  }
}
function tick(force = false) {
  const { current } = state
  if (current && !track) return
  const pos = current ? position() : 0
  const duration = video
    ? video.duration
    : applePlayer
      ? applePlayer.duration
      : Number.isFinite(audio.duration)
        ? audio.duration
        : track?.duration || 0
  const timed =
    current &&
    !homePage.isConnected &&
    (video ? video.timed : applePlayer ? applePlayer.timed : !!bufferUrl)
  $('first').hidden = !!current
  const rows = track?.rows?.length
    ? track.rows
    : timed && !leaving && session?.data.lrclib !== false
      ? captions.read(track, duration)
      : []
  const offset = manualOffset
  const lyricPosition = lyricSeconds(pos)
  const lyricTime = lyricSeconds(lyricPosition + offset)
  const sheet = sheets.update(current ? rows : [])
  const line = current
    ? presentation.lines(rows, lyricTime, track.title)
    : ['', '等待点歌', '请用手机扫码或打开邀请链接']
  const lineIndex = sheet ? rows.findLastIndex((row) => row.at <= lyricTime) : undefined
  const lyricStage = track?.provider === 'am' && !homePage.isConnected
  document.body.classList.toggle('theater', !!video || lyricStage)
  const headline = current ? (lyricStage ? line[1] : track.title) : '等待点歌'
  if ($('line').textContent !== headline) {
    $('line').textContent = headline
    $('line').classList.toggle('long', headline.length > 16)
  }
  if (lyricStage && sheet) showNearbyLyrics(rows, sheet, lineIndex)
  else {
    stageSheet = undefined
    $('before').textContent = current ? track.artist : ''
    $('after').textContent = current
      ? lyricStage
        ? line[2]
        : '来自 ' + current.name
      : '请用手机扫码或打开邀请链接'
  }
  $('title').textContent = track?.title || ''
  $('artist').textContent = current ? track.artist + ' · 来自 ' + current.name : ''
  $('elapsed').textContent = fmt(pos)
  $('duration').textContent = fmt(duration)
  $('seek').max = duration || 1
  if (!scrubbing) range($('seek'), pos)
  if ($('localPlay')) $('localPlay').textContent = paused() ? '继续' : '暂停'
  if (video || (applePlayer && !applePlayer.error) || !paused() || !current) $('hint').hidden = true
  else if (applePlayer?.error) {
    $('hint').textContent = applePlayer.error
    $('hint').hidden = false
  } else if ($('hint').hidden) {
    $('hint').textContent = '已暂停 · 点击继续'
    $('hint').hidden = false
  }
  const msg = {
    type: 'tick',
    elapsed: timed ? Math.floor(pos) : undefined,
    duration: timed && duration > 0 ? Math.ceil(duration) : undefined,
    title: current ? track.title + ' · 来自 ' + current.name : '请选择歌曲',
    platform: { yt: 'YouTube', qq: 'QQ 音乐', am: 'Apple Music' }[track?.provider],
    sheet,
    position: sheet && timed ? lyricPosition : undefined,
    offset,
    timingVersion: sheet ? timingVersion : undefined,
    lineIndex,
    lines: sheet ? line : null,
    browsing: homePage.isConnected,
    lyric: homePage.isConnected
      ? '播放已暂停，仍可点歌'
      : rows.length && current
        ? line[1]
        : (video?.notice ?? applePlayer?.notice ?? (current ? line[1] : '点「＋」加入歌单')),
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
  applePlayer?.volume(audio.volume)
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
  clearReaction()
  sheets.update([])
  captions.clear()
  playAttempt++
  video?.destroy()
  video = null
  applePlayer?.destroy()
  applePlayer = null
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
    $('hint').textContent = '其他标签页正在播放。请先关闭播放页，再点击继续。'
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
    if (track.provider === 'am') {
      if (applePlayer) return applePlayer.play()
      if (!apple.authorized && hasApple && apple.remembered) await apple.restore()
      if (attempt !== playAttempt) return
      if (!apple.authorized) {
        $('hint').textContent = '请先在房间设置中登录 Apple Music'
        $('hint').hidden = false
        return
      }
      const seq = state.current.seq
      $('hint').textContent = '正在加载 Apple Music…'
      $('hint').hidden = false
      const player = await apple.playTrack(
        track,
        pendingSeek,
        audio.volume,
        () => tick(),
        () => {
          if (state.current?.seq === seq) send('finished', seq)
        },
        (message) => {
          if (state.current?.seq !== seq) return
          toast(message)
          $('hint').textContent = message
          $('hint').hidden = false
          tick(true)
        }
      )
      if (attempt !== playAttempt) {
        player.destroy()
        return
      }
      applePlayer = player
      pendingSeek = 0
      $('hint').hidden = true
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
      // A settled download must not keep blocking idle updates on pause.
      loading = null
      download = null
      bufferUrl = track.provider === 'jm' ? source : URL.createObjectURL(source)
      audio.src = bufferUrl
      audio.currentTime = pendingSeek
      pendingSeek = 0
    }
    await audio.play()
    if (attempt === playAttempt) $('hint').hidden = true
  } catch (e) {
    if (attempt === playAttempt && e.name === 'NotAllowedError') {
      $('hint').textContent = '点击开启声音'
      $('hint').hidden = false
    } else if (attempt === playAttempt && track.provider === 'jm') {
      toast('Jamendo 曲目不可用，已跳过')
      send('finished', state.current.seq)
    } else if (attempt === playAttempt && track.provider === 'am') {
      const message = e?.message || 'Apple Music 播放失败，请检查订阅状态或重试'
      toast(message)
      $('hint').textContent = message
      $('hint').hidden = false
      tick(true)
    } else if (attempt === playAttempt && !bufferUrl) {
      loading = null
      $('hint').textContent = '歌曲加载失败，检查网络后点击重试'
      $('hint').hidden = false
    }
  }
}
function run(op) {
  if (!track || homePage.isConnected) return
  if (!state.current) return
  if (video) {
    if (op === 'restart') video.restart()
    else if (op === 'pause' || (op === 'play' && !video.paused)) video.pause()
    else video.play()
    return
  }
  if (applePlayer) {
    if (op === 'restart') applePlayer.restart()
    else if (op === 'pause' || (op === 'play' && !applePlayer.paused)) applePlayer.pause()
    else applePlayer.play()
    return
  }
  if (op === 'pause') {
    playAttempt++
    download?.abort()
    loading = null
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
    toast('播放失败，已跳过')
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
  if (applePlayer) {
    applePlayer.seek(Number(e.target.value))
    return
  }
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
$('screenMode').onclick = toggleFullscreen
updateFullscreen()
function updateFullscreen() {
  const full = !!document.fullscreenElement
  icon($('screenMode'), full ? 'Minimize' : 'Maximize', full ? '退出全屏' : '全屏')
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
          '<div class="bar"><span>音量</span><input type="range" id="volume" min="0" max="1" step=".01" aria-label="音量"></div>' +
          (state.current
            ? '<div class="actions"><button id="localRestart">重唱</button><button id="localPlay">暂停</button><button id="localSkip">切歌</button></div>'
            : '') +
          '<label class="bar"><span>LRCLIB 同步歌词</span><input type="checkbox" id="lrclib"></label>' +
          '<p class="help">使用歌名和歌手查询歌词。匹配后可在手机「歌词」页查看和校准。</p>' +
          '<div class="bar lyricSize"><span>大屏歌词字号</span>' +
          '<div role="group" aria-label="大屏歌词字号">' +
          '<button id="smallerLyrics" aria-label="减小歌词字号">A−</button>' +
          '<output id="lyricSize" aria-label="当前字号"></output>' +
          '<button id="largerLyrics" aria-label="增大歌词字号">A+</button></div></div>' +
          '<details id="platforms"><summary>音乐来源</summary><p class="help">优先显示高清 MV。关闭来源不影响已点歌曲。</p>' +
          '<label class="bar">QQ 音乐 MV<input type="checkbox" id="sourceQQ" value="qq"></label>' +
          '<label class="bar">YouTube<input type="checkbox" id="sourceYT" value="yt"></label>' +
          '<label hidden class="bar">Jamendo<input type="checkbox" id="sourceJM" value="jm"></label>' +
          '<label hidden class="bar">Apple Music<input type="checkbox" id="sourceAM" value="am"></label>' +
          '<label hidden id="appleLangRow" class="bar"><span>Apple Music 语言</span><select id="appleLang" aria-label="Apple Music 语言">' +
          '<option value="zh-Hans-CN">简体中文</option>' +
          '<option value="zh-Hant-TW">繁體中文</option>' +
          '<option value="en-US">English</option>' +
          '<option value="ja-JP">日本語</option>' +
          '<option value="ko-KR">한국어</option>' +
          '</select></label>' +
          '<p id="appleStatus" hidden role="status" class="help"></p>' +
          '<div id="appleActions" hidden class="actions"><button id="appleLogin" class="secondary">登录 Apple Music</button><button id="appleLogout" class="secondary" hidden>退出 Apple Music</button></div>' +
          '<p class="help">仅使用自有或已获授权的音乐。</p></details>' +
          '<label class="bar"><span>允许所有人控歌</span><input type="checkbox" id="shared"></label>' +
          '<p id="permissionHint" class="help"></p>' +
          '<label class="bar"><span>允许新成员加入</span><input type="checkbox" id="allowNew"></label>' +
          '<p class="help" id="networkHint"></p>' +
          '<h3>房间成员 · ' +
          peers.size +
          ' 人在线</h3><p class="help">管理员可控歌、删除待播歌曲和移除普通成员。断线后权限失效。</p>' +
          '<div class="actions"><button id="manage">管理成员</button></div>' +
          '<h3>管理房间</h3>' +
          '<div class="actions"><button id="end">解散房间</button></div>',
        () => {
          if ($('panel').contains($('timeline')))
            document.querySelector('footer').prepend($('timeline'))
        }
      )
      if (track?.provider === 'am') $('volume').parentElement.after($('timeline'))
      $('smallerLyrics').onclick = () => stepLyricSize(-1)
      $('largerLyrics').onclick = () => stepLyricSize(1)
      applyLyricSize()
      $('lrclib').checked = session.data.lrclib !== false
      $('lrclib').onchange = () => {
        session.data.lrclib = $('lrclib').checked
        session.save()
        captions.clear()
        tick(true)
      }
      $('backHome').onclick = browseHome
      updateFullscreen()
      const panel = $('platforms')
      const sourceAM = panel.querySelector('#sourceAM')
      const appleLangRow = $('appleLangRow')
      const appleLang = $('appleLang')
      const appleStatus = $('appleStatus')
      const appleActions = $('appleActions')
      const appleLogin = $('appleLogin')
      const appleLogout = $('appleLogout')
      let appleError = ''
      appleLang.value = appleLangOptions.includes(session.data.appleLang)
        ? session.data.appleLang
        : 'zh-Hans-CN'
      appleLang.onchange = () => {
        if (!appleLangOptions.includes(appleLang.value)) return
        session.data.appleLang = appleLang.value
        session.touch()
        stopSearches()
        broadcast({ type: 'sources', enabled })
      }
      function syncAppleUI() {
        const visible = hasApple || apple.authorized
        sourceAM.parentElement.hidden = !visible
        appleLangRow.hidden = !visible
        appleStatus.hidden = !visible
        appleActions.hidden = !visible
        if (!visible) return
        const authed = apple.authorized
        sourceAM.disabled = !authed
        sourceAM.checked = authed && enabled.includes('am')
        appleLogin.hidden = authed
        appleLogin.disabled = apple.busy
        appleLogout.hidden = !authed
        appleLogout.disabled = apple.busy
        appleStatus.textContent =
          appleError ||
          (apple.busy
            ? '正在连接 Apple Music…'
            : authed
              ? '已登录 Apple Music（' +
                apple.storefront.toUpperCase() +
                '），手机可搜歌点播，歌词自动同步。'
              : '需房主登录已订阅的 Apple Music 账号，仅在本机播放完整歌曲，手机无需登录。')
      }
      function updateSources() {
        stopSearches()
        enabled = Array.from(panel.querySelectorAll('input:checked'), (el) => el.value).filter(
          (p) => p !== 'am' || apple.authorized
        )
        if (apple.authorized) session.data.appleOff = !enabled.includes('am')
        session.data.enabled = enabled.filter((p) => p !== 'am')
        session.touch()
        broadcast({ type: 'sources', enabled })
      }
      appleLogin.onclick = async () => {
        appleError = ''
        appleLogin.disabled = true
        appleStatus.textContent = '正在连接 Apple Music…'
        try {
          await apple.connect()
          delete session.data.appleOff
          if (!enabled.includes('am')) enabled = [...enabled, 'am']
          session.touch()
          broadcast({ type: 'sources', enabled })
          toast('已登录 Apple Music')
          if (track?.provider === 'am' && !applePlayer) start()
        } catch (err) {
          appleError = err?.message || 'Apple Music 登录失败，请重试。'
        } finally {
          if (appleStatus.isConnected) syncAppleUI()
        }
      }
      appleLogout.onclick = async () => {
        appleError = ''
        appleLogout.disabled = true
        await apple.disconnect()
        delete session.data.appleOff
        enabled = enabled.filter((p) => p !== 'am')
        if (applePlayer) {
          applePlayer.destroy()
          applePlayer = null
          $('hint').textContent = '已退出 Apple Music，请切歌或重新登录'
          $('hint').hidden = false
          tick(true)
        }
        session.touch()
        broadcast({ type: 'sources', enabled })
        toast('已退出 Apple Music')
        if (appleStatus.isConnected) syncAppleUI()
      }
      if (hasJamendo) panel.querySelector('#sourceJM').parentElement.hidden = false
      syncAppleUI()
      restoreApple(() => {
        if (appleStatus.isConnected) syncAppleUI()
      })
      panel.ontoggle = () => {
        if (panel.open)
          lookup('sources')
            .then((info) => {
              hasJamendo = !!info.jamendo
              hasApple = !!info.apple
              if (hasJamendo) panel.querySelector('#sourceJM').parentElement.hidden = false
              syncAppleUI()
              restoreApple(() => {
                if (appleStatus.isConnected) syncAppleUI()
              })
            })
            .catch(() => {})
      }
      for (const input of panel.querySelectorAll('input')) {
        input.checked = enabled.includes(input.value) && (input.value !== 'am' || apple.authorized)
        input.onchange = updateSources
      }
      const allowNew = $('allowNew')
      function showNetwork() {
        allowNew.checked = !session.data.locked
        $('networkHint').textContent = session.data.locked
          ? '重新开放时将生成新邀请。'
          : '关闭后已连接的成员仍可点歌。'
      }
      showNetwork()
      allowNew.onchange = () => {
        admission.configure(!allowNew.checked)
        showNetwork()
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
          ? '所有成员可调整顺序、删除任意待播歌曲及控制播放。'
          : '仅房主和管理员可控歌。成员仍可点歌和删除自己的待播歌曲。'
      }
      explain()
      shared.onchange = () => {
        explain()
        send('share', null, shared.checked)
      }
      tick()
      $('manage').onclick = () => openMembers((id) => kick(id), setManager)
      $('end').onclick = () => {
        modal(
          '解散房间 ' + roomNumber + '？',
          '<p class="help">将停止播放、断开所有手机并删除本机房间记录和歌单。</p>' +
            '<div class="actions"><button id="cancelEnd">取消</button><button class="primary" id="returnHome">解散并返回首页</button></div>'
        )
        $('cancelEnd').onclick = close
        $('returnHome').onclick = () => endRoom()
      }
    }
export function launch() {
  if (guest) {
    // A simultaneous host update can briefly take the invitation offline.
    const resumingUpdate = history.state?.roomUpdate === true
    enterStage()
    return phone(resumingUpdate)
  }
  let opening = false
  function create() {
    if (worker || opening) return
    opening = true
    claimHost(
      () => {
        const saved = navigator.locks ? remembered() : null
        host(saved)
      },
      () => {
        opening = false
        const t = homeCopy[pageLang()]
        history.replaceState(null, '', t.path)
        if ($('home').hidden) {
          $('home').hidden = false
          home(create)
        }
        $('createRoom').textContent = t.busyButton
        $('homeHint').textContent = t.busyHint
      }
    )
  }
  create()
}
export function canAutoUpdate(reload) {
  if (guest) {
    if (!channel || !state.ready) return false
    if (!reload) return true
    // A new document needs a usable invitation and drops administrator rights.
    return (
      !!shareUrl &&
      !admin &&
      !document.activeElement.matches('input, textarea') &&
      !$('search')?.value &&
      !document.querySelector('#lineMarker:not([hidden])')
    )
  }
  if (!reload)
    return (
      homePage.isConnected ||
      (worker && state.ready && (!state.current || (paused() && !loading && !claiming)))
    )
  // A pause is still a live session. Avoid interrupting playback or locking
  // connected phones out when the host returns.
  return (
    worker &&
    state.ready &&
    !state.current &&
    !state.queue.length &&
    !leaving &&
    !loading &&
    !claiming &&
    remembered()?.token === session.data.token &&
    !(session.data.locked && peers.size) &&
    ![...members.values()].some((m) => m.admin)
  )
}

export async function prepareReload(automatic) {
  if (!guest) {
    if (!admission) return true
    await admission.stop(true)
    if (!checkExpiry()) return false
    // An existing guest can still queue a song during the close handshake.
    if (
      automatic &&
      (!navigator.onLine || document.hidden || $('panel').open || !canAutoUpdate(true))
    ) {
      admission.resume()
      return false
    }
    savePlayback()
    return true
  }
  if (channel && !shareUrl) {
    toast('房间已暂停加入，恢复加入后可更新')
    return false
  }
  if (channel) history.replaceState({ roomUpdate: true }, '', location.href)
  return true
}

export function upgrade(next) {
  const previous = presentation
  const scroll = window.scrollY
  function apply(module) {
    install(module)
    if (guest) {
      findSongs?.refresh?.()
      renderList()
    } else if (worker) tick()
    window.scrollTo(0, scroll)
  }
  try {
    apply(next)
  } catch (error) {
    apply(previous)
    throw error
  }
}
