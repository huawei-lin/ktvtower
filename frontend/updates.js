import { $, toast } from './ui.js'

async function download(path, cache = 'reload') {
  const response = await fetch(path, {
    cache,
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw Error('下载失败')
  return response
}
const manifest = async () => (await download('./version.json', 'no-store')).json()

async function script(name, expected) {
  if (!/^[\w-]+\.js$/.test(name)) throw Error('文件名无效')
  const bytes = await (await download('./' + name)).arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const hash = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
  if (hash !== expected) throw Error('文件版本不匹配')
}

async function prepare({ version, files }) {
  if (!files?.['main.js'] || !files['app.js']) return
  const [html] = await Promise.all([
    download('./').then((r) => r.text()),
    ...Object.entries(files).map(([name, hash]) => script(name, hash)),
  ])
  const css = html.match(/<style>([\s\S]*?)<\/style>/)?.[1]
  if (!css || !html.includes('data-version="' + version + '"')) return
  // The only executable update is a same-origin, versioned presentation module.
  const url = new URL('./live-' + version + '.js', location.href)
  const next = await import(url.href)
  if (
    next.release !== version ||
    !Array.isArray(next.singers) ||
    !['lines', 'queueActions', 'searchSongs'].every((key) => typeof next[key] === 'function')
  )
    return
  if ((await manifest()).version !== version) return
  return { version, css, next }
}

export function updates(onAccept, canAutoUpdate) {
  let retry
  let current = document.documentElement.dataset.version,
    ready,
    checking = false
  async function check() {
    if (document.hidden || checking) return
    checking = true
    try {
      const release = await manifest()
      const { version } = release
      if (release.schema !== 1 || !/^[a-f0-9]{20}$/.test(version)) return
      if (version === current) {
        clearTimeout(retry)
        ready = undefined
        $('update').hidden = true
        return
      }
      if (version === ready?.version) return
      const staged = await prepare(release)
      if (staged) {
        ready = staged
        tryAutoUpdate()
      }
    } catch {
      // A partial download never replaces a complete release or interrupts playback.
    } finally {
      checking = false
    }
  }
  // An open dialog or an active song can outlive the download.
  function tryAutoUpdate() {
    clearTimeout(retry)
    if (!ready) return
    if (!document.hidden && !$('panel').open && canAutoUpdate()) apply()
    else {
      $('update').hidden = false
      retry = setTimeout(tryAutoUpdate, 1000)
    }
  }
  function apply() {
    clearTimeout(retry)
    if (!ready) return
    const style = document.querySelector('head style')
    const previous = style.textContent
    try {
      style.textContent = ready.css
      if (!onAccept(ready.next)) {
        style.textContent = previous
        $('update').hidden = false
        return
      }
      current = ready.version
      $('update').hidden = true
      ready = undefined
    } catch {
      style.textContent = previous
      $('update').hidden = false
      toast('暂时无法更新，请稍后重试')
    }
  }
  $('upgrade').onclick = apply
  setInterval(check, 180000)
  document.addEventListener('visibilitychange', check)
  window.addEventListener('online', check)
}
