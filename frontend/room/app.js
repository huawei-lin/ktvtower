import { authorizeHost, hostCheckEnabled } from './host-access.js'
import { roomSettings } from './settings.js'
import { createOnboarding } from './onboarding.js'
import { tr, label, setLanguage, bindTemplate, attribute } from './language.js'
import {
  progressSubscription,
  publishPlayback,
  watchProgress,
  queuePublisher,
} from './playback-sync.js'
import {
  range,
  renderControls,
  expandControls,
  renderPhoneTime,
  renderPhonePlayback,
  renderPhoneNext,
  renderStage,
  renderTimeline,
  renderHint,
} from './playback-view.js'
import { commandGate } from './frequency.js'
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
import { invitations, shareInvitation } from './invitation.js'
import { quickJoin, validInvitation, checkRoom } from './quick.js'
import { landscape } from '../landscape.js'
import { catalog } from './catalog.js'
import { appleCover, renderSongs, songArt } from './song-list.js'
import { media, providers, validArtwork, videoProviders } from '../../shared/media.js'
import { displayName } from '../../shared/name.js'
import { searchFor, stopSearches } from './online.js'
import { openMembers, updateMembers } from './members.js'
import { recommendations } from './recommendations.js'
import { picker, lookup } from './picker.js'
import { createDanmaku } from './danmaku.js'
import { danmakuInput } from './danmaku-input.js'
import { reactionButtons, reactions } from './reactions.js'
import { createApple } from './apple.js'
import { createSpotify } from './spotify.js'
import { createVideo } from './video.js'
import { presentation, install } from './live.js'
import { reportEvent } from './telemetry.js'
import { clearYouTubeKey, loadYouTubeKey, saveYouTubeKey } from './youtube.js'

