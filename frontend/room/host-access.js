import { pageLang } from '../home/copy.js'
import { hostPassSeconds } from '../../shared/limits.js'

const copy = {
  zh: {
    title: '创建房间前验证',
    rotate: '更换二维码前验证',
    hint: '这个网络刚创建了多个房间。验证通过后会自动继续。',
    error: '验证暂时不可用',
    help: '请检查网络连接，或稍后再试。',
    limited: '创建房间过于频繁',
    wait: (n) => '请在 ' + n + ' 分钟后再试。已开的房间不受影响。',
    cancel: '取消',
    retry: '重试',
    ok: '知道了',
  },
  en: {
    title: 'Verify to create a room',
    rotate: 'Verify to change the QR code',
    hint: 'Several rooms were created on this network. You’ll continue automatically after verification.',
    error: 'Verification unavailable',
    help: 'Check your connection or try again later.',
    limited: 'Too many rooms created',
    wait: (n) =>
      'Try again in ' + n + (n === 1 ? ' minute' : ' minutes') + '. Existing rooms are unaffected.',
    cancel: 'Cancel',
    retry: 'Retry',
    ok: 'Got it',
  },
}

export const hostCheckEnabled = () => document.body.hasAttribute('data-host-check')
let renewal = 0
export function renewHost(room, force = false) {
  if (force) {
    if (!hostCheckEnabled()) return
  } else if (!renewal || Date.now() < renewal) {
    return
  }
  // Only renew an existing grant during automatic reconnects. A failed
  // network probe must not spend a new room allowance or interrupt a song.
  return requestPass(room, '', true)
    .then((result) => {
      if (result.allowed) {
        renewal = Date.now() + hostPassSeconds * 500
        return 'allowed'
      }
      if (result.denied) return 'denied'
      return 'retry'
    })
    .catch(() => 'retry')
}

// Load only after a challenge. A failed or timed out download must be retryable.
function turnstile(signal) {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.referrerPolicy = 'no-referrer'
    const fail = () => {
      script.remove()
      reject(Error('Verification unavailable'))
    }
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail())
    script.onerror = fail
    signal.addEventListener('abort', fail, { once: true })
    document.head.append(script)
  })
}

function promptHost({ sitekey, binding, minutes }, language, rotate) {
  const t = copy[language]
  const check = !!sitekey
  const dialog = document.createElement('dialog')
  dialog.id = 'hostCheck'
  dialog.setAttribute('aria-labelledby', 'checkTitle')
  dialog.setAttribute('aria-describedby', 'checkHint')
  dialog.innerHTML =
    '<h2 id="checkTitle"></h2><p class="help" id="checkHint"></p><div class="challenge"></div><div class="actions"><button id="cancelCheck" class="secondary"></button><button id="retryCheck" class="primary"></button></div>'
  const [title, hint, box, actions] = dialog.children
  const [cancel, retry] = actions.children
  title.textContent = minutes ? t.limited : check ? (rotate ? t.rotate : t.title) : t.error
  hint.textContent = minutes ? t.wait(minutes) : check ? t.hint : t.help
  cancel.textContent = minutes ? t.ok : t.cancel
  retry.textContent = t.retry
  retry.hidden = !!minutes || check
  box.hidden = !check
  document.body.append(dialog)
  dialog.showModal()
  return new Promise((resolve) => {
    const controller = new AbortController()
    let widget, timer
    function finish(result) {
      if (controller.signal.aborted) return
      controller.abort()
      clearTimeout(timer)
      try {
        if (widget !== undefined) window.turnstile?.remove(widget)
      } catch {
        // A failed widget can already be gone. Still release the host lock.
      }
      dialog.close()
      dialog.remove()
      resolve(result)
    }
    cancel.onclick = dialog.oncancel = () => finish(null)
    retry.onclick = () => finish('')
    if (!check) return
    const fail = () => finish(false)
    timer = setTimeout(fail, 12000)
    turnstile(controller.signal)
      .then((api) => {
        if (controller.signal.aborted) return
        clearTimeout(timer)
        timer = setTimeout(fail, 120000)
        widget = api.render(box, {
          sitekey,
          action: 'create_room',
          cData: binding,
          language: language === 'zh' ? 'zh-cn' : 'en',
          theme: 'dark',
          size: box.clientWidth < 300 ? 'compact' : 'flexible',
          callback: (token) => finish(token),
          'error-callback': fail,
          'expired-callback': fail,
          'timeout-callback': fail,
        })
      })
      .catch(fail)
  })
}

async function requestPass(room, token, renew = false) {
  const response = await fetch('/api/host-access', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ room, token, renew }),
  })
  if (response.status === 429)
    return {
      minutes: Math.max(1, Math.ceil(Number(response.headers.get('Retry-After')) / 60) || 1),
    }
  const data = await response.json().catch(() => ({}))
  if (response.ok && data.allowed === true) return { allowed: true }
  if (response.status === 403 && data.sitekey && data.binding)
    return { sitekey: data.sitekey, binding: data.binding }
  if (response.status === 403) return { denied: true }
  return {}
}

export async function authorizeHost(room, rotate = false) {
  if (!hostCheckEnabled()) return true
  const language =
    rotate && document.body.lang ? (document.body.lang === 'en' ? 'en' : 'zh') : pageLang()
  let token = ''
  for (;;) {
    const result = token === false ? {} : await requestPass(room, token).catch(() => ({}))
    if (result.allowed) {
      renewal = Date.now() + hostPassSeconds * 500
      return true
    }
    token = await promptHost(result, language, rotate)
    if (token === null) return false
  }
}
