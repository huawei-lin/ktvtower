# Contributing to KTV Tower

[中文](CONTRIBUTING.md) · **English** · [Local development](README.md#quick-self-host--local-development)

Everyone, including administrators, contributes to `main` through pull requests. Identify the behaviors that your change affects before implementation. To change a rule, explain why, who is affected and how to migrate in an issue or draft PR. Update the contract, code, tests and both languages together.

## Before opening a PR

Write PR titles, descriptions and all commit messages in English. Follow the [PR template](.github/pull_request_template.md) in order. Explain the context, reproduction and expected behavior, root cause or rationale, impact, changes, test evidence, responsive layout evidence, risks and rollback. Put localized strings in backticks. For a feature, compare current and proposed flows. Give commands, environment, expected and actual results in addition to the checklist. Automated checks flag missing sections, common placeholders and obvious script mismatches. Reviewers verify the language and substance.

1. Branch from current `main`. Fork first if needed. Use Node.js 22.18 or newer, a GitHub `@users.noreply.github.com` commit email and `git config --local core.hooksPath .githooks`.
2. Describe the user flows and regression risks. Add a permanent automated regression test for every newly discovered issue in the same PR and include it in the full suite. Demonstrate failure before the fix and success afterwards. Reproduce compatibility issues in the affected runtime. Mock external services while preserving request construction and response handling. If reproduction fails, state the environment, observed behavior and verification limits.
3. **Share mockups before implementing UI changes.** Show affected pages and key states in an issue or draft PR, collect feedback and compare the result with real screenshots. Review every UI image in both READMEs and the rest of the repository. Refresh all affected screenshots in the same PR. Use fictional data and redact QR codes, invitations and personal information.
4. Follow the [local HTTPS instructions](README.md#verifying-changes). Run `npm run test:all` before committing and repeat the whole suite after fixes. Include relevant IDs, expected outcomes, tests and actual coverage in the [PR template](.github/pull_request_template.md). For member removal, cover ROOM and LIMIT, including seat reuse, rejoining with the original invite and revoking privileges.
5. Resolve discussions and pass `KTV full regression` and `KTV review policy`. An administrator must approve the latest revision unless an administrator opened the PR. New commits need fresh checks. Only administrators release `stable`.

## Acceptance criteria

See the [user guide](README.md) for behavior and [shared limits](shared/limits.js) for current settings. Check both the expected outcome and side effects. The table gives starting points for investigation.

| ID | Scope | Tests |
| --- | --- | --- |
| CODE | Modules | [architecture.test.mjs](test/architecture.test.mjs) |
| HOME | Devices and entry | [home.test.mjs](test/home.test.mjs), [layout.mjs](test/layout.mjs), [branding.mjs](test/branding.mjs) |
| ROOM | Invites and permissions | [network.mjs](test/network.mjs), [nickname.mjs](test/nickname.mjs), [network.test.mjs](test/network.test.mjs) |
| LIFE | Lifecycle | [session.test.mjs](test/session.test.mjs), [browser.mjs](test/browser.mjs) |
| QUEUE | Queue | [room.test.mjs](test/room.test.mjs), [browser.mjs](test/browser.mjs) |
| LIMIT | Capacity and throttling | [capacity.mjs](test/capacity.mjs), [room-capacity.mjs](test/room-capacity.mjs), [limits.test.mjs](test/limits.test.mjs), [host-access.test.mjs](test/host-access.test.mjs), [host-access.mjs](test/host-access.mjs), [host-access-runtime.mjs](test/host-access-runtime.mjs) |
| FIND | Catalog and search | [recommendations.test.mjs](test/recommendations.test.mjs), [search.test.mjs](test/search.test.mjs), [media.test.mjs](test/media.test.mjs) |
| PLAY | Players and reactions | [video.mjs](test/video.mjs), [apple.test.mjs](test/apple.test.mjs), [reactions.mjs](test/reactions.mjs), [danmaku.mjs](test/danmaku.mjs), [danmaku.test.mjs](test/danmaku.test.mjs) |
| SYNC | Lyrics and traffic | [playback-sync.test.mjs](test/playback-sync.test.mjs), [sheet.test.mjs](test/sheet.test.mjs), [lrclib.test.mjs](test/lrclib.test.mjs), [network.mjs](test/network.mjs) |
| DATA | Privacy and feedback | [usage.test.mjs](test/usage.test.mjs), [feedback.test.mjs](test/feedback.test.mjs), [commit.test.mjs](test/commit.test.mjs) |
| RELEASE | Updates and deployment | [updates.mjs](test/updates.mjs), [deployment.test.mjs](test/deployment.test.mjs), [browser.mjs](test/browser.mjs) |

### CODE · Code and documentation

Separate state, transport and rendering. Keep the homepage in `frontend/home`, the controller in `frontend/room`, the host’s queue worker in `backend/room` and online services in `backend/services`. Share code through `shared`. Avoid duplicated validation and import cycles. Include repeatable tests, update [Chinese](README.zh.md) and [English](README.md) documentation and keep both contribution guides aligned. Update both settings tables and boundary tests with changes to limits.

When adding, changing or retiring a feature, update both READMEs, the homepage FAQ, configuration notes, affected screenshots and tests in the same PR. Match the [provider list](shared/media.js) and document artwork services and legacy queue behavior separately. Maintainers also check the GitHub description and homepage link.

### HOME · Routes and devices

Use [shared routes](frontend/routes.js) on the current origin. Direct entry, refresh, return and dissolution must work on `/`, `/en`, `/screen` and `/remote`. Support complete legacy homepage invites. Switching languages while paused on the homepage preserves the room and connections.

Only computers create rooms. Phones and tablets explain the big-screen requirement when tapped. Keep the full KTV Tower name above the connection status. Only the test Worker injects the test badge on all three views. Keep the phone header and central playback entry visible on first use and after name entry. Restore the view and category without old scroll offsets. Respect intentional input and scrolling during keyboard dismissal. Explain important consequences and align settings checkboxes to the right of labels.

Only the host can switch the room language in screen settings. Update connected phones and apply the choice to new and reconnecting phones. Test room isolation, uninterrupted playback and open dialogs with unsaved input. Translate only interface copy. Do not translate song titles, names or lyrics when switching the UI language. See the [multi-device](test/browser.mjs) and [video](test/video.mjs) tests.

### ROOM · Invites and permissions

One scan or a complete shared `.x` invitation joins a room. Keep keys in URL fragments. Room numbers are for display only. Use encrypted WebSockets without LAN probes or WebRTC. Rotate keys on legacy LAN recovery while retaining queue and expiry.

Only the host grants or revokes administration. Reject client-supplied roles and drop privileges on disconnect. Serialize nickname acceptance in the room worker. Require a unique confirmed online name per room before queuing. Cover concurrent renames and cross-room isolation.

Hosts and administrators can remove regular members. Stop sending to them before disconnecting, release the seat and keep queued tracks and the current invitation. Allow deliberate rejoining. Locking blocks admission and reopening keeps the invite. Only manual host rotation invalidates the invite while preserving connections. Test both the invite dialog and Room settings. Keep the old invite until confirmation in settings and on cancellation or failed verification. Hide invites when locked, offline or expired.

Probe existing connections on foregrounding. Rejoining requires an encrypted host check. Code 4404 only indicates no matching host online. Allow retries after network failures. Test timeouts, late packets, the phone recovering first, OPEN sockets and orderly closure without disrupting a replacement.

### LIFE · Exit and recovery

Returning home pauses playback and preserves connections. Allow cancellation before dissolving. Confirmation clears local room data and disconnects phones without restoring on refresh. Isolate new rooms. Where supported, remember the room in the host browser for 1 hour after the latest valid action. Background saves, automatic playback, probes and progress must never renew the deadline.

Only confirmed nicknames persist as a phone preference. Revalidate on every join. Scope view, category, page and queue ownership tickets to this invitation and tab. Clear them on exit, dissolution or removal. Never store search text or administrative permission.

### QUEUE · Ordering and control

Play the first track immediately. Deduplicate simultaneous requests for the same version. Test editions, pending and history lists, pinning, moving up, deleting, skipping, replay and handover. Check sequence, permissions and queue revision on the host. Reject stale actions after deletion and handover.

Use accessible icon buttons for pinning, moving and deleting. The first item only supports deletion. Shared control allows removal of others’ pending items. With sharing off, regular guests can still remove their own songs, queue and react.

### LIMIT · Capacity and throttling

Keep room protection off by default. Self-hosted sites should load no Turnstile script. When enabled, test concurrent limits, grant expiry, cancelled code changes, missing configuration and service errors. Mock verification and never log credentials or invitations.

Allow 12 phones including administrators and unnamed connections, plus the host. Reject phone 13. Race for the last seat, reuse a released seat and keep one limit across invite rotation and reopening.

Allow 100 pending tracks including up to 24 online tracks. Exclude the current track and history. Test overflow, restore truncation, large packets and repeated input. Verify limits, recovery and continuity for pairing, APIs, feedback and room messages. Run stress checks only in isolated local environments.

### FIND · Recommendations and search

Group matching videos by artist and title when the search box is empty. Picks contains only Songs and Artists and defaults to Classics under Songs. Keep over 200 entries per song and artist category. Group all decades in chronological order in one row. Browse artists in Picks and support direct artist searches. Check every page, page restoration, lazy artwork without referrers and missing-image fallback. Typing filters locally. Choosing a song or artist in Picks performs the same online search as pressing Enter. Query enabled sources for regular and accompaniment versions concurrently, sending only needed keywords. Never crawl the catalog in the background.

Keep complete nonempty preset searches in host memory, separated by sources, mode, storefront and language. Clear on source change or dissolution. Deduplicate platform IDs, preserve versions and avoid repeated queries across filters. Classify accompaniment by public titles and catalogs. Check Chinese and English, duplicates, empty and partial responses, reload and 彩虹 伴奏. Cache normalized YouTube queries with a short cooldown on 403/429. Follow the [privacy disclosure](README.md#connection--privacy).

### PLAY · Players and reactions

Only admit video sources with reliable content-end events to search, discovery, enqueue and recovery. Prefer HD on ties and advance on player events. Validate window, origin and sequence or player ID. Test ads, errors, duplicate endings and stale windows. Skip retired sources when restoring rooms. Avoid desktop-player integration. New providers must meet isolation and end-event requirements.

Keep the full brand, aligned phone count, title, smaller requester separated by a middle dot, next song, settings, a single fullscreen control and an open-room QR code above the full-width MV. Show updates on a separate line without reloading the player.

Keep the phone share button in the upper right. Verify that the visible code on narrow phones and the copy button match the screen invite. Clear old invites on lock, rotation and disconnect. Group each setting with its description and separate adjacent rows.

The center phone tab opens a playback sheet. Close it with an outside tap, close button or Escape while preserving the view. Support pause and resume for audio and YouTube. Show actual read-only progress, omit fractions for unknown duration and clear stale progress. Check that playback controls appear directly in the sheet when allowed and hide immediately when permission is revoked. Verify mixed emoji and text, two right-to-left lanes, spacing under load, the host toggle and cleanup on track changes. Keep comment text out of storage and analytics.

Only authorized Apple Music playback supports interactions. Keep reactions on one accessible emoji row. Verify motion on both sides of the lyrics, sounds, throttling, reduced motion and unavailable audio in normal and fullscreen modes. Turning off Allow interactions must stop effects and clear queued messages. YouTube must explain the disabled controls and reject interactions. Check fullscreen, source switches and stale commands.

Load MusicKit on demand after explicit host login. Require an active subscription and reject previewOnly. Sign short-lived origin-bound tokens server-side with Web Crypto ES256. Keep private keys off clients. Center the current lyric with at most five lines on each side and verify phone sync.

### SYNC · Traffic and lyric calibration

Only the host queries LRCLIB when enabled and lyrics are missing. Send title and artist without cookies, referrer or cache. Verify title, artist and duration within two seconds. Accept timed lyrics only. Cancel on track change, disable or exit. Never persist lyrics, overlay extra lyrics on MVs or use screen capture.

Simplify Chinese for display and preserve Japanese text. Generate Jyutping tones and romaji on the device without sending lyrics to third parties. Run [language tests](test/lyric-script.test.mjs) and [reading tests](test/readings.mjs) for mixed scripts, slow or unavailable dictionaries, track changes, wrapping and two-phone alignment.

Send full lyrics in chunks on demand. Keep the phone lyric pane vertical and disable pinch zoom inside the lyric pane. Test horizontal and diagonal swipes, wrapped lines and gentle centering. Scroll by host line number and discard stale sheets on close, disconnect or track change. Send line changes immediately and use `lyricSyncSeconds` for long lines. The open playback sheet receives second or line changes. Stop continuous updates on other pages and in the background. Avoid periodic idle heartbeats. Test repeated lines, seeking, resume, older clients and message counts.

Only authorized phones adjust timing. Dragging suspends following and releasing selects the centered line. Confirm immediately with the left checkmark. Taps alone do nothing. Resume after about four seconds of inactivity. Keep half-second adjustment without reset or extra confirmation. Share offsets for this playback only without seeking or editing the catalog. Reject stale previews and subsequent changes to the same revision. Test two phones, long lines, pause, revocation and delayed commands.

### DATA · Privacy and authorization

Relay encrypted messages without retaining room content or building profiles. Distinguish local state, shared search caches, short-lived throttling, provider logs and voluntary feedback. Custom metrics contain fixed event categories and numeric status codes only.

Send feedback type, message and optional name and email. Never attach nicknames or invites. Keep the recipient in an environment secret and simulate delivery. Exclude secrets, real room data, unauthorized media, samples and temporary playback URLs from commits and PRs. Track only `wrangler.example.jsonc` for deployment configuration. Revoke exposed credentials immediately and notify maintainers privately.

### RELEASE · Compatibility and deployment

Hash entry points and imports. Keep legacy compatibility without importing unversioned scripts on new pages. Test stale caches, first creation, download failure, retry, repeated checks and integrity. Hot-update only compatible styles and side-effect-free presentation modules. Preserve player, connections and queue worker. Reload after validating runtime changes and bump the manifest schema for incompatible markup or protocols.

Apply updates while idle. Protect input, dialogs, administrators, locked rooms and reconnects. During playback keep a single reload button. Automatic screen reload waits for an empty current track and queue. Wait for the previous host connection to close and defer if another song arrives. Test pause, draining, frame identity, progress and queue continuity.

Verify the `main` test deployment and temporary-room flows before an administrator fast-forwards `stable` to the verified commit. Isolate Workers, rooms, limits and configuration. Disable workers_dev in production. Verify badges, routes, invites, dissolution and script hashes on both sites. Origin policies can yield different site versions.

## Evidence

Exercise each button, link, interactive area, input, shortcut and dialog. Check every repeated item and representative states. Update the [control audit](test/controls.mjs) alongside new controls. Never remove failing cases, fake interactions or skip assertions.

Cover first and repeated use, rapid actions, cancellation, invalid inputs, boundary values, permission denial, network loss, latency, recovery, sleep, expiry, missing dependencies, multiple roles and parallel rooms. State the limits of sampled combinations and concurrency tests.

For UI changes, use the [shared viewport list](test/viewports.mjs) for affected pages and key states. Include a narrow phone at 320×568, landscape at 667×375, tablets at 768×1024 and 1024×768, desktop at 1280×720 and TV at 1920×1080. Check both languages, long labels, rotation and resizing, keyboard focus, expanded and collapsed panels, disabled states, errors and update banners. Short screens may scroll vertically. Every control must be reachable and unobstructed, with readable labels and no horizontal panning. Inspect redacted screenshots and verify soft keyboards separately on real devices.

Add responsive browser regression tests in the same PR. In the required `Responsive layout evidence` section, list dimensions, states, actions, results, screenshot review and gaps. Distinguish browser emulation from hardware. For changes outside the UI, explain why layout is unaffected.

Use temporary rooms, isolated browsers, [silence](test/silence.mjs), synthetic lyrics and simulated players, email and subscriptions. Run `node test/covers.mjs` separately with media blocked. Distinguish fixtures from hardware verification. CI needs no deployment secrets or uploaded room screenshots. Reviewers check UX, authorization and real-device differences.
