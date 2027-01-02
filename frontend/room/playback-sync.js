import { lyricSyncSeconds } from '../../shared/limits.js'

// Older screens do not advertise subscriptions. Older phones keep the
// original full feed until they explicitly request a different mode.
export function progressSubscription() {
  let peer, mode, byLine
  return {
    connect(connection, supported) {
      peer = supported ? connection : null
      byLine = supported === 2
      mode = undefined
    },
    update(next) {
      if (next === 'lines' && !byLine) next = 'lyrics'
      if (!peer || next === mode) return
      if (peer.send({ op: 'watchProgress', value: next })) mode = next
    },
    disconnect() {
      peer = null
    },
  }
}

export function watchProgress(member, mode, peer, playback) {
  if (!['off', 'card', 'lyrics', 'lines'].includes(mode) || member.progress === mode) return
  member.progress = mode
  member.lastProgress = playback.position ?? playback.elapsed
  if (mode !== 'off' && playback.type === 'tick') peer.send(playback)
}

export function publishPlayback(peers, members, previous, next, force) {
  if (!peers.size) return
  const all =
    force ||
    previous.interaction !== next.interaction ||
    previous.paused !== next.paused ||
    previous.idle !== next.idle ||
    previous.title !== next.title ||
    previous.browsing !== next.browsing
  if (!all && JSON.stringify(previous) === JSON.stringify(next)) return

  // The visible card still shows whole seconds, even over the lyrics tab.
  const cardChanged =
    previous.elapsed !== next.elapsed ||
    previous.duration !== next.duration ||
    previous.lyric !== next.lyric
  // The screen still checks every player event. Never delay a new line,
  // even when its text is identical or it starts in the same second.
  const position = next.position ?? next.elapsed
  const prior = previous.position ?? previous.elapsed
  const lineChanged =
    previous.sheet !== next.sheet ||
    previous.lineIndex !== next.lineIndex ||
    previous.timingVersion !== next.timingVersion ||
    previous.duration !== next.duration ||
    previous.lyric !== next.lyric ||
    Number.isFinite(position) !== Number.isFinite(prior) ||
    position < prior ||
    position - prior > 1
  for (const [id, peer] of peers) {
    const member = members.get(id)
    const mode = member?.progress ?? 'lyrics'
    if (mode === 'lines') {
      const due = position - member.lastProgress >= lyricSyncSeconds
      if (!all && !lineChanged && !due) continue
      member.lastProgress = position
      peer.send(next)
    } else if (all || mode === 'lyrics' || (mode === 'card' && cardChanged)) peer.send(next)
  }
}

// The phone list uses a separate members message. Joining or leaving by
// itself should not resend an unchanged catalog and queue to every phone.
export function queuePublisher() {
  const initialized = new WeakSet()
  let previous
  return (peers, state, playback) => {
    const snapshot = JSON.stringify({ ...state, count: undefined })
    for (const peer of peers.values()) {
      const first = !initialized.has(peer)
      if (!first && snapshot === previous) continue
      peer.send({ type: 'state', state })
      if (first && playback?.type === 'tick') peer.send(playback)
      initialized.add(peer)
    }
    previous = snapshot
  }
}
