import { queueLimit, onlineQueueLimit } from '../../shared/limits.js'
import { displayName, nameKey } from '../../shared/name.js'
import { media, providers, validArtwork } from '../../shared/media.js'

// Only the host owns this state. A peer identity is bound to its data channel.
export class Room {
  guests = new Map()
  tracks = []
  current = null
  queue = []
  history = []
  serial = 0
  sharedControls = true
  // The worker serializes commands. Reject conflicting edits based on the
  // same snapshot without losing unrelated additions from other guests.
  control = 0
  order = 0
  skipAfter = 0

  claimControl(peer, cmd) {
    if (!this.canControl(peer)) return '仅房主和管理员可控歌'
    if (!this.current || cmd.id !== this.current.seq) return '当前歌曲已切换'
    if (cmd.control !== this.control) return '播放状态已更新，请重试'
    this.control++
  }

  canControl(peer) {
    const guest = this.guests.get(peer)
    return peer === 'host' || Boolean(guest && (guest.admin || this.sharedControls))
  }

  connect(id, admin) {
    this.guests.set(id, { admin, name: '' })
  }

  playNext() {
    this.order++
    if (this.current) this.history = [this.current, ...this.history].slice(0, 30)
    this.current = this.queue.shift() ?? null
    // A second phone may already have received the new song ID by the
    // time its tap arrives. Debounce manual skips across that handoff.
    this.skipAfter = this.current ? performance.now() + 900 : 0
  }

  #rename(peer, guest, value) {
    const name = displayName(value)
    if (!name) return '请先填写昵称'
    const key = nameKey(name)
    for (const other of this.guests.values()) {
      if (guest !== other && nameKey(other.name) === key) return '昵称已被使用，请更换昵称'
    }
    guest.name = name
    for (const entry of [this.current, ...this.queue]) if (entry?.peer === peer) entry.name = name
  }

  #add(peer, guest, { id, value, artwork }) {
    if (guest && !guest.name) return '请先填写昵称'
    const extra = media(id, value)
    if (extra && !providers.includes(extra.provider)) return '此版本不支持自动接歌'
    if (extra?.provider === 'am' && validArtwork(artwork)) extra.artwork = artwork
    const existing = this.tracks.find((t) => t.id === id)
    const known = !!existing
    if (!known && !extra) return '未找到歌曲'
    if (this.current?.id === id || this.queue.some((t) => t.id === id)) return '歌曲已在歌单中'
    if (this.queue.length >= queueLimit) return '待播已满 ' + queueLimit + ' 首，请稍后再点。'
    if (extra && this.queue.filter((t) => media(t.id)).length >= onlineQueueLimit)
      return '在线歌曲已排满 ' + onlineQueueLimit + ' 首，请稍后再点'
    if (!known) this.tracks.push(extra)
    else if (extra?.artwork && !existing.artwork) existing.artwork = extra.artwork
    const entry = { id, peer, name: guest?.name || '房主', seq: ++this.serial }
    if (this.current) this.queue.push(entry)
    else this.current = entry
  }

  #editQueue(peer, { op, id, order }) {
    const i = this.queue.findIndex((item) => item.seq === id)
    if (i < 0) return '歌曲已不在队列'
    if (op === 'remove') {
      if (!this.canControl(peer) && this.queue[i].peer !== peer) return '仅可删除自己的待播歌曲'
      this.queue.splice(i, 1)
    } else {
      if (!this.canControl(peer)) return '仅房主和管理员可调整顺序'
      if (order !== this.order) return '待播顺序已变动，请重试'
      if (!i) return '已排在首位'
      const [item] = this.queue.splice(i, 1)
      this.queue.splice(op === 'top' ? 0 : i - 1, 0, item)
    }
    this.order++
  }

  apply(peer, cmd) {
    const guest = this.guests.get(peer)
    if (peer !== 'host' && !guest) return '请重新连接'
    const { op, id } = cmd
    if (op === 'share' && peer === 'host') {
      this.sharedControls = !!cmd.value
    } else if (op === 'name' && guest) return this.#rename(peer, guest, cmd.value)
    else if (op === 'add') return this.#add(peer, guest, cmd)
    else if (op === 'remove' || op === 'top' || op === 'up') return this.#editQueue(peer, cmd)
    else if ((op === 'next' && this.canControl(peer)) || (op === 'finished' && peer === 'host')) {
      if (!this.current || id !== this.current.seq) return '当前歌曲已切换'
      if (op === 'next' && performance.now() < this.skipAfter) return '切歌过于频繁，请稍后重试'
      if (peer !== 'host') {
        const error = this.claimControl(peer, cmd)
        if (error) return error
      }
      this.playNext()
    } else return '不支持此操作'
  }

  restore(saved) {
    if (!saved || !Array.isArray(saved.queue) || !Array.isArray(saved.history)) return
    if (Array.isArray(saved.media)) {
      for (const item of saved.media.slice(0, 1 + onlineQueueLimit + 30)) {
        const track = media(item?.id, item?.title)
        if (
          track &&
          providers.includes(track.provider) &&
          !this.tracks.some((t) => t.id === track.id)
        )
          this.tracks.push(track)
      }
    }
    const valid = new Set(this.tracks.map((t) => t.id))
    const restoreEntry = (item) => ({
      id: item.id,
      name: String(item.name || '歌友').slice(0, 16),
      peer: 'host',
      seq: ++this.serial,
    })
    this.sharedControls = saved.sharedControls !== false
    this.history = saved.history
      .slice(0, 30)
      .filter((item) => valid.has(item?.id))
      .map(restoreEntry)
    let online = 0
    for (const item of [saved.current, ...saved.queue.slice(0, queueLimit)]) {
      if (!valid.delete(item?.id)) continue
      if (this.current && media(item.id) && ++online > onlineQueueLimit) continue
      const entry = restoreEntry(item)
      if (!this.current) this.current = entry
      else this.queue.push(entry)
    }
  }

  snapshot() {
    const used = new Set([this.current, ...this.queue, ...this.history].map((t) => t?.id))
    this.tracks = this.tracks.filter((track) => !track.provider || used.has(track.id))
    return {
      tracks: this.tracks,
      current: this.current,
      queue: this.queue,
      history: this.history,
      count: this.guests.size,
      sharedControls: this.sharedControls,
      order: this.order,
      control: this.control,
    }
  }
}
