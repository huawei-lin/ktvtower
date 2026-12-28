// Older screens do not advertise subscriptions. Older phones keep the
// original full feed until they explicitly request a different mode.
export function progressSubscription() {
  let peer, mode
  return {
    connect(connection, supported) {
      peer = supported ? connection : null
      mode = undefined
    },
    update(next) {
      if (!peer || next === mode) return
      if (peer.send({ op: 'watchProgress', value: next })) mode = next
    },
    disconnect() {
      peer = null
    },
  }
}

export function watchProgress(member, mode, peer, playback) {
  if (!['off', 'card', 'lyrics'].includes(mode) || member.progress === mode) return
  member.progress = mode
  if (mode !== 'off' && playback.type === 'tick') peer.send(playback)
}

export function publishPlayback(peers, members, previous, next, force) {
  const all =
    force ||
    previous.paused !== next.paused ||
    previous.idle !== next.idle ||
    previous.title !== next.title ||
    previous.browsing !== next.browsing
  if (!all && JSON.stringify(previous) === JSON.stringify(next)) return

  // Only the lyrics view needs subsecond positions for calibration.
  const cardChanged =
    previous.elapsed !== next.elapsed ||
    previous.duration !== next.duration ||
    previous.lyric !== next.lyric
  for (const [id, peer] of peers) {
    const mode = members.get(id)?.progress ?? 'lyrics'
    if (all || mode === 'lyrics' || (mode === 'card' && cardChanged)) peer.send(next)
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
