import { Room } from './room.js'

const room = new Room()
let ready = false
const broadcast = (activity = false) =>
  postMessage({ type: 'state', activity, state: { ...room.snapshot(), ready } })
onmessage = ({ data: { type, peer, cmd, admin, tracks, saved, previous } }) => {
  switch (type) {
    case 'join':
      room.connect(peer, admin)
      break
    case 'manager':
      if (room.guests.has(peer)) room.guests.get(peer).admin = admin
      break
    case 'leave':
      room.guests.delete(peer)
      break
    case 'library':
      ready = true
      room.tracks = tracks
      room.restore(saved)
      break
    case 'command': {
      if (!ready && cmd.op === 'add')
        return postMessage({ type: 'notice', peer, message: '大屏正在连接，请稍候' })
      if (['resume', 'pause', 'restart'].includes(cmd.op)) {
        const message = room.claimControl(peer, cmd)
        if (message) return postMessage({ type: 'notice', peer, message })
        // Broadcast the incremented control token before dispatching playback so
        // phones receive the updated token before the player's paused/playing tick.
        broadcast()
        postMessage({ type: 'control', cmd })
        return
      }
      const error = room.apply(peer, cmd)
      if (cmd.op === 'name') {
        if (!error && previous && previous !== peer) {
          // Only a ticket verified by the host can rebind pending entries.
          for (const entry of [room.current, ...room.queue]) {
            if (entry?.peer === previous) {
              entry.peer = peer
              entry.name = room.guests.get(peer).name
            }
          }
        }
        postMessage({
          type: 'nameResult',
          peer,
          request: cmd.id,
          name: room.guests.get(peer)?.name,
          error,
        })
        if (error) return
      }
      if (error) return postMessage({ type: 'notice', peer, message: error })
      if (cmd.op === 'up') postMessage({ type: 'notice', peer, message: '已上移一位' })
      if (cmd.op === 'top') postMessage({ type: 'notice', peer, message: '已置顶' })
      if (cmd.op === 'remove') postMessage({ type: 'notice', peer, message: '已删除' })
      if (cmd.op === 'add')
        postMessage({
          type: 'notice',
          peer,
          message: room.queue.length ? '已加入待播 · 第 ' + room.queue.length + ' 首' : '即将播放',
        })
      if (cmd.op === 'next')
        postMessage({
          type: 'notice',
          peer: 'all',
          key: '{0} 切到了下一首',
          isHost: peer === 'host',
          actor: peer === 'host' ? '' : room.guests.get(peer)?.name || '',
        })
      return broadcast(cmd.op !== 'finished' && !(cmd.op === 'name' && cmd.id === 'restore'))
    }
    default:
      return
  }
  broadcast()
}
