import { Room } from './room.js'

const room = new Room()
const broadcast = (activity = false) =>
  postMessage({ type: 'state', activity, state: room.snapshot() })
onmessage = ({ data: { type, peer, cmd, admin, tracks, saved } }) => {
  switch (type) {
    case 'join':
      room.connect(peer, admin)
      break
    case 'leave':
      room.guests.delete(peer)
      break
    case 'library':
      room.tracks = tracks
      room.restore(saved)
      break
    case 'command': {
      if (['resume', 'pause', 'restart'].includes(cmd.op)) {
        const message = room.claimControl(peer, cmd)
        if (message) return postMessage({ type: 'notice', peer, message })
        postMessage({ type: 'control', cmd })
        break
      }
      const error = room.apply(peer, cmd)
      if (error) return postMessage({ type: 'notice', peer, message: error })
      if (cmd.op === 'top') postMessage({ type: 'notice', peer, message: '已顶到下一首' })
      if (cmd.op === 'remove') postMessage({ type: 'notice', peer, message: '已从待播列表移除' })
      if (cmd.op === 'add')
        postMessage({
          type: 'notice',
          peer,
          message: room.queue.length
            ? '已加入待播 · 第 ' + room.queue.length + ' 首'
            : '已点歌 · 即将播放',
        })
      // Playback completion and the nickname handshake happen without user input.
      return broadcast(cmd.op === 'name' ? cmd.id === 'edit' : cmd.op !== 'finished')
    }
    default:
      return
  }
  broadcast()
}
