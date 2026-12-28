import { Room } from './room.js'

const room = new Room()
const broadcast = () => postMessage({ type: 'state', state: room.snapshot() })
onmessage = ({ data: { type, peer, cmd, admin, tracks } }) => {
  switch (type) {
    case 'join':
      room.connect(peer, admin)
      break
    case 'leave':
      room.guests.delete(peer)
      break
    case 'library':
      room.tracks = tracks
      break
    case 'command': {
      if (['play', 'restart', 'volume'].includes(cmd.op)) {
        if ((peer === 'host' || room.guests.get(peer)?.admin) && room.current)
          postMessage({ type: 'control', cmd })
        return
      }
      const error = room.apply(peer, cmd)
      if (error) return postMessage({ type: 'notice', peer, message: error })
      if (cmd.op === 'add')
        postMessage({
          type: 'notice',
          peer,
          message: room.queue.length
            ? '已加入待播 · 第 ' + room.queue.length + ' 首'
            : '已点歌 · 即将播放',
        })
      break
    }
    default:
      return
  }
  broadcast()
}
