import { bindTemplate, tr } from './language.js'
import { $, icon } from '../ui.js'
import { picker } from './picker.js'
import { recommendations } from './recommendations.js'
import { appleCover, renderSongs } from './song-list.js'
import { validArtwork } from '../../shared/media.js'

// Desktop right-side song-picking drawer for the host. Mounts picker/recommendations
// lazily only while open so closed rooms incur zero extra DOM or memory overhead.
export function createHostDrawer({
  getState,
  getEnabled,
  getPaused,
  appleArt,
  send,
  run,
  onSearchCommand,
  onToggle,
}) {
  const drawer = $('hostDrawer')
  const toggle = $('hostPickToggle')
  const body = $('hostDrawerBody')
  const closeBtn = $('hostDrawerClose')
  const controls = $('hostDrawerControls')
  const playBtn = $('hostDrawerPlay')
  const playIcon = $('hostDrawerPlayIcon')
  const playLabel = $('hostDrawerPlayLabel')
  const restartBtn = $('hostDrawerRestart')
  const skipBtn = $('hostDrawerSkip')
  const queueBadge = $('hostQueueCount')
  const tabs = {
    hostTabSearch: 'library',
    hostTabRecommend: 'recommend',
    hostTabQueue: 'queue',
  }

  let openState = false
  let view = 'library'
  let findSongs = null

  const memory = {
    page: 'library',
    filter: 'all',
    collection: '',
    collectionPage: 0,
    visit(next, mode = 'all') {
      this.page = next
      this.filter = mode
    },
  }

  function addSong(track) {
    send(
      'add',
      track.id,
      track.provider ? track.label || track.title : undefined,
      appleCover(track, appleArt)
    )
  }

  function updateChrome() {
    const state = getState()
    const count = state.queue?.length || 0
    queueBadge.textContent = count ? String(count) : ''
    queueBadge.hidden = !count
    controls.hidden = !state.current
    if (state.current) {
      const paused = getPaused()
      const text = tr(paused ? '继续' : '暂停')
      const key = paused ? 'Play' : 'Pause'
      if (playLabel.textContent !== text) playLabel.textContent = text
      if (playIcon.dataset.icon !== key || playIcon.getAttribute('aria-label') !== text) {
        playIcon.dataset.icon = key
        icon(playIcon, key, text)
      }
    }
  }

  function renderList() {
    updateChrome()
    if (!openState) return
    const root = $('songs')
    if (!root || !body.contains(root)) return
    const state = getState()
    const entries = findSongs
      ? findSongs(state, state.ready ?? state.tracks.length > 0)
      : state[view]
    renderSongs(root, {
      state,
      view,
      entries,
      connected: true,
      control: true,
      myId: 'host',
      enabled: getEnabled(),
      appleArt,
      openSearch: (name) => show('library', name),
      send,
      addSong,
    })
  }

  function show(page, query = '') {
    findSongs?.dispose?.()
    findSongs = null
    view = page
    const playing = page === 'queue' || page === 'history'
    const activeTab = playing ? 'queue' : page
    for (const [id, target] of Object.entries(tabs)) {
      const btn = $(id)
      const active = target === activeTab
      btn.classList.toggle('active', active)
      btn.setAttribute('aria-selected', String(active))
    }
    body.scrollTop = 0
    if (page === 'recommend') {
      recommendations(body, memory, (name) => show('library', name))
      return
    }
    body.innerHTML = '<div id="songs"></div>'
    if (playing) {
      $('songs').insertAdjacentHTML(
        'beforebegin',
        '<div class="queueTools"><button id="waiting">待播</button><button id="sung">已唱</button></div>'
      )
      bindTemplate(body)
      $('waiting').setAttribute('aria-pressed', String(page !== 'history'))
      $('sung').setAttribute('aria-pressed', String(page === 'history'))
      $('waiting').onclick = () => show('queue')
      $('sung').onclick = () => show('history')
      renderList()
      return
    }
    findSongs = picker($('songs'), renderList, onSearchCommand, getEnabled, memory)
    if (query) {
      $('search').value = query
      findSongs.reset(true)
      $('onlineSearch').focus()
      return
    }
    renderList()
  }

  function open() {
    if (openState) return
    openState = true
    drawer.hidden = false
    document.body.classList.add('hostDrawerOpen')
    toggle.setAttribute('aria-expanded', 'true')
    show(view)
    updateChrome()
    onToggle?.(true)
  }

  function close() {
    if (!openState) return
    openState = false
    findSongs?.dispose?.()
    findSongs = null
    body.replaceChildren()
    drawer.hidden = true
    document.body.classList.remove('hostDrawerOpen')
    toggle.setAttribute('aria-expanded', 'false')
    onToggle?.(false)
  }

  toggle.onclick = () => (openState ? close() : open())
  closeBtn.onclick = close
  for (const [id, target] of Object.entries(tabs)) {
    $(id).onclick = () => {
      if (openState) show(target)
    }
  }
  playBtn.onclick = () => run('play')
  restartBtn.onclick = () => run('restart')
  skipBtn.onclick = () => send('next')

  return {
    open,
    close,
    isOpen: () => openState,
    openSearch() {
      if (!openState) {
        view = 'library'
        open()
      } else if (view !== 'library') {
        show('library')
      }
      $('search')?.focus()
    },
    sync() {
      updateChrome()
      if (openState && (view === 'library' || view === 'queue' || view === 'history')) renderList()
    },
    syncControls() {
      updateChrome()
    },
    receive(msg) {
      for (const row of msg.tracks || [])
        if (row?.id?.startsWith('am:') && validArtwork(row.artwork)) {
          appleArt.set(row.id, row.artwork)
          if (appleArt.size > 200) appleArt.delete(appleArt.keys().next().value)
        }
      findSongs?.receive?.(msg)
    },
    resetSearch() {
      if (!openState) return
      if (findSongs?.reset) findSongs.reset()
      else renderList()
    },
    refreshLanguage() {
      updateChrome()
      if (!openState) return
      if (view === 'recommend') show('recommend')
      else renderList()
      if (tr('大屏点歌')) toggle.setAttribute('aria-label', tr('大屏点歌'))
    },
  }
}
