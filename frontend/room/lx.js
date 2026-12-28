// The desktop app owns playback. Only the host can explicitly opt in to its
// Open API. No URL, command, file or search term comes from a guest.
import { $ } from '../ui.js'

const base = 'http://127.0.0.1:23330/'
const fields = '?filter=status,name,singer,lyricLineText'
const unavailable = '未连接。请在本机打开 LX Music 桌面版，开启开放 API，并允许浏览器访问本地网络。'

async function request(path, signal) {
  const response = await fetch(base + path, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
  })
  if (!response.ok) throw Error('LX Music unavailable')
  return response
}

export function desktopPlayer(changed) {
  let session,
    stream,
    busy = false,
    error = '',
    info = {}
  const update = () => {
    if ($('lxPlay')) {
      $('lxPlay').hidden = !!session
      $('lxPlay').disabled = busy
      $('lxPause').hidden = !session
      $('lxPause').disabled = busy
      $('lxReturn').hidden = !session || busy || !error
      $('lxStatus').textContent =
        error ||
        (busy
          ? '正在连接…'
          : session
            ? '已连接本机播放器。暂停后恢复网页点歌。'
            : '在本机 LX Music 桌面版开启开放 API，选择已获授权的歌曲。使用默认端口 23330，连接期间暂停网页点歌。')
    }
  }
  function reset() {
    session?.abort()
    stream?.close()
    session = stream = null
    info = {}
    error = ''
    busy = false
    update()
    changed()
  }
  function subscribe() {
    const source = (stream = new EventSource(base + 'subscribe-player-status' + fields))
    for (const key of ['name', 'singer', 'status', 'lyricLineText']) {
      source.addEventListener(key, (e) => {
        if (stream !== source) return
        let value
        try {
          value = JSON.parse(e.data)
        } catch {
          return
        }
        if (typeof value !== 'string') return
        info[key] = value.slice(0, 96)
        changed()
      })
    }
    source.onerror = () => {
      source.close()
      if (stream !== source) return
      info.lyricLineText = ''
      error = '状态同步中断。请先在桌面版暂停播放，再返回网页。'
      update()
      changed()
    }
  }
  async function play() {
    if (session || busy) return
    const job = (session = new AbortController())
    error = ''
    busy = true
    update()
    changed()
    let issued = false
    try {
      const data = await (await request('status' + fields, job.signal)).json()
      if (session !== job) return
      if (!['playing', 'paused', 'stoped', 'stopped', 'error'].includes(data.status)) throw Error()
      if (!data.name || typeof data.name !== 'string') {
        reset()
        error = '请先在 LX Music 中选好歌曲。'
        return
      }
      info = { name: data.name.slice(0, 64), singer: String(data.singer || '').slice(0, 48) }
      issued = true
      if (data.status !== 'playing') await request('play', job.signal)
      if (session === job) subscribe()
    } catch {
      if (session !== job) return
      if (!issued) reset()
      error = issued ? '无法确认播放状态。请在桌面版暂停后返回网页。' : unavailable
    } finally {
      if (!session || session === job) {
        busy = false
        update()
        changed()
      }
    }
  }
  async function pause() {
    if (busy || !session) return
    const job = session
    busy = true
    update()
    try {
      await request('pause', job.signal)
      if (session === job) reset()
    } catch {
      if (session !== job) return
      busy = false
      error = '无法暂停。请在桌面版手动暂停，再返回网页。'
      update()
    }
  }
  return {
    get active() {
      return !!session
    },
    lines() {
      return [
        info.name ? [info.name, info.singer].filter(Boolean).join(' · ') : '',
        info.lyricLineText || 'LX Music',
        error
          ? '请在房间设置中检查连接'
          : info.status === 'paused'
            ? '已暂停'
            : info.status === 'error'
              ? '播放失败，请检查桌面版'
              : '',
      ]
    },
    bind(available) {
      $('lxPlay').onclick = () => {
        if (!available()) {
          error = '请在房间歌单播完后连接 LX Music。'
          return update()
        }
        play()
      }
      $('lxPause').onclick = pause
      $('lxReturn').onclick = reset
      update()
    },
    dispose() {
      if (session && !busy) request('pause', new AbortController().signal).catch(() => {})
      reset()
    },
  }
}
