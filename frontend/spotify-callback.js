// Minimal same-origin OAuth PKCE callback handler for the Spotify sign-in popup.
// Never logs, stores, or displays the authorization code or state.
const params = new URLSearchParams(location.search)
const payload = {
  type: 'ktv-spotify-auth',
  code: params.get('code') || '',
  error: params.get('error') || '',
  state: params.get('state') || '',
}

if (payload.state && (payload.code || payload.error)) {
  try {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(payload, location.origin)
    }
  } catch {
    // Ignore cross-window access errors and fall back to BroadcastChannel.
  }
  try {
    if (typeof BroadcastChannel === 'function') {
      const channel = new BroadcastChannel('ktv-spotify-auth')
      channel.postMessage(payload)
      channel.close()
    }
  } catch {
    // BroadcastChannel may be unavailable in restricted contexts.
  }
}

try {
  window.close()
} catch {
  // Some browsers keep non-script-opened tabs open.
}
