// Keep links relative to the current deployment, including after a room changes its invite.
export const routes = {
  home: '/',
  english: '/en',
  screen: '/screen',
  remote: '/remote',
  guide: '/music-guide',
  guideEnglish: '/music-guide-en',
  spotifyCallback: '/spotify-callback',
}

export function invitationUrl(token, origin = location.origin) {
  return new URL(routes.remote + '#r=' + token, origin).href
}
