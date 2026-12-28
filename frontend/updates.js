import { $ } from './ui.js'

// A release check never reloads an active tab or touches a WebRTC connection.
export function updates(onAccept) {
  let dismissed,
    checking = false
  const current = document.documentElement.dataset.version
  async function check() {
    if (document.hidden || checking) return
    checking = true
    try {
      const response = await fetch('./version.json', {
        cache: 'no-store',
        signal: AbortSignal.timeout(6000),
      })
      if (!response.ok) return
      const { version } = await response.json()
      if (!/^[a-f0-9]{20}$/.test(version)) return
      $('update').hidden = version === current || version === dismissed
      $('later').onclick = () => {
        dismissed = version
        $('update').hidden = true
      }
    } catch {
      // Keep the current session usable if the network drops during a song.
    } finally {
      checking = false
    }
  }
  $('upgrade').onclick = onAccept
  setInterval(check, 180000)
  document.addEventListener('visibilitychange', check)
  window.addEventListener('online', check)
}
