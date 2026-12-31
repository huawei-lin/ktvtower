import { routes } from '../frontend/routes.js'
import { platforms } from '../frontend/guide/platforms.js'

export function llmsTxt(site = null) {
  const origin = site?.hostname ? 'https://' + site.hostname : ''
  const link = (path) => (origin ? origin + path : path)
  const inRoom = platforms.filter((p) => p.inRoom)
  const outside = platforms.filter((p) => !p.inRoom)
  const lines = [
    '# KTV Tower',
    '',
    '> No-install, no-sign-up web karaoke. Create a room on a computer or TV big screen and let up to 12 phones scan a QR code to search, queue songs, control playback, view synced lyrics, and send live comments or emoji reactions.',
    '',
    '## Public Pages',
    `- [Chinese Homepage](${link(routes.home)}): Default Chinese landing page with interactive preview, quick guide, FAQ, privacy policy, and Create Room button.`,
    `- [English Homepage](${link(routes.english)}): English landing page with the same features and language switch.`,
    `- [Music Platform Guide (Chinese)](${link(routes.guide)}): Illustrated setup steps, troubleshooting, official links, and safe browser-agent prompts. Fully readable without JavaScript.`,
    `- [Music Platform Guide (English)](${link(routes.guideEnglish)}): English version of the music platform guide. Fully readable without JavaScript.`,
    '',
    '## Music Platforms',
    '### Available inside KTV Tower rooms',
    ...inRoom.map(
      (p) =>
        `- **${p.name.en}** ([zh](${link(routes.guide + '#' + p.id)}), [en](${link(routes.guideEnglish + '#' + p.id)})): ${p.en.lead}`
    ),
    ...(outside.length
      ? [
          '',
          '### Outside KTV Tower (separate official apps / tools)',
          ...outside.map(
            (p) =>
              `- **${p.name.en}** ([zh](${link(routes.guide + '#' + p.id)}), [en](${link(routes.guideEnglish + '#' + p.id)})): ${p.en.lead}`
          ),
        ]
      : []),
    '',
    '## Browser Agent Operating Guide',
    'Agents using a browser can operate every interactive control using the same standard HTML controls, ARIA roles, accessible names, and states as human users. Permissions follow the current session role (host, admin, or regular guest).',
    '',
    '### Identifying Page Mode & Open Dialogs',
    '- Homepage: `body.landing` with `#home` visible.',
    '- Host big screen (`/screen`): `body.hosting` (plus `body.theater` when playing video, `body.guided` when the 3-step quick guide is shown).',
    '- Phone remote (`/remote`): `#mobile:not([hidden])` with `data-view` set to `queue`, `lyrics`, `library`, or `recommend`.',
    '- Active modal dialog: `dialog#panel[open]`; read `#heading` for the dialog title, `#body` for contents, and `#close` (or press `Escape`) to dismiss.',
    '- Live status & feedback: inspect `#toast`, `[role="status"]`, and `[role="alert"]` (`#presence`, `#matches`, `#searchStatus`, `#commentStatus`, `#videoNote`, `#ytKeyStatus`, `#appleStatus`, `#feedbackError`).',
    '',
    '### Key Controls by View',
    '- **Homepage**: `#createRoom` (desktop only), `#langSwitch`, `#demoSongs button` (`aria-pressed`), `.supportedMusic a`, `#faq summary`.',
    '- **Host top bar & stage**: `#screenMode` (`aria-label` toggles Fullscreen / Exit fullscreen), `#settings`, `#invite`, `#pin`, `#online`, `#guideSettings`, `#guideCopy`, `#guideFullscreen`, `#collapseGuide`, `#showGuide`.',
    '- **Host room settings (`#settings`)**: `#roomZh` / `#roomEn` (`aria-pressed`), `#backHome`, `#settingsRotate` (`aria-expanded`), `#sourceYT`, `#sourceJM`, `#sourceAM`, `#sourceSP`, `#ytKeySummary` / `#ytKey` / `#saveYtKey` / `#clearYtKey`, `#appleLogin` / `#appleLang` / `#appleLogout`, `#spotifyLogin` / `#spotifyLogout`, `#musicGuide`, `#ytKeyGuideLink`, `#volume`, `#localRestart` / `#localPlay` / `#localSkip`, `#lrclib`, `#smallerLyrics` / `#lyricSize` / `#largerLyrics`, `#shared`, `#allowInteractions`, `#allowNew`, `#manage`, `#openGuide`, `#end`.',
    '- **Phone navigation**: `#pending` (Queue), `#lyricsTab` (Lyrics), `#nowPlaying` (Now Playing modal, `aria-expanded`), `#pick` (Search), `#recommend` (Picks). Active tab sets `aria-current="page"`.',
    '- **Phone header**: `#nickname` (edit nickname), `#feedback` (feedback form), `#phoneShare` (share QR / copy invite, disabled when locked or disconnected).',
    '- **Phone Search & Picks**: `#search` + `#onlineSearch` (or press Enter), `#filters button[data-mode]` (`aria-pressed`), `#more`; in Picks: `[data-action="pickTab"]` / `[data-action="pickGroup"]` (`aria-pressed`), `#previousPicks`, `#nextPicks`, `[data-action="pickSong"]`, `[data-action="pickArtist"]`.',
    '- **Phone Queue & Members**: `#waiting` / `#sung` (`aria-pressed`), `#phoneManage` (admins only). Repeated row buttons include the track title or member name in their accessible name (`aria-label` / `aria-labelledby`), e.g. Add/Move to top/Move up/Delete + song title, Make admin/Revoke admin/Remove + member name.',
    '- **Phone Now Playing (`#nowPlaying`)**: `#toggleControls` (`aria-expanded`) reveals `#remote` (`[data-cmd="restart"]`, `[data-cmd="play"]`, `[data-cmd="next"]`). `#interactions` (`disabled` when unavailable) contains `#commentText`, `#sendComment`, and `#reactions button[data-action]`.',
    '- **Phone Lyrics (`#lyricsTab`)**: `#delayLine`, `#advanceLine`, scrollable `#phoneLyrics` (`tabindex="0"`), and `#alignLine` (visible while previewing a centered line).',
    '',
    '### Security & Human-in-the-Loop Boundaries',
    '- Never view, copy, store, log, or forward room invitation URLs (`#r=...`), room QR codes, API keys, passwords, or private keys.',
    '- Always hand control back to the human user for third-party sign-in (Apple Music, Google Cloud, Spotify), Cloudflare Turnstile challenges, OAuth consent, identity verification, payment/subscription prompts, and pasting API keys.',
    '- Check `disabled`, `readonly`, and `hidden` attributes before interacting; do not attempt to bypass permission checks or server rate limits.',
    '',
  ]
  return lines.join('\n')
}
