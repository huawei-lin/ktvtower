import { routes } from './routes.js'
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

async function prepare({ version, runtime, files }) {
  if (!files?.['main.js'] || !files['app.js']) return
  const reload = !runtime || runtime !== document.documentElement.dataset.runtime
  const [html] = await Promise.all([
    download(reload ? location.pathname : routes.home).then((r) => r.text()),
    ...Object.entries(files).map(([name, hash]) => script(name, hash)),
  ])
  if (!html.includes('data-version="' + version + '"')) return
  if (runtime && !html.includes('data-runtime="' + runtime + '"')) return
  if (reload) {
    if ((await manifest()).version === version) return { version, reload }
    return
  }
  const css = html.match(/<style>([\s\S]*?)<\/style>/)?.[1]
  if (!css) return
  // Only the stateless presentation module can run inside the current document.
  const url = new URL('./live-' + version + '.js', location.href)
  const next = await import(url.href)
  if (
    next.release !== version ||
    !['lines', 'queueActions', 'searchSongs'].every((key) => typeof next[key] === 'function')
  )
    return
  if ((await manifest()).version === version) return { version, reload, css, next }
}

export function updates(onAccept, canAutoUpdate, prepareReload) {
  const schema = document.body.hasAttribute('data-host-check') ? 4 : 3
  let retry,
    poll,
    ready,
    checking = false,
    navigating = false
  function clear() {
    clearTimeout(retry)
    ready = undefined
    $('update').hidden = true
  }
  async function check() {
    if (document.hidden || checking || navigating) return
    checking = true
    clearTimeout(poll)
    let delay = 30000
    try {
      const release = await manifest()
      if (navigating) return
      const { version } = release
      if (release.schema !== schema || !/^[a-f0-9]{20}$/.test(version)) return
      if (version === document.documentElement.dataset.version) return clear()
      if (version === ready?.version) return tryAutoUpdate()
      clear()
      ready = await prepare(release)
      if (ready) tryAutoUpdate()
      else delay = 5000
    } catch {
      // During deployment, different files may reach the edge a few seconds apart.
      delay = 5000
    } finally {
      checking = false
      if (!navigating) poll = setTimeout(check, delay)
    }
  }
  function tryAutoUpdate() {
    clearTimeout(retry)
    if (!ready || navigating) return
    if (navigator.onLine && !document.hidden && !$('panel').open && canAutoUpdate(ready.reload))
      apply()
    else {
      $('update').hidden = false
      retry = setTimeout(tryAutoUpdate, 1000)
    }
  }
  async function apply(automatic = true) {
    clearTimeout(retry)
    if (!ready || navigating) return
    const style = document.querySelector('head style')
    const previous = style.textContent
    try {
      if (ready.reload) {
        navigating = true
        if (!(await prepareReload(automatic))) {
          navigating = false
          clearTimeout(poll)
          poll = setTimeout(check, 30000)
          $('update').hidden = false
          retry = setTimeout(tryAutoUpdate, 1000)
          return
        }
        location.reload()
        return
      }
      style.textContent = ready.css
      if (!onAccept(ready.next)) {
        style.textContent = previous
        $('update').hidden = false
        return
      }
      document.documentElement.dataset.version = ready.version
      clear()
    } catch {
      navigating = false
      clearTimeout(poll)
      poll = setTimeout(check, 5000)
      style.textContent = previous
      $('update').hidden = false
      toast('暂时无法更新，请稍后重试')
    }
  }
  $('upgrade').onclick = () => apply(false)
  poll = setTimeout(check, 3000)
  document.addEventListener('visibilitychange', check)
  window.addEventListener('focus', check)
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) check()
  })
  window.addEventListener('online', check)
}
