// Safe Screen Wake Lock helper. Silently no-ops when unsupported or rejected,
// releases on hide/pagehide, and re-acquires when returning to foreground.
export function createWakeLock(shouldHold) {
  let sentinel = null
  let pending = false
  let disposed = false

  function isWanted() {
    return !disposed && !document.hidden && Boolean(shouldHold())
  }

  async function release() {
    const current = sentinel
    sentinel = null
    if (!current) return
    try {
      await current.release()
    } catch {
      // Ignore errors if the browser already released the sentinel.
    }
  }

  async function sync() {
    if (!isWanted()) {
      await release()
      return
    }
    if (sentinel || pending || typeof navigator?.wakeLock?.request !== 'function') return
    pending = true
    try {
      const lock = await navigator.wakeLock.request('screen')
      if (!isWanted()) {
        try {
          await lock.release()
        } catch {
          // Ignore release failure during teardown.
        }
        return
      }
      sentinel = lock
      lock.addEventListener?.(
        'release',
        () => {
          if (sentinel === lock) sentinel = null
        },
        { once: true }
      )
    } catch {
      // Silent no-op when unsupported, denied by policy, or rejected by browser.
    } finally {
      pending = false
    }
  }

  const onVisibility = () => {
    void sync()
  }
  const onPageHide = () => {
    void release()
  }
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', onPageHide)

  return {
    sync,
    release,
    dispose() {
      disposed = true
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      void release()
    },
  }
}