function paint() {
  const land = $('land')
  land.width = Math.min(2400, Math.round(innerWidth * devicePixelRatio))
  land.height = Math.round((land.width * innerHeight) / innerWidth)
  landscape(land)
}
const homePage = $('home')
let stageReady = false
function applyLanguage(language) {
  if (language !== 'zh' && language !== 'en') return
  const changed = setLanguage(language)
  const copy = homeCopy[language]
  $('update').querySelector('span').textContent = copy.updateReady
  $('upgrade').textContent = copy.reload
  $('upgrade').title = copy.reloadTitle
  document.title =
    'KTV Tower · ' + (roomNumber ? tr('房间 {0}', roomNumber) : tr(guest ? '点歌台' : '房间大屏'))
  if (!changed) return
  if (guest) {
    renderList()
    renderPhoneLyrics()
    if (playback.type === 'tick')
      renderPhonePlayback(playback, state.current, admin || state.sharedControls)
  } else updateFullscreen()
}
function enterStage() {
  history.replaceState(null, '', guest ? routes.remote + location.hash : routes.screen)
  homePage.remove()
  if (!stageReady) {
    bindTemplate(document.body)
    stageReady = true
  }
  applyLanguage(guest ? 'zh' : session.data.language)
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
  document.body.removeAttribute('lang')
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
let enabled = providers.filter((p) => p !== 'am' && p !== 'sp'),
  hasJamendo = false,
  hasApple = false,
  hasSpotify = false
const apple = createApple()
const spotify = createSpotify()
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
  onboarding,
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
const comments = createDanmaku(() => audio.volume)
// Only the host decides which interactions apply to the current playback.
function interactionMode() {
  if (!state.current || homePage.isConnected) return
  if (track?.provider === 'yt') return 'youtube'
  if (track?.provider === 'am' && applePlayer && !applePlayer.error && apple.authorized)
    return session.data.interactions === false ? 'off' : 'open'
  if (track?.provider === 'sp' && spotifyPlayer && !spotifyPlayer.error && spotify.authorized)
    return session.data.interactions === false ? 'off' : 'open'
}
function canInteract(seq) {
  return seq === state.current?.seq && interactionMode() === 'open'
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
  notify('已移除成员，二维码不变')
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
  const allow = commandGate((message) => peer.send({ type: 'notice', message }))
  function leave() {
    if (peers.get(id) !== peer) return
    search.cancel()
    peers.delete(id)
    admission.release(peer)
    comments.leave(member)
    members.delete(id)
    worker.postMessage({ type: 'leave', peer: id })
    publishMembers()
  }
  const member = { id, ticket: random(24), admin: false, number: ++memberNumber, name: '', leave }
  const welcome = () =>
    peer.send({
      type: 'welcome',
      language: session.data.language,
      progressSubscriptions: 2,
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
  return {
    message(cmd) {
      if (peers.get(id) !== peer || !cmd || !checkExpiry() || !allow(cmd)) return
      if (cmd.op === 'watchProgress') return watchProgress(member, cmd.value, peer, playback)
      if (cmd.op === 'comment') {
        if (!Number.isSafeInteger(cmd.request)) return
        const reply = (status) => peer.send({ type: 'commentResult', request: cmd.request, status })
        if (!canInteract(cmd.id) || !comments.send(member, cmd.value, reply))
          return reply('rejected')
        session.touch()
        return
      }
      if (cmd.op === 'react') {
        if (!member.name || !canInteract(cmd.id)) return
        const accepted = comments.reaction(member, cmd.value)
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
          (p) =>
            (p !== 'jm' || hasJamendo) &&
            (p !== 'am' || apple.authorized) &&
            (p !== 'sp' || spotify.authorized)
        )
        const lang = appleLangOptions.includes(session?.data.appleLang)
          ? session.data.appleLang
          : 'zh-Hans-CN'
        return search.run(
          cmd,
          active,
          apple.authorized ? apple.storefront : undefined,
          lang,
          spotify.authorized ? (q, sig) => spotify.search(q, sig) : null
        )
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
let video, applePlayer, spotifyPlayer
let reportedAudioSeq = -1
const captions = synchronizedLyrics(() => {
  if (!leaving) tick(true)
}, reportEvent)
const paused = () => video?.paused ?? applePlayer?.paused ?? spotifyPlayer?.paused ?? audio.paused
const position = () =>
  video?.position ??
  applePlayer?.position ??
  spotifyPlayer?.position ??
  (bufferUrl ? audio.currentTime || 0 : pendingSeek)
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
function restoreSpotify(onDone) {
  if (!hasSpotify || !spotify.remembered || spotify.authorized) return
  spotify
    .restore()
    .then((restored) => {
      if (!restored || leaving) return
      if (session?.data.spotifyOff !== true && !enabled.includes('sp')) {
        enabled = [...enabled, 'sp']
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
function host(saved, token) {
  session = hostSession(saved, token)
  if (!['en', 'zh'].includes(session.data.language)) {
    session.data.language = pageLang()
    session.save()
  }
  reportEvent(saved ? 'room_resume' : 'room_create')
  reportEvent(session.data.language === 'en' ? 'lang_en' : 'lang_zh')
  roomNumber = session.data.number
  if (!lyricSizes.includes(session.data.lyricSize)) session.data.lyricSize = 100
  applyLyricSize()
  lookup('sources')
    .then((info) => {
      hasJamendo = !!info.jamendo
      hasApple = !!info.apple
      hasSpotify = !!info.spotify
      restoreApple()
      restoreSpotify()
    })
    .catch(() => {})
  if (Array.isArray(session.data.enabled)) {
    enabled = providers.filter((p) => p !== 'am' && p !== 'sp' && session.data.enabled.includes(p))
    // Discard retired providers without re-enabling sources the host turned off.
    session.data.enabled = [...enabled]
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
      spotifyPlayer?.destroy()
      spotifyPlayer = null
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
  $('roomNumber').hidden = false
  for (const id of ['roomNumber', 'pinRoom']) label($(id), '房间 {0}', roomNumber)
  worker = new Worker(URL.createObjectURL(new Blob([ROOM_WORKER], { type: 'text/javascript' })))
  const publishQueue = queuePublisher()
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
      label($('presence'), state.count ? '{0} 人在线' : '', state.count)
      const next = state.queue[0]
      const shortTitle = (entry) => song(entry.id).title.split(' · ')[0]
      $('mvTitle').textContent = state.current ? shortTitle(state.current) : ''
      $('mvSinger').textContent = state.current?.name || ''
      if (next) $('mvNext').textContent = shortTitle(next)
      else label($('mvNext'), '暂无待播')
      label(
        $('ahead'),
        next ? '下一首 · 来自 {0}' : state.current ? '下一首' : '等待点歌',
        next?.name
      )
      if (next) $('upNext').textContent = song(next.id).title
      else label($('upNext'), state.current ? '暂无待播歌曲' : '用手机扫码选歌')
      document.body.classList.toggle('performing', !!state.current)
      onboarding?.sync({ members: state.count, playing: !!state.current })
      publishQueue(peers, state, changed ? null : playback)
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
      tick(changed)
    }
  }
  loadCatalog()
  admission = invitations(register, session, (url) => broadcast({ type: 'invitation', url }))
  onboarding = createOnboarding({
    onCopy: () => admission?.copy(),
    onSettings: () => $('settings').click(),
    onFullscreen: toggleFullscreen,
    hasCurrent: () => !!state.current,
  })
  onboarding.sync({
    members: peers.size,
    playing: !!state.current,
    restored: Boolean(restoring?.current || restoring?.queue?.length || restoring?.history?.length),
  })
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

const progress = progressSubscription()
function progressMode() {
  if (document.hidden) return 'off'
  if (!$('playbackCard').hidden) return 'card'
  return view === 'lyrics' ? 'lines' : 'off'
}
function syncProgress() {
  progress.update(progressMode())
}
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
  label($('presence'), '未连接')
  $('mobile').hidden = false
  $('nickname').hidden = false
  $('nickname').querySelector('span').textContent = nickname
  attribute($('nickname'), 'title', '修改昵称')
  attribute($('nickname'), 'aria-label', nickname ? '修改昵称 · {0}' : '填写昵称', nickname)
  const tabs = document.querySelector('#mobile .tabs')
  const card = $('playbackCard')
  const now = $('nowPlaying')
  const composer = danmakuInput(
    (value, request) =>
      nickname &&
      state.current &&
      playback.interaction === 'open' &&
      channel?.send({ op: 'comment', id: state.current.seq, value, request })
  )
  reactionButtons($('reactions'), (kind) => {
    if (playback.interaction !== 'open' || composer.insert(reactions[kind][0])) return false
    if (!channel || !state.current || playback.browsing) return false
    if (!nickname) return toast('请先填写昵称')
    send('react', state.current.seq, kind)
    return true
  })
  const hero = card.querySelector('.phoneHero')
  function refreshCover() {
    hero.querySelector('.songArt')?.remove()
    if (!card.hidden && state.current) hero.prepend(songArt(song(state.current.id), appleArt))
  }
  now.onclick = () => {
    if (!channel || $('panel').open) return
    expandControls(false)
    modal('当前播放', '', () => {
      card.hidden = true
      $('mobile').prepend(card)
      now.setAttribute('aria-expanded', 'false')
      syncProgress()
    })
    $('body').append(card)
    card.hidden = false
    refreshCover()
    now.setAttribute('aria-expanded', 'true')
    syncProgress()
  }
  function controls(connected) {
    card.hidden = connected
    tabs.hidden = $('nickname').hidden = $('phoneList').hidden = !connected
    $('phoneShare').hidden = !connected
    $('phoneShare').disabled = !connected || !shareUrl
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
    },
    () =>
      progressMode() !== 'off' &&
      !playback.browsing &&
      !playback.paused &&
      Number.isFinite(playback.elapsed)
  )
  document.addEventListener('visibilitychange', syncProgress)
  function retry(action) {
    if (!joined || ended || document.hidden || !navigator.onLine || retries >= retryLimit) return
    retryTimer = setTimeout(action, Math.min(12000, 800 * 2 ** retries++))
  }
  async function check(result, retrying = false) {
    if (ended || channel || checking || joining) return
    clearTimeout(retryTimer)
    checking = true
    controls(false)
    label($('presence'), '未连接')
    label($('mobileSong'), '正在检查房间…')
    $('mobileLine').textContent = ''
    label($('nowLabel'), '手机点歌台')
    result ||= await checkRoom(sharedCode).catch(() => 'unknown')
    checking = false
    if (ended || channel) return
    $('phoneHome').hidden = false
    label($('retry'), '重新连接')
    if (result === 'full' || result === 'limited') {
      const full = result === 'full'
      label($('mobileSong'), full ? tr('房间已满 · {0} / {0}', phoneLimit) : '加入过于频繁')
      label($('mobileLine'), full ? '有人离开后，可用原邀请重试。' : '请稍后重试。')
      label($('retry'), '重新加入')
      $('retry').hidden = false
    } else if (result === 'available') {
      if (retrying && joined && !document.hidden) return join()
      label($('mobileSong'), joined ? '连接已断开' : '无法连接大屏')
      label($('mobileLine'), '房间仍开放，请重新连接。')
      $('retry').hidden = false
      if (joined && retries < retryLimit) label($('mobileLine'), '正在重新连接…')
      retry(join)
    } else if (result === 'unknown') {
      label($('mobileSong'), '暂时无法确认房间状态')
      label($('mobileLine'), '请检查网络后重试。')
      $('checkRoom').hidden = false
      retry(() => check(undefined, true))
    } else {
      label(
        $('mobileSong'),
        result === 'invalid'
          ? '邀请链接已失效'
          : joined
            ? '大屏已离线或邀请已失效'
            : '房间不存在或邀请已失效'
      )
      label($('mobileLine'), '请扫描大屏上的最新二维码。')
      if (joined && result === 'missing') {
        if (retries < retryLimit && navigator.onLine) {
          label($('mobileSong'), '正在等待大屏恢复连接…')
          label($('mobileLine'), '大屏恢复后将自动重连。')
        }
        $('checkRoom').hidden = false
        retry(() => check(undefined, true))
      } else memory.clear()
    }
  }
  attribute($('online'), 'title', '连接状态')
  $('nickname').onclick = () => editName()
  $('phoneShare').onclick = () => shareInvitation(() => shareUrl)
  for (const [key, page] of Object.entries(phoneTabs)) {
    $(key).onclick = () => show(page)
  }
  const toggle = $('toggleControls')
  toggle.onclick = () => {
    // Keep a second tap on the disclosure even when the sheet starts scrolling.
    const before = toggle.getBoundingClientRect().top
    expandControls($('remote').hidden)
    $('panel').scrollTop += toggle.getBoundingClientRect().top - before
  }
  $('remote').onclick = (e) => {
    const op = e.target.closest('button')?.dataset.cmd
    if (!op || !state.current || $('controlGroup').hidden || $('remote').hidden) return
    send(op === 'play' ? (playback.paused ? 'resume' : 'pause') : op, state.current.seq)
  }
  show(memory.page)
  function showResults(msg) {
    for (const row of msg.tracks || [])
      if ((row?.id?.startsWith('am:') || row?.id?.startsWith('sp:')) && validArtwork(row.artwork)) {
        appleArt.set(row.id, row.artwork)
        if (appleArt.size > 200) appleArt.delete(appleArt.keys().next().value)
      }
    return findSongs?.receive?.(msg)
  }
  function confirmName(msg) {
    if (!msg.error) {
      nickname = msg.name
      memory.remember(nickname, ticket, msg.request === 'restore')
      $('nickname').querySelector('span').textContent = nickname
      attribute($('nickname'), 'aria-label', '修改昵称 · {0}', nickname)
    }
    if (msg.request === 'restore' && msg.error) {
      memory.clear()
      editName()
      $('name').select()
      toast(msg.error)
    }
    if (pendingName?.id === msg.request) pendingName.finish(msg.error)
  }
  function updateRole(msg) {
    admin = msg.admin
    if (!admin) {
      updateMembers([])
      if ($('memberList') || $('confirmKick')) close()
    }
    if (view === 'queue' || view === 'history') show(view)
    renderControls(state.current, playback.browsing, admin || state.sharedControls)
    renderPhoneLyrics()
    toast(admin ? '已获得管理员权限' : '管理员权限已撤销')
  }
  function updateInvitation(msg) {
    const token = msg.url?.split('#r=')[1]
    const url = validInvitation(token) ? invitationUrl(token) : null
    if (url !== shareUrl && ($('phoneQR') || $('shareText')?.value)) close()
    shareUrl = url
    $('phoneShare').disabled = !url
    if (shareUrl && token !== sharedCode) {
      memory.rotate(token)
      sharedCode = token
      history.replaceState(null, '', shareUrl)
    }
  }
  function endSession(msg) {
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
  }
  function welcome(msg) {
    if (myId === msg.id) return
    progress.connect(channel, msg.progressSubscriptions)
    syncProgress()
    if (roomNumber) label($('phoneRoom'), '房间 {0}', roomNumber)
    retries = 0
    ticket = msg.ticket
    myId = msg.id
    admin = msg.admin
    label($('nickname').querySelector('span'), '填写昵称')
    attribute($('nickname'), 'aria-label', '填写昵称')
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
  function updateQueue(msg) {
    const changed = state.current?.seq !== msg.state.current?.seq
    if (changed) {
      composer.reset()
      inbox.select()
      playback = {}
    }
    state = msg.state
    if (changed) refreshCover()
    renderPhoneLyrics()
    renderControls(state.current, playback.browsing, admin || state.sharedControls)
    const next = state.queue[0]
    renderPhoneNext(next && song(next.id), next?.name)
    renderList()
  }
  const client = {
    open(peer) {
      joining = false
      joined = true
      alive()
      controls(true)
      channel = peer
      if (!myId || myId === 'host') channel.send({ op: 'hello' })
      document.body.classList.remove('offline')
      label($('presence'), '已连接')
    },
    message(msg) {
      if (ended) return
      alive()
      switch (msg.type) {
        case 'sheet':
          if (inbox.receive(msg)) renderPhoneLyrics()
          return
        case 'results':
          return showResults(msg)
        case 'nameResult':
          return confirmName(msg)
        case 'role':
          return updateRole(msg)
        case 'invitation':
          return updateInvitation(msg)
        case 'members':
          if (admin) updateMembers(msg.list)
          return
        case 'ended':
        case 'kicked':
        case 'replaced':
          return endSession(msg)
        case 'sources':
          enabled = Array.isArray(msg.enabled) ? msg.enabled : providers
          if (findSongs?.reset) findSongs.reset()
          else renderList()
          return
        case 'language':
          return applyLanguage(msg.language)
        case 'commentResult':
          return composer.ack(msg)
        case 'welcome':
          roomNumber = /^[1-9]\d{5}$/.test(msg.roomNumber) ? msg.roomNumber : ''
          applyLanguage(msg.language === 'en' ? 'en' : 'zh')
          updateInvitation(msg)
          enabled = Array.isArray(msg.enabled) ? msg.enabled : providers
          return welcome(msg)
        case 'notice':
          return toast(msg.message)
        case 'state':
          return updateQueue(msg)
        case 'tick':
          if (msg.interaction !== playback.interaction) composer.reset(msg.interaction)
          renderPhonePlayback(msg, state.current, admin || state.sharedControls)
          playback = msg
          playback.receivedAt = performance.now()
          inbox.select(msg.sheet)
          renderPhoneLyrics()
          return
      }
    },
    leave() {
      composer.reset()
      progress.disconnect()
      alive()
      close()
      controls(false)
      now.classList.remove('playing')
      hero.querySelector('.songArt')?.remove()
      updateMembers([])
      findSongs?.dispose?.()
      shareUrl = null
      channel = null
      label($('presence'), ended ? '已结束' : '已断开')
      document.body.classList.add('offline')
      renderControls(null, false, false)
      renderPhoneNext()
      label($('nowLabel'), '手机点歌台')
      state = { tracks: [], queue: [], history: [], count: 0 }
      renderPhoneTime({})
      playback = {}
      inbox.select()
      renderPhoneLyrics()
      admin = false
      myId = nickname = ''
      roomNumber = ''
      document.title = 'KTV Tower · ' + tr('手机点歌')
      $('phoneRoom').textContent = $('nickname').querySelector('span').textContent = ''
      if (ended) {
        $('body').replaceChildren()
        $('heading').textContent = $('toast').textContent = ''
        $('retry').hidden = true
        $('phoneHome').hidden = false
        findSongs = null
        $('toast').hidden = true
        label(
          $('mobileSong'),
          replaced ? '已在另一个页面连接' : kicked ? '已被房主移出房间' : '房间已结束'
        )
        label($('mobileLine'), kicked ? '如需重新加入，请联系房主。' : '扫描新码可加入其他房间。')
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
    label($('presence'), '连接中')
    label($('mobileSong'), '正在加入房间…')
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
  label($('save'), added ? '确认并点歌' : nickname ? '保存' : '开始点歌')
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
  comments.reset()
  if (leaving) return
  leaving = true
  onboarding?.reset()
  captions.clear()
  session?.end()
  history.replaceState({ ended: true }, '', homeCopy[pageLang()].path)
  if ($('returnHome')) label($('returnHome'), '正在解散…')
  stopSearches()
  admission?.stop()
  worker?.terminate()
  download?.abort()
  playAttempt++
  video?.destroy()
  applePlayer?.destroy()
  applePlayer = null
  spotifyPlayer?.destroy()
  spotifyPlayer = null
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
    tr(playback.idle || !state.current ? '暂无播放' : '暂无同步歌词'),
    '',
  ]
  lyricView.render(
    text,
    playback,
    lines,
    inbox.times,
    admin || state.sharedControls,
    inbox.language
  )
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
  syncProgress()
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
  if (page === 'recommend') {
    recommendations(area, memory, openSearch)
    return
  }
  area.innerHTML = '<div id="songs"></div>'
  if (playing) {
    $('songs').insertAdjacentHTML(
      'beforebegin',
      '<div class="queueTools"><button id="waiting">待播</button><button id="sung">已唱</button>' +
        (admin ? '<button id="phoneManage">管理成员</button>' : '') +
        '</div>'
    )
    bindTemplate(area)
    $('waiting').setAttribute('aria-pressed', String(page !== 'history'))
    $('sung').setAttribute('aria-pressed', String(page === 'history'))
    $('waiting').onclick = () => show('queue')
    $('sung').onclick = () => show('history')
    if (admin) $('phoneManage').onclick = () => openMembers((id) => send('kick', id))
  } else
    findSongs = picker(
      $('songs'),
      renderList,
      (cmd) => channel?.send(cmd),
      () => enabled,
      memory
    )
  if (query) {
    $('search').value = query
    findSongs.reset(true)
    $('onlineSearch').focus()
    return
  }
  renderList()
}
function addSong(t) {
  if (!channel) return toast('请先连接大屏')
  const submit = () =>
    send('add', t.id, t.provider ? t.label || t.title : undefined, appleCover(t, appleArt))
  if (!nickname) return editName(submit)
  submit()
}

function renderList() {
  $('queueCount').textContent = tr('已点 {0}', state.queue.length)
  $('queueCount').hidden = !state.queue.length
  const root = $('songs')
  if (!root || (!guest && !$('panel').open)) return
  const entries = findSongs ? findSongs(state, state.ready ?? state.tracks.length > 0) : state[view]
  renderSongs(root, {
    state,
    view,
    entries,
    connected: !!channel || !guest,
    control: admin || state.sharedControls,
    myId,
    enabled,
    appleArt,
    openSearch,
    send,
    addSong,
  })
}
function tick(force = false) {
  const { current } = state
  if (current && !track) return
  const pos = current ? position() : 0
  const sdk = applePlayer || spotifyPlayer
  const duration = video
    ? video.duration
    : sdk
      ? sdk.duration
      : Number.isFinite(audio.duration)
        ? audio.duration
        : track?.duration || 0
  const timed =
    current && !homePage.isConnected && (video ? video.timed : sdk ? sdk.timed : !!bufferUrl)
  if (onboarding) onboarding.sync({ members: state.count, playing: !!current })
  else $('first').hidden = !!current
  const sourceRows = track?.rows?.length
    ? track.rows
    : timed && !leaving && session?.data.lrclib !== false
      ? captions.read(track, duration)
      : []
  const offset = manualOffset
  const lyricPosition = lyricSeconds(pos)
  const lyricTime = lyricSeconds(lyricPosition + offset)
  const sheet = sheets.update(current ? sourceRows : [], track)
  const { rows, language } = sheets.display || { rows: [] }
  const line = current
    ? presentation.lines(rows, lyricTime, track.title)
    : ['', '等待点歌', '请用手机扫码或打开邀请链接']
  const lineIndex = sheet ? rows.findLastIndex((row) => row.at <= lyricTime) : undefined
  // Localize only generated interlude markers. A real lyric may have the same text.
  if (sheet && !rows[lineIndex]?.text) {
    const [marker, countdown] = line[1].split(' · ')
    line[1] = countdown ? tr(marker) + ' · ' + countdown : tr(marker)
  }
  const isPaused = paused()
  const browsing = homePage.isConnected
  if (video && playback.paused !== isPaused) wake()
  renderStage({ track, current, video: !!video, browsing, sheet, rows, line, lineIndex, language })
  renderTimeline({ track, current, pos, duration, scrubbing, paused: isPaused })
  renderHint({
    video: !!video,
    apple: !!sdk,
    error: sdk?.error,
    paused: isPaused,
    current,
  })
  const interaction = interactionMode()
  if (interaction !== playback.interaction) {
    if (interaction !== 'open') comments.reset()
    if ($('interactionSetting'))
      $('interactionSetting').hidden = !['am', 'sp'].includes(track?.provider) || !interaction
  }
  const msg = {
    type: 'tick',
    interaction,
    elapsed: timed ? Math.floor(pos) : undefined,
    duration: timed && duration > 0 ? Math.ceil(duration) : undefined,
    title: current ? track.title + ' · 来自 ' + current.name : '请选择歌曲',
    platform: { yt: 'YouTube', am: 'Apple Music', sp: 'Spotify' }[track?.provider],
    sheet,
    position: sheet && timed ? lyricPosition : undefined,
    offset,
    timingVersion: sheet ? timingVersion : undefined,
    lineIndex,
    lines: sheet ? line : null,
    browsing,
    status: !rows.length && (video?.notice || sdk?.notice) ? true : undefined,
    lyric: browsing
      ? '播放已暂停，仍可点歌'
      : rows.length && current
        ? line[1]
        : (video?.notice ?? sdk?.notice ?? (current ? line[1] : '点「＋」加入歌单')),
    paused: isPaused,
    idle: !current,
  }
  publishPlayback(peers, members, playback, msg, force)
  playback = msg
}
function setVolume(value) {
  if (!Number.isFinite(value)) return
  audio.volume = Math.max(0, Math.min(1, value))
  video?.volume(audio.volume)
  applePlayer?.volume(audio.volume)
  spotifyPlayer?.volume(audio.volume)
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
  comments.reset()
  sheets.update([])
  captions.clear()
  playAttempt++
  video?.destroy()
  video = null
  applePlayer?.destroy()
  applePlayer = null
  spotifyPlayer?.destroy()
  spotifyPlayer = null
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
    label($('hint'), '其他标签页正在播放。请先关闭播放页，再点击继续。')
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
        },
        () => reportEvent('queue_depth', state.queue.length)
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
        label($('hint'), '请先在房间设置中登录 Apple Music')
        $('hint').hidden = false
        return
      }
      const seq = state.current.seq
      label($('hint'), '正在加载 Apple Music…')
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
          label($('hint'), message)
          $('hint').hidden = false
          tick(true)
        },
        () => reportEvent('queue_depth', state.queue.length)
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
    if (track.provider === 'sp') {
      if (spotifyPlayer) return spotifyPlayer.play()
      if (!spotify.authorized && hasSpotify && spotify.remembered) await spotify.restore()
      if (attempt !== playAttempt) return
      if (!spotify.authorized) {
        label($('hint'), '请先在房间设置中登录 Spotify')
        $('hint').hidden = false
        return
      }
      const seq = state.current.seq
      label($('hint'), '正在加载 Spotify…')
      $('hint').hidden = false
      const player = await spotify.playTrack(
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
          label($('hint'), message)
          $('hint').hidden = false
          tick(true)
        },
        () => reportEvent('queue_depth', state.queue.length)
      )
      if (attempt !== playAttempt) {
        player.destroy()
        return
      }
      spotifyPlayer = player
      pendingSeek = 0
      $('hint').hidden = true
      tick(true)
      return
    }
    // The host's CDN may ignore Range headers. Buffer this short track
    // once in memory to make seeking reliable without writing files.
    if (!bufferUrl) {
      label($('hint'), '正在加载歌曲…')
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
    if (attempt === playAttempt) {
      $('hint').hidden = true
      if (state.current && state.current.seq !== reportedAudioSeq) {
        reportedAudioSeq = state.current.seq
        reportEvent(track.provider === 'jm' ? 'play_jm' : 'play_local')
        reportEvent('queue_depth', state.queue.length)
      }
    }
  } catch (e) {
    if (attempt === playAttempt && e.name === 'NotAllowedError') {
      label($('hint'), '点击开启声音')
      $('hint').hidden = false
    } else if (attempt === playAttempt && track.provider === 'jm') {
      reportEvent('err_jm_play')
      toast('Jamendo 曲目不可用，已跳过')
      send('finished', state.current.seq)
    } else if (attempt === playAttempt && track.provider === 'am') {
      const message = e?.message || 'Apple Music 播放失败，请检查订阅状态或重试'
      toast(message)
      label($('hint'), message)
      $('hint').hidden = false
      tick(true)
    } else if (attempt === playAttempt && track.provider === 'sp') {
      const message = e?.message || 'Spotify 播放失败，请检查订阅状态或重试'
      toast(message)
      label($('hint'), message)
      $('hint').hidden = false
      tick(true)
    } else if (attempt === playAttempt && !bufferUrl) {
      reportEvent('err_audio_play')
      loading = null
      label($('hint'), '歌曲加载失败，检查网络后点击重试')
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
  if (spotifyPlayer) {
    if (op === 'restart') spotifyPlayer.restart()
    else if (op === 'pause' || (op === 'play' && !spotifyPlayer.paused)) spotifyPlayer.pause()
    else spotifyPlayer.play()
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
  if (!video && audio.ended && state.current) {
    reportEvent(track?.provider === 'jm' ? 'end_jm' : 'end_local')
    send('finished', state.current.seq)
  }
}
audio.onerror = () => {
  if (state.current && audio.error && audio.currentSrc === bufferUrl) {
    reportEvent(track?.provider === 'jm' ? 'err_jm_play' : 'err_audio_play')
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
  if (!track || videoProviders.includes(track.provider)) return
  if (applePlayer) {
    applePlayer.seek(Number(e.target.value))
    return
  }
  if (spotifyPlayer) {
    spotifyPlayer.seek(Number(e.target.value))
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
  onboarding?.sync()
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
    !videoProviders.includes(track?.provider) &&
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
      modal('房间设置', roomSettings(!!state.current), () => {
        if ($('panel').contains($('timeline')))
          document.querySelector('footer').prepend($('timeline'))
      })
      onboarding?.markSettingsVisited()
      label($('heading'), '房间设置 · {0}', roomNumber)
      label($('memberCount'), '房间成员 · {0} 人在线', peers.size)
      const languages = { zh: $('roomZh'), en: $('roomEn') }
      function syncLanguage() {
        const guide = session.data.language === 'en' ? routes.guideEnglish : routes.guide
        $('musicGuide').href = guide
        $('ytKeyGuideLink').href = guide + '#youtube'
        for (const [lang, button] of Object.entries(languages))
          button.setAttribute('aria-pressed', String(lang === session.data.language))
      }
      syncLanguage()
      for (const [language, button] of Object.entries(languages))
        button.onclick = () => {
          if (session.data.language === language || !checkExpiry()) return
          session.data.language = language
          session.touch()
          applyLanguage(language)
          syncLanguage()
          syncAppleUI()
          broadcast({ type: 'language', language })
          tick()
        }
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
      const appleBlock = $('appleBlock')
      const appleRow = $('appleRow')
      const sourceAM = panel.querySelector('#sourceAM')
      const appleLangRow = $('appleLangRow')
      const appleLang = $('appleLang')
      const appleStatus = $('appleStatus')
      const appleActions = $('appleActions')
      const appleLogin = $('appleLogin')
      const appleLogout = $('appleLogout')
      const spotifyBlock = $('spotifyBlock')
      const spotifyRow = $('spotifyRow')
      const sourceSP = panel.querySelector('#sourceSP')
      const spotifyStatus = $('spotifyStatus')
      const spotifyActions = $('spotifyActions')
      const spotifyLogin = $('spotifyLogin')
      const spotifyLogout = $('spotifyLogout')
      let appleError = ''
      let spotifyError = ''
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
        const authed = visible && apple.authorized
        appleBlock.hidden = !visible
        appleRow.hidden = !visible
        appleLangRow.hidden = !authed
        appleActions.hidden = !authed
        if (!visible) return
        sourceAM.hidden = !authed
        sourceAM.disabled = !authed
        sourceAM.checked = authed && enabled.includes('am')
        appleLogin.hidden = authed
        appleLogin.disabled = apple.busy
        appleLogout.hidden = !authed
        appleLogout.disabled = apple.busy
        label(
          appleStatus,
          appleError ||
            (apple.busy
              ? '正在连接 Apple Music…'
              : authed
                ? tr(
                    '已登录 Apple Music（{0}），手机可搜歌点播，歌词自动同步。',
                    apple.storefront.toUpperCase()
                  )
                : '需房主登录已订阅账号后开启，手机无需登录。')
        )
      }
      function syncSpotifyUI() {
        const visible = hasSpotify || spotify.authorized
        const authed = visible && spotify.authorized
        spotifyBlock.hidden = !visible
        spotifyRow.hidden = !visible
        spotifyActions.hidden = !authed
        if (!visible) return
        sourceSP.hidden = !authed
        sourceSP.disabled = !authed
        sourceSP.checked = authed && enabled.includes('sp')
        spotifyLogin.hidden = authed
        spotifyLogin.disabled = spotify.busy
        spotifyLogout.hidden = !authed
        spotifyLogout.disabled = spotify.busy
        spotifyStatus.classList.toggle('ytKeySaved', authed && !spotifyError)
        label(
          spotifyStatus,
          spotifyError ||
            (spotify.busy
              ? '正在连接 Spotify…'
              : authed
                ? '已登录 Spotify，手机可搜歌点播，歌词自动同步。'
                : '需房主登录 Spotify Premium 账号后开启，手机无需登录。')
        )
      }
      function updateSources() {
        stopSearches()
        enabled = Array.from(
          panel.querySelectorAll('input[type=checkbox]:checked'),
          (el) => el.value
        ).filter((p) => (p !== 'am' || apple.authorized) && (p !== 'sp' || spotify.authorized))
        if (apple.authorized) session.data.appleOff = !enabled.includes('am')
        if (spotify.authorized) session.data.spotifyOff = !enabled.includes('sp')
        session.data.enabled = enabled.filter((p) => p !== 'am' && p !== 'sp')
        session.touch()
        broadcast({ type: 'sources', enabled })
      }
      const ytKeyInput = $('ytKey')
      const ytKeySummary = $('ytKeySummary')
      const ytKeyStatus = $('ytKeyStatus')
      const saveYtBtn = $('saveYtKey')
      const clearYtBtn = $('clearYtKey')
      let ytKeyMessage = ''
      function syncYouTubeKeyUI() {
        const savedKey = loadYouTubeKey()
        ytKeyInput.value = savedKey
        clearYtBtn.hidden = !savedKey
        label(ytKeySummary, savedKey ? '扩展 YouTube 搜索（已启用）' : '扩展 YouTube 搜索（可选）')
        const message =
          ytKeyMessage || (savedKey ? '已保存在本机浏览器，搜索时直连 YouTube 官方接口。' : '')
        ytKeyStatus.hidden = !message
        ytKeyStatus.classList.toggle('ytKeySaved', !!savedKey && !ytKeyMessage)
        label(ytKeyStatus, message)
      }
      saveYtBtn.onclick = () => {
        const raw = ytKeyInput.value.trim()
        if (!raw) {
          clearYouTubeKey()
          ytKeyMessage = ''
          stopSearches()
          syncYouTubeKeyUI()
          toast('已清除本机 YouTube API Key')
          return
        }
        if (!saveYouTubeKey(raw)) {
          ytKeyMessage = '密钥格式无效，请粘贴完整的 YouTube Data API v3 Key。'
          syncYouTubeKeyUI()
          return
        }
        ytKeyMessage = ''
        stopSearches()
        syncYouTubeKeyUI()
        toast('已保存本机 YouTube API Key')
      }
      clearYtBtn.onclick = () => {
        clearYouTubeKey()
        ytKeyMessage = ''
        stopSearches()
        syncYouTubeKeyUI()
        toast('已清除本机 YouTube API Key')
      }
      syncYouTubeKeyUI()
      appleLogin.onclick = async () => {
        appleError = ''
        appleLogin.disabled = true
        label(appleStatus, '正在连接 Apple Music…')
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
          label($('hint'), '已退出 Apple Music，请切歌或重新登录')
          $('hint').hidden = false
          tick(true)
        }
        session.touch()
        broadcast({ type: 'sources', enabled })
        toast('已退出 Apple Music')
        if (appleStatus.isConnected) syncAppleUI()
      }
      spotifyLogin.onclick = async () => {
        spotifyError = ''
        spotifyLogin.disabled = true
        label(spotifyStatus, '正在连接 Spotify…')
        try {
          await spotify.connect()
          delete session.data.spotifyOff
          if (!enabled.includes('sp')) enabled = [...enabled, 'sp']
          session.touch()
          broadcast({ type: 'sources', enabled })
          toast('已登录 Spotify')
          if (track?.provider === 'sp' && !spotifyPlayer) start()
        } catch (err) {
          spotifyError = err?.message || 'Spotify 登录失败，请重试。'
        } finally {
          if (spotifyStatus.isConnected) syncSpotifyUI()
        }
      }
      spotifyLogout.onclick = async () => {
        spotifyError = ''
        spotifyLogout.disabled = true
        await spotify.disconnect()
        delete session.data.spotifyOff
        enabled = enabled.filter((p) => p !== 'sp')
        if (spotifyPlayer) {
          spotifyPlayer.destroy()
          spotifyPlayer = null
          label($('hint'), '已退出 Spotify，请切歌或重新登录')
          $('hint').hidden = false
          tick(true)
        }
        session.touch()
        broadcast({ type: 'sources', enabled })
        toast('已退出 Spotify')
        if (spotifyStatus.isConnected) syncSpotifyUI()
      }
      if (hasJamendo) panel.querySelector('#sourceJM').parentElement.hidden = false
      syncAppleUI()
      syncSpotifyUI()
      restoreApple(() => {
        if (appleStatus.isConnected) syncAppleUI()
      })
      restoreSpotify(() => {
        if (spotifyStatus.isConnected) syncSpotifyUI()
      })
      lookup('sources')
        .then((info) => {
          hasJamendo = !!info.jamendo
          hasApple = !!info.apple
          hasSpotify = !!info.spotify
          if (hasJamendo) panel.querySelector('#sourceJM').parentElement.hidden = false
          if (appleStatus.isConnected) syncAppleUI()
          if (spotifyStatus.isConnected) syncSpotifyUI()
          restoreApple(() => {
            if (appleStatus.isConnected) syncAppleUI()
          })
          restoreSpotify(() => {
            if (spotifyStatus.isConnected) syncSpotifyUI()
          })
        })
        .catch(() => {})
      for (const input of panel.querySelectorAll('input[type=checkbox]')) {
        input.checked =
          enabled.includes(input.value) &&
          (input.value !== 'am' || apple.authorized) &&
          (input.value !== 'sp' || spotify.authorized)
        input.onchange = updateSources
      }
      const allowNew = $('allowNew')
      const syncCodeChange = admission.setupCodeChange()
      function showNetwork() {
        allowNew.checked = !session.data.locked
        syncCodeChange()
        label(
          $('networkHint'),
          session.data.locked ? '重新开放后，原邀请仍然有效。' : '关闭后已连接的成员仍可点歌。'
        )
      }
      showNetwork()
      allowNew.onchange = () => {
        admission.setLocked(!allowNew.checked)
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
      const allowInteractions = $('allowInteractions')
      $('interactionSetting').hidden = !['am', 'sp'].includes(track?.provider) || !interactionMode()
      allowInteractions.checked = session.data.interactions !== false
      allowInteractions.onchange = () => {
        session.data.interactions = allowInteractions.checked
        session.touch()
        tick(true)
      }
      const shared = $('shared')
      shared.checked = state.sharedControls
      const explain = () => {
        label(
          $('permissionHint'),
          shared.checked
            ? '所有成员可调整顺序、删除任意待播歌曲及控制播放。'
            : '仅房主和管理员可控歌。成员仍可点歌和删除自己的待播歌曲。'
        )
      }
      explain()
      shared.onchange = () => {
        explain()
        send('share', null, shared.checked)
      }
      tick()
      $('manage').onclick = () => openMembers((id) => kick(id), setManager)
      $('openGuide').onclick = () => onboarding?.openFromSettings()
      $('end').onclick = () => {
        modal(
          tr('解散房间 {0}？', roomNumber),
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
      async () => {
        const saved = navigator.locks ? remembered() : null
        const token = saved && !saved.localOnly ? saved.token : random(48)
        if (hostCheckEnabled()) {
          $('createRoom').disabled = true
          const allowed = await authorizeHost(token.slice(0, 32))
          $('createRoom').disabled = false
          if (!allowed || (saved && saved.expires <= Date.now())) {
            opening = false
            history.replaceState(null, '', homeCopy[pageLang()].path)
            $('home').hidden = false
            home(create)
            $('createRoom').focus()
            return false
          }
        }
        host(saved, token)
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
  if ($('hostCheck') || $('createRoom')?.disabled) return false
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
