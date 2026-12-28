// Only the host owns this state. A peer identity is bound to its data channel.
export class Room {
  guests = new Map()
  tracks = []
  current = null
  queue = []
  history = []
  serial = 0

  connect(id, admin) {
    this.guests.set(id, { admin, name: '歌友' + ++this.serial })
  }

  playNext() {
    if (this.current) this.history = [this.current, ...this.history].slice(0, 30)
    this.current = this.queue.shift() ?? null
  }

  apply(peer, cmd) {
    const guest = this.guests.get(peer)
    if (peer !== 'host' && !guest) return '请重新配对'
    const owner = !guest || guest.admin
    const { op, id } = cmd
    if (op === 'name' && guest) {
      guest.name = String(cmd.value).trim().slice(0, 16) || guest.name
    } else if (op === 'add') {
      if (!this.tracks.some((t) => t.id === id)) return '未找到歌曲'
      if (this.current?.id === id || this.queue.some((t) => t.id === id)) return '这首歌已点过'
      const entry = { id, peer, name: guest?.name || '房主', seq: ++this.serial }
      if (this.current) this.queue.push(entry)
      else this.current = entry
    } else if (op === 'remove' || op === 'top') {
      const i = this.queue.findIndex((item) => item.seq === id)
      if (i < 0) return '歌曲已不在队列'
      if (!owner && (op === 'top' || this.queue[i].peer !== peer)) return '仅房主可操作'
      const [item] = this.queue.splice(i, 1)
      if (op === 'top') this.queue.unshift(item)
    } else if (owner && op === 'next') this.playNext()
    else return '不支持此操作'
  }

  snapshot() {
    return {
      tracks: this.tracks,
      current: this.current,
      queue: this.queue,
      history: this.history,
      count: this.guests.size,
    }
  }
}
