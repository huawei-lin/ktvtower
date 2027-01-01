# KTV Tower

[中文](README.zh.md) · **English**

**No install, no sign-up. Start karaoke in one click.** Queue songs and follow synced lyrics on your phone while the MV plays on your computer or TV. Each room supports 12 phones in addition to the host screen.

[Quick Start](#quick-start) · [Adjusting limits](#adjusting-limits) · [Local Development](#quick-self-host--local-development) · [Contributing](CONTRIBUTING.en.md) · [AGPL-3.0 License](LICENSE)

![KTV Tower homepage and interactive preview](docs/home-en.png)

## Quick Start

1. **Create a room on a large screen (computer, tablet such as iPad mini, or unfolded foldable).** Small phone screens can only join via QR code or invite link. Open the homepage (`/` in Chinese, `/en` in English) and click **Create Room** to open the big screen (`/screen`). A new idle room shows a 3-step quick guide (settings, copy invite link, fullscreen) that hides automatically once a song starts, can be minimized anytime, and can be reopened from **Room settings → Quick guide**. Click the fullscreen icon next to Settings to mirror your screen or connect to a TV via HDMI. Keep the big-screen page open while singing.
2. **Join from phones via QR code.** Scan the QR code on the big screen or open the full invitation link to open the mobile remote (`/remote`). Entering the path directly will not join a room. Tap **Share invite** in the upper right of any phone tab to display the same QR code as the screen or use **Copy invite**. The dialog closes when the room locks, the connection drops or the host replaces the code. Works over both Wi-Fi and cellular networks. The six-digit room number is for verification only and cannot be used to join.
3. **Enter a nickname and queue songs.** Online nicknames must be unique within a room. Type a song title or artist and tap **+** next to a track. It plays immediately when idle; otherwise it queues in order. Duplicate requests for the same version are added only once.
4. **Dissolve the room when finished.** On the big screen, open **Room settings → End room** and confirm. Connected phones exit and the local room record is deleted. Return to the homepage to start a new room.

**Change the room language.** A new room starts in the language of the homepage. On the host screen, open **Room settings → Room language** and choose **中文** or **English**. All phones in the room switch together, including those joining or reconnecting later. Playback continues and the queue and input stay intact. Changing the interface language does not translate titles, nicknames or lyrics. The host browser saves the selection with the room and clears it when the room ends. Changing the homepage language while paused affects only the homepage.

| Phone Tab | Actions |
| --- | --- |
| Queue | View the queue and history. Move upcoming songs up or to the top, or remove them |
| Lyrics | Swipe up or down through synced lyrics. The active line glides to the center and lights up. After manual scrolling, auto-follow resumes in about 4 seconds |
| Search | Instant local filtering of the built-in catalog (Traditional Chinese, pinyin, and initials); press Enter or tap **Search** to query multiple online platforms |
| Picks | Browse Songs and Artists by category. Picks opens on Classics under Songs the first time. |

With an empty search box, Search groups videos with the same title and artist. Tap **+** to queue a song or search for its title to see different versions. In Picks, browse Songs by decade, language or theme, or choose a category under Artists. The 16 song categories contain 3,456 distinct titles. Eight artist categories feature 1,422 artists and groups, with some overlap between popular and regional lists. Each category has 216 entries in pages of 12. You can also enter an artist directly in Search. Tap a song or artist in Picks to fill Search, see local matches and query the enabled sources immediately. Picks remembers your category and page when you return. Availability depends on the enabled providers.

Tap the **waveform in the center of the bottom bar** from any tab to open Now Playing. Synced lyrics appear under the title. Up next shows the next song and who added it above the controls. With permission, tap **Playback controls** to reveal Restart, Pause or Resume, and Skip. Controls stay open after use. Tap again to collapse them. Each time you reopen Now Playing, the controls start collapsed. Tap outside the sheet, tap the close button, or press Esc to return to the same search and scroll position.

**Allow interactions** Live comments and emoji reactions are available during authorized Apple Music or Spotify playback. They are on by default. Under Room settings → Room permissions, the host can turn off Allow interactions to stop comments, emoji animations and sound effects and clear the queue of interactions. Turning it back on only accepts new interactions. During YouTube playback, phones show disabled controls with an explanation and the host rejects interactions. Other sources hide the interaction section.

When interactions are on, tap 👏 🥳 💗 🌹 🔥 or 🎉 to show your nickname and an animation with a short sound effect on the big screen. Everyone can react even when shared playback controls are off. Each room accepts one reaction every two seconds. Reactions appear on both sides of the lyrics. Reactions animate even when reduced motion is enabled. The visuals still appear if the browser blocks audio.

**Live comments** In Now Playing, tap the field first, then type or tap emoji below it. Tap Send or press Enter. Repeating a single built-in emoji increases the effect density up to level 5 and plays the sound once. Extra emoji still appear in full. Text mixed with emoji scrolls silently. Each phone can send one comment of up to 30 Unicode code points every 3 seconds, with only one waiting at a time. Nicknames and comments scroll right to left in two rows as space opens up. Comments stay in memory for this room only. Changing songs, returning home or signing out of Apple Music clears visible and queued interactions.

<img src="docs/phone-en.png" alt="Cross-platform search, track covers, and bottom navigation on phone" width="300">

## Synced Lyrics

Open **Lyrics** on your phone. The host browser uses embedded track lyrics first. With **Synced lyrics via LRCLIB** enabled in Room Settings (the default), it sends the song title and artist to [LRCLIB](https://lrclib.net/docs) and checks the duration. MVs keep their own captions on the big screen. For Apple Music, the same area shows the current line highlighted in the center, with up to five lines above and below. In Room Settings, the host can use A− and A+ to adjust the big-screen lyrics from 80% to 140%. The room remembers the setting without changing text on phones.

**Simplified Chinese and pronunciation** The phone Lyrics tab and the Apple Music stage show Chinese lyrics in simplified characters. Cantonese adds Jyutping with tone numbers above each character. Japanese keeps the original text with romaji above words. The room language does not change these readings. Captions embedded in MVs stay as supplied.

The browser checks version labels, title and artist matches in Picks, and the writing in the lyrics. It loads dictionaries from this site on demand and generates readings locally without sending lyrics to another service. Written Cantonese, mixed languages, ambiguous characters and creative pronunciations may be misread. Timing and plain lyrics still work if a dictionary is unavailable. For sheets over 16,000 UTF-16 code units, phones keep plain text to protect scrolling performance.

**Adjust timing** Drag the lyrics until the line you want is centered. Tap the checkmark on the left as that line starts. Scrolling or tapping the words alone never changes timing. After about 4 seconds of inactivity, the lyrics follow playback again. The checkmark applies the adjustment immediately. You can also adjust the timing in 0.5-second steps. Changes apply to all phones for the current song only and never seek the player. When shared controls are off, only administrators can adjust timing. If several phones adjust the same timing, the first valid change received by the host wins. Other phones follow the new timing and can select a line again.

If no match is found, timestamps are missing, or the service is temporarily unavailable, playback continues as usual. MVs with intros, edits, or live segments may not match. Lookups never send room invitations, nicknames, or queues, and fetched lyrics are used only for the current track without being stored. Turning this option off stops lookups while keeping built-in track lyrics available.

## Music Sources

Open **Room Settings → Music Sources** on the big screen to enable multiple platforms at once. Changes sync to all phones while keeping the current track and upcoming queue intact. Tracks with the same title from different sources may be different versions—check the artist, cover art, and platform badge.

- **YouTube** supports phone controls. The screen hides the player controls and seek bar and disables player shortcuts and annotations by default. Park the pointer on the top bar during playback. It hides after 3.5 seconds and returns when moved. YouTube controls hover information, the pointer and links within the video. Clicking there may still pause playback or open a link. If the browser blocks autoplay, click play inside the big-screen video.
- **Jamendo (optional)** Hosts can enable audio search and playback on sites configured with `JAMENDO_CLIENT_ID`.
- **Apple Music (optional)** When the server is configured with MusicKit keys, the host can sign in to their own active Apple Music subscription under **Room Settings → Music Sources** to play full tracks on the big screen with LRCLIB synced lyrics on both the screen and phones. Guest phones do not need Apple Music accounts.
- **Spotify (optional)** When the server is configured with `SPOTIFY_CLIENT_ID` (and `<origin>/spotify-callback` registered as the Redirect URI), the host can sign in to their own Spotify Premium account via an OAuth PKCE popup under **Room Settings → Music Sources** to search, play full tracks via the Web Playback SDK, control playback, and sync LRCLIB lyrics on both the screen and phones. Guest phones do not need Spotify accounts. Personal Spotify apps allow the owner plus up to 5 allowlisted Premium hosts; public deployments require Spotify Business access, and operators should review Spotify's developer policy regarding third-party lyrics before enabling public access.

Open **Music platform guide ↗** under **Room Settings → Music Sources** (or visit `/music-guide` in Chinese and `/music-guide-en` in English) to read illustrated steps, troubleshooting, official references and safe browser-agent prompts in a new tab without interrupting playback. The guide works without JavaScript, and `/llms.txt` documents public pages, interactive control labels and human-in-the-loop boundaries for browser agents.

Only MVs that support automatic next-song playback are listed. When relevance ties, versions with HD metadata are prioritized; actual resolution depends on the platform and network. The top bar on the big screen shows **Title · Requester**, Up Next, and the QR code, with the online phone count displayed beneath the KTV Tower brand name on the top left.

Members with playback control can pause or resume from their phones. A read-only progress bar appears below the current song on mobile. When a player reports elapsed time without total duration, only the timer is shown; when time is unavailable, the progress bar is hidden.

After typing a title on your phone, pressing Enter or tapping **Search** queries both regular and karaoke/instrumental versions in parallel. Switch between **Original** and **Karaoke** without sending another search request. For queries like `彩虹 伴奏`, **All** puts matching versions first and labels remaining results as **Other versions**. If no karaoke match is found, switch back to **All** to browse other versions.

**Karaoke** matches tracks based on title markers (such as `伴奏`, `卡拉 OK`, `Karaoke`) and karaoke catalogs. **Original** excludes labeled instrumentals, covers, and certain adaptations. Platform metadata may be incomplete—always verify the artist and version.

Online search merges candidates from multiple public catalogs and cannot guarantee complete platform coverage. Regional restrictions, login gates, removals, or embed limits may prevent a video from playing; pick another version on your phone if that happens. This site never asks for music platform passwords or cookies. Only play music you own or are authorized to use.

## Room Management

- **Playback Permissions** The computer that created the room is always the host. In **Room Settings → Manage Members**, the host can grant or revoke admin privileges for multiple phones at any time. Admin status is cleared if a phone disconnects. When **Everyone can control playback** is turned off, only the host and admins can control playback, while regular members can still add songs and delete their own queued tracks.
- **Queue Reordering** In the phone's **Queue** tab, the arrow-to-bar icon moves a song to the top, and the up arrow moves it up one slot. The first upcoming song only keeps the remove button. By default, anyone can tap the trash icon to remove any queued track; when shared controls are turned off, regular members can only remove their own requests.
- **Member Management** Both the big screen and admin phones' **Queue** tab can remove regular members. Confirm removal to free the slot and keep the queue. The removed member can rejoin with the same invitation. Turning off **Allow new members** suspends admission. Reopening keeps the same code. To invalidate the invitation, open **Room settings** on the host screen, select **Replace QR code** below **Home** and confirm with **Replace**. You can also click the big-screen QR code and expand **Invites and privacy** to replace it. Connected members stay online.
- **Back to Homepage** Pauses playback while keeping connections open—click **Return to room** to resume. To start fresh with a new group, dissolve the current room first.
- **Room Recovery** In browsers supporting Web Locks and local storage, rooms recover in the original browser by default. Rooms expire **1 hour** after the last user action; autoplay and page refreshes do not extend the expiry. Records that expire while closed are cleaned up the next time you open the site. On shared computers, dissolve the room before leaving. Restoring an older queue skips tracks from retired sources and preserves the order of the remaining tracks.
- **Updates** The page checks for updates every 30 seconds and when it returns to the foreground. The homepage and regular guest phones update automatically. Editing or calibrating lyrics delays a phone reload. During playback, the big screen offers **Reload**. Full page updates wait until both the current song and queue are empty. Reloading the host manually can pause playback. Full reloads briefly reconnect devices and drop administrator privileges. The host defers automatic reloads while administrators are connected or joining is locked with guests still present.
- **Feedback** Tap the speech bubble on your phone, choose a feature request or bug report, then enter a message. Name and email are optional. Your message and any contact details you enter go to the developer’s inbox. Include an email if you’d like a reply. Leave out invitation links and QR codes.

## Connection & Privacy

Invitation links contain encryption keys—do not share screenshots or links publicly. Both the phone and computer need internet access, and do not need to be on the same Wi-Fi network. Pairing, song requests, and sync messages are relayed over WebSockets with end-to-end encryption, while audio and video play directly on the big screen. Returning a phone to the foreground checks the active connection; after a disconnect, the phone verifies the invitation and reconnects automatically if the room is still open, or you can tap **Reconnect**. Phones that have already joined keep checking while the host reloads. If the QR code disappears, the host retries automatically. Use **Invite members → Retry now** to try again immediately without changing the invitation or queue.

**On-demand sync** Phones stop receiving continuous progress while browsing songs, recommendations or the queue, and while in the background. Opening the player immediately fetches the latest reported position. Updates then follow whole seconds or lyric changes. The lyrics tab updates at each line change and every 8 seconds of playback during long lines or instrumental breaks. Paused and idle rooms send no periodic updates. When you confirm a calibration during playback and the last position is over one second old, the screen uses the player position when it receives your request. Playback transitions, permissions and queue changes still reach everyone. A change in attendance alone no longer resends the queue to existing phones.

Idle rooms stop periodic heartbeats. A phone checks the connection on resume, on interaction after a long silence or when expected progress stops. The relay uses [WebSocket Hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/). Cloudflare schedules hibernation. Version checks fetch static files outside the relay.

Your phone browser remembers your last accepted nickname locally. It tries that name when you reopen the browser, scan again, or join another room. Tap your nickname at the top to change it. A name conflict, clearing site data, or switching browsers may require entering it again. The reconnect token, current view and search category stay in the current tab and are cleared when the room ends, you are removed, or you return home. The nickname stays on this device. Search terms and administrator permissions are never restored.

**Zero room data retention** means our servers relay encrypted room messages without saving nicknames, queues, song history or reactions. We don’t build user profiles. Members can see the queue and nicknames. The host browser saves the room key, queue and playback position locally.

Typing filters songs on your phone. Choosing a recommendation or artist, tapping Search or pressing Enter sends keywords to search providers through the host, either directly or through this site’s API. The host reuses up to 64 complete, nonempty preset results in memory for one hour. Closing the room, reloading or changing sources clears them. Search terms stay out of phone history and preferences. Picks loads covers and artist portraits from the QQ Music image service (`y.gtimg.cn`). The browser requests and caches images by public ID. No search terms or playback requests go to this image service. Our shared cache uses normalized keywords without linking them to a person or room. YouTube API results have a 24-hour cache lifetime and Apple Music results have a 6-hour lifetime. Empty results expire after one hour and 30 minutes respectively. With synced lyrics enabled, the host may send song titles and artists to LRCLIB.

Sites with room protection briefly store request timestamps grouped by a keyed digest of the public IP. Only a challenge loads Cloudflare Turnstile on the big screen. Cloudflare may then receive the IP address and browser information. The check uses the public route ID and never sends the invitation key. The host receives a renewable 24-hour HttpOnly cookie for the same invitation. This does not extend local room retention. Joining from a phone requires no challenge.

We count connections, search requests, rate limits and errors. These counters exclude room numbers, nicknames, queries and invitations. Cloudflare hosts the site and relays encrypted traffic. It may log IP addresses and connection times. Artwork and playback providers can receive content IDs and IP addresses. We briefly count requests by IP address to limit abuse. Feedback and optional contact details stay in the developer’s inbox. The form does not attach your nickname or invitation.

## Room and request limits

- All invitations share the same 12 phone slots, including admins and phones awaiting a nickname. Rotating the code or reopening a room does not add slots. Retry after someone leaves. Get a new invitation only if the host has changed the QR code.
- The queue holds up to 100 upcoming tracks including up to 24 online tracks. The current song and history do not count. Remove a queued track or wait for the next song to start to free a slot.
- Each connected phone can request 8 songs and make 16 combined queue edits and playback commands per 10 seconds, plus 30 online searches per minute. A room can process 6 searches at once. Retry later if you reach these limits.

### Adjusting limits

Maintainers can edit the positive integers in [shared/limits.js](shared/limits.js). These are site-wide release settings. Room hosts cannot change them at runtime. For example, changing only `addLimit` from `8` to `5` allows five song requests per phone in ten seconds and leaves the playback allowance unchanged.

| Setting | Default | Scope and units |
| --- | ---: | --- |
| `phoneLimit` | 12 | Connected phones per room, excluding the host screen |
| `queueLimit` | 100 | Upcoming songs per room, including online tracks |
| `onlineQueueLimit` | 24 | Online tracks within the total queue limit |
| `addLimit` | 8 | Song requests per phone per action window |
| `editLimit` | 16 | Combined reorders, removals and playback commands per phone per action window |
| `actionWindowMs` | 10000 | Sliding window in ms for the separate request and edit counters |
| `searchLimit` | 30 | Online searches per phone per search window |
| `searchWindowMs` | 60000 | Sliding search window in ms |
| `concurrentSearches` | 6 | Simultaneous searches per room. One search can query several providers |
| `danmakuChars` | 30 | Unicode code points per live comment, including emoji |
| `danmakuCooldownMs` | 3000 | Minimum interval between live comments per phone, in ms |
| `reactionLevelLimit` | 5 | Highest effect level for a repeated emoji in one comment |
| `reactionCooldownMs` | 2000 | Room-wide reaction interval in ms. Also controls button reset and effect cleanup |
| `lyricSyncSeconds` | 8 | Playback seconds between updates on a long line. Line changes sync immediately. Keep below the 15-second connection probe threshold |
| `trafficPerMinute` | 120 | Pairing handshakes and non-feedback API requests per public IP per minute, counted separately |
| `feedbackPerMinute` | 3 | Valid feedback submissions per public IP per minute |
| `hostWindowMs` | 600000 | Rolling window per public IP for optional room protection, in milliseconds |
| `hostFreeLimit` | 5 | New rooms or QR code changes per window before verification |
| `hostAttemptLimit` | 10 | Combined limit on unchallenged starts and verification submissions per window, including failures |
| `hostPassSeconds` | 86400 | Host authorization lifetime for the current room and browser, in seconds |
| `commandBurst` | 12 | Commands per phone per burst window. Excess commands are dropped silently |
| `burstWindowMs` | 500 | Command burst window in ms |
| `commandChars` | 512 | Maximum JSON string length of a decrypted command |
| `phoneMessagesPerSecond` | 30 | Messages from the phone per paired connection per second |
| `screenMessagesPerSecond` | 120 | Messages from the screen per paired connection per second |
| `phonePacketChars` | 4096 | Maximum string length for encrypted phone messages and pairing messages |
| `screenPacketChars` | 65536 | Maximum string length for an encrypted screen-to-phone message |
| `searchBodyBytes` | 1024 | Maximum body size in bytes for `POST /api/search` |

Several limits can apply to the same request. Raising `queueLimit` alone leaves the online cap unchanged. Lowering a queue limit can truncate pending items when a room is restored. After increasing capacity, check synchronization with a full room, a full queue and long titles. Oversized packets or excessive message rates disconnect the affected connection. Except for live comments, string lengths use JavaScript UTF-16 code units.

Update both READMEs and the relevant boundary tests with any changes. Follow [Verifying Changes](#verifying-changes) to run `npm run test:all`, then rebuild, deploy and load the new version on both screen and phones. Each browser uses its loaded version. The [deployment script](scripts/deployment.mjs) generates the Worker bindings for IP limits. The local example omits these bindings. Avoid editing generated deployment files directly.

Run `npm run lint` to check undefined variables, duplicate imports, dependency cycles and formatting. The full regression suite runs this check first.

## Quick Self-Host & Local Development

Requires Node.js 22.18 or newer. Install dependencies once:

```sh
npm ci
```

Choose the simplest mode for your setup (all modes automatically load an optional `.env` file and work out of the box with zero API keys):

### 1. One-Command Public HTTPS (No Domain, No Account — Recommended)

Install [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) once (macOS: `brew install cloudflared`, Windows: `winget install --id Cloudflare.cloudflared`), then run:

```sh
npm run share
```

This builds the app, starts the full local Node server, opens a temporary `https://xxxx.trycloudflare.com` tunnel, and launches it in your browser. Phones on Wi-Fi or cellular can scan the QR code immediately. Press `Ctrl+C` to cleanly stop both the server and tunnel (pass `-- --no-open` to skip opening the browser).

### 2. Local Machine (Development / Same-Machine Preview)

```sh
npm start
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173) (or `/en`). Runs the full built-in catalog, online search APIs, and encrypted pairing relay in Node without Wrangler.

### 3. Your Own Domain or Private LAN (VPS / NAS / Tailscale)

Mobile browsers require **HTTPS** for Web Crypto end-to-end encryption (plain `http://192.168.x.x` disables `crypto.subtle`). If you have your own domain, home NAS, or Tailscale, set `KTV_PUBLIC_URL` and put any TLS reverse proxy in front:

```sh
HOST=0.0.0.0 PORT=5173 KTV_PUBLIC_URL=https://ktv.example.com npm start
```

- **Own domain with Caddy (automatic free HTTPS)**:

  ```caddy
  ktv.example.com {
      reverse_proxy 127.0.0.1:5173
  }
  ```

- **Private LAN / Home NAS with Tailscale**: run `tailscale serve 5173` and set `KTV_PUBLIC_URL` to your `https://<host>.<tailnet>.ts.net` address.
- **Cloudflare Named Tunnel**: point your tunnel to `http://127.0.0.1:5173` and set `KTV_PUBLIC_URL` to your domain.

> For serverless hosting on Cloudflare Workers, see [Deployment and commits](#deployment-and-commits) below.

| Path | Purpose |
| --- | --- |
| `frontend/main.js`, `frontend/home/` | Entry point, bilingual homepage (`/` and `/en`), supported-platform badges, and silent preview; room modules load lazily on create, restore, or join |
| `frontend/guide/` | Standalone bilingual music platform guide (`/music-guide`, `/music-guide-en`) with illustrated steps, official references, and copyable browser-agent prompts |
| `frontend/room/` | Big screen, phone remote, QR pairing, search results, and players |
| `frontend/room/recommendations.json` | Public metadata by category. Give each song a title, artist and album artwork ID (the album mid on `y.gtimg.cn`). Artist lists use names only, with portrait IDs in recommendation-art.json. Run node test/recommendations.test.mjs to check distinct titles and IDs |
| `backend/room/` | Web Worker in the host browser that serializes queue, permission, and control state |
| `backend/services/` | Public track metadata providers, ID validation, and source filtering |
| `backend/signaling.js`, `backend/pairing.js` | Pairing and encrypted message relay |
| `shared/` | Wire protocol, message encryption, nickname and media ID validation |
| `public/effects/` | Short reaction sounds loaded on demand by the host |
| `public/music/` | Optional licensed audio catalog (empty by default) |

The UI, the host browser’s queue worker and the edge service share code through `shared/`. The [dependency test](test/architecture.test.mjs) checks the imports resolved by the bundler. For list and playback rendering, see [song-list.js](frontend/room/song-list.js) and [playback-view.js](frontend/room/playback-view.js). Implement provider queries in [backend/services/](backend/services/). The [media router](backend/services/media.js) combines the results.

To expand the built-in catalog, edit [songbook.json](frontend/room/songbook.json) with artist, title, aliases, and platform IDs. Commit only public metadata—never commit credentials, temporary stream URLs, or unlicensed media. Online catalogs also include public video metadata from [VocaDB](https://vocadb.net/), [Karaoke Nerds](https://karaokenerds.com/), and Wikipedia song articles. Optional YouTube Data API and Jamendo searches read server-side `YOUTUBE_API_KEY` and `JAMENDO_CLIENT_ID` (see [env.example](env.example)). The server caches YouTube search results by normalized query and briefly trips a cooldown circuit breaker when daily quota limits are hit. Hosts can also paste their own free key directly in Room Settings → Music Sources → Expand YouTube search (optional)—it stays in the host browser only and queries Google directly without touching the server. Optional Apple Music (MusicKit JS) reads server-side secrets `APPLE_TEAM_ID`, `APPLE_KEY_ID`, and `APPLE_PRIVATE_KEY` to dynamically sign short-lived Developer Tokens without exposing the private key to browsers.

### Expanding YouTube Search: With vs. Without `YOUTUBE_API_KEY`

| Comparison | Without a key (default) | With a free `YOUTUBE_API_KEY` |
| --- | --- | --- |
| **Setup** | Zero configuration | ~3 min free Google Cloud API key (no billing required) |
| **Coverage** | Built-in catalog + Karaoke Nerds + VocaDB + Wikipedia (great for popular hits and karaoke tracks; obscure or brand-new releases may be missing) | **Full YouTube catalog search**, dramatically improving coverage for C-pop/J-pop/K-pop, brand-new releases, and obscure karaoke tracks |
| **Daily quota** | **No daily cap** | **10,000 free units/day** (~50 uncached song titles/day; 24h cache hits cost 0; falls back automatically to public catalogs with no charges) |
| **Playback** | Identical (embedded YouTube playback has no daily cap) | Identical |

**How to get a free key**:
1. Open [Google Cloud Console — YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com), sign in, create a project, and click **Enable**.
2. Go to **APIs & Services → Credentials → Create Credentials → API key**, then copy the key.
3. **Browser-only (BYOK)**: paste it under Room Settings → Music Sources → Expand YouTube search (optional) (recommended: restrict the key to your site origin and `YouTube Data API v3`); **self-hosted server**: put it in `.env` as `YOUTUBE_API_KEY=...` or set it as a Cloudflare Worker secret.

For self-hosted feedback, configure the server-side mail binding `FEEDBACK_MAIL`, verified sender `FEEDBACK_FROM`, recipient secret `FEEDBACK_TO` and rate limiter `FEEDBACK_LIMIT`. Incomplete configurations do not send mail.

### Deployment and commits

Write PR titles, descriptions and all commit messages in English. Follow the [PR template](.github/pull_request_template.md) in order. Explain the context, reproduction and expected behavior, root cause or rationale, impact, changes, test evidence, risks and rollback.

Use [wrangler.example.jsonc](wrangler.example.jsonc) for local development. For automatic deployment, set `KTV_DEPLOY_CONFIG` in each site's build environment. A test site might use the following value.

```json
{"target":"test","name":"ktv-test","hostname":"ktv-test.example.org","sender":"feedback@mail.example.org","namespace":"101"}
```

`npm run build` generates `wrangler.test.jsonc` at the project root. Deploy with `npx wrangler deploy --config wrangler.test.jsonc`. For production, set `target` to `production`, use a separate service name, hostname and rate limit namespace, and deploy with `wrangler.production.jsonc`. Automated builds reserve `main` for testing and `stable` for production. Store the recipient and API credentials in runtime secrets only.

Test builds tell search engines to exclude pages and static assets with `noindex` and omit the sitemap. Keep the pages crawlable so search engines can read that directive. Anyone with the URL can still visit the test site.

Everyone opens a PR to `main` from a working branch. Read the [contribution guide](CONTRIBUTING.en.md), configure a GitHub noreply email and run `git config --local core.hooksPath .githooks`. GitHub Actions scans each proposed commit and runs `npm run test:all` on an isolated HTTPS Worker. Resolve all conversations and pass `KTV full regression` and `KTV review policy`. An administrator must approve the latest commit unless an administrator opened the PR. The suite runs again on `main`. Only administrators may fast-forward `stable` to a commit verified on the test site.

**Optional room protection** is off by default. Local, NAS and other self-hosted installations need no Cloudflare account or Turnstile setup. When enabled, the first five new rooms or QR changes per public IP in a rolling ten-minute window need no challenge. Verification starts on the sixth attempt. After ten unchallenged starts and verification submissions combined, wait for a slot to reopen. Cancelling a code change preserves the invitation.

1. Create a Managed [Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) for each test and production hostname. Store its site key and secret key as Worker runtime secrets `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`. Set a separate `HOST_ACCESS_SECRET` per site, preferably 32 random bytes encoded as hex. Keep these values out of the repository and build environment.
2. Set the separate build variable `KTV_TURNSTILE=1` alongside the existing `KTV_DEPLOY_CONFIG`, rebuild and deploy. Missing required configuration blocks new rooms when enabled. If a required challenge is unavailable, try again later.
3. To disable protection, remove the build flag or set it to `0`, rebuild and deploy. Reopen the page after changing the flag.

The deployment script sets up Cloudflare’s `TRAFFIC_LIMIT` with the feedback namespace ID plus 1000000. Reserve both IDs per site. IP limits are approximate and counted at each edge location. See [Adjusting limits](#adjusting-limits) for defaults. Devices on the same network can share an IP. Established connections have separate message limits. Configure network-level protection with your hosting provider for larger traffic spikes.

### Viewing usage on Cloudflare

The test site displays a badge on the homepage, on the host screen and beside the phone connection status. Select the corresponding Worker in **Workers & Pages** to view each environment separately.

- **Metrics** shows requests, errors and CPU time. Production serves static pages directly, so Worker requests do not measure homepage visits. Filter the domain’s HTTP traffic analytics by hostname for broader traffic data.
- **Durable Objects → Pairing → Metrics** shows relay requests and duration. WebSocket metrics can lag. See the [metrics guide](https://developers.cloudflare.com/durable-objects/observability/metrics-and-analytics/).
- In **Observability → Logs**, open [Query Builder](https://developers.cloudflare.com/workers/observability/logs/workers-logs/), filter for the presence of `ktv`, select Count and group by `ktv`. Filter by `status = 429` for rate limits, or filter by `ktv = search` and group by `status` for search responses.
- **Workers Analytics Engine & Grafana**: Deployment configs automatically bind `METRICS` (dataset `<worker_name>_metrics`, 90-day retention outside the daily log quota), recording anonymous events, status codes, endpoint latency, upstream provider cache/quota outcomes, anonymous room occupancy, session duration/peak phones, and anonymous source-level playback/lyrics outcomes (`POST /api/event`, excluding room numbers, nicknames, song titles, and queries). Point Grafana Cloud's Altinity ClickHouse data source at Cloudflare's Analytics Engine SQL endpoint with a read-only Account Analytics API token and import [docs/grafana-dashboard.json](docs/grafana-dashboard.json) to monitor live occupancy, session retention, playback health, QPS, and errors without exposing any admin route on the site.

| `ktv` | When an event is counted |
| --- | --- |
| `screen` | A host opens an invitation channel, including reconnects, code rotation and reopening |
| `phone` | A phone establishes an encrypted relay, including reconnects and excluding invitation checks |
| `search` | A response from `/api/search`, including empty results and errors |
| `pair` | Pairing is rejected or rate limited. A 404 can also mean the screen is offline |
| `api`, `feedback`, `socket_error` | An error response from another API or feedback, or a relay socket error |

These counts cannot identify unique users or determine live room totals. Deployment disables invocation logs and tracing and redacts URL queries. Custom events contain only fixed categories and numeric status codes. Message bodies and individual progress updates are excluded. Cloudflare can attach request metadata and exception details. [Workers Free](https://developers.cloudflare.com/workers/platform/pricing/) includes 200,000 log events per day with three days of retention. Adjust `observability` in the [deployment configuration](scripts/deployment.mjs). The local example disables cloud logs by default.

### Verifying Changes

On first run, install the test browser with `npx playwright install chromium`. Run `npm test` for room logic and API unit tests, and `npm run test:browser` for the local preview.

The full regression suite uses two terminals. In the first terminal, start the local HTTPS Worker:

```sh
npm run build
npx wrangler dev --config wrangler.example.jsonc --local --local-protocol https --ip 127.0.0.1 --port 8848
```

For UI changes, check narrow phones, landscape, tablets, desktops and TVs using the [shared viewport list](test/viewports.mjs). Record results and gaps under `Responsive layout evidence` in the PR. For other changes explain why layout is unaffected.

In the second terminal, run `npm run test:all`. This includes `npm run test:worker`, which uses the pinned Wrangler package to run the host check in workerd with a local Siteverify fixture. No Cloudflare login or credentials are needed. Tests create temporary rooms covering multi-device pairing, permissions, queue conflicts, disconnects, expiry, responsive layouts, and UI controls. External players and search use mocked responses. You can also run `node test/covers.mjs` to verify live public metadata and real cover art (media and player requests are blocked).

## License

Code is licensed under the [GNU AGPL-3.0 License](LICENSE) (Copyright © 2026 Huawei Lin). Third-party cover art, videos, and music remain the property of their respective rights holders.
