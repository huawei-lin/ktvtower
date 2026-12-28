// The phone only needs the text and the index chosen by the player's clock.
// Use a new revision when switching editions or turning captions off and back on.
export function lyricSource() {
  let rows,
    revision = 0
  return {
    update(next) {
      if (!next.length) {
        rows = null
        return
      }
      if (rows !== next) {
        rows = next
        revision++
      }
      return revision
    },
    send(peer, id) {
      if (!rows || id !== revision) return
      // 32 × 200 UTF-16 units, even fully JSON-escaped, fit a 64 KiB sealed frame.
      for (let start = 0; start < rows.length; start += 32) {
        const text = rows.slice(start, start + 32).map((row) => row.text)
        if (
          !peer.send({ type: 'sheet', id, start, text, last: start + text.length === rows.length })
        )
          break
      }
    },
  }
}

// One request per revision, only on the lyrics tab. Drop old data immediately
// on disconnect, on song change, or when the host turns captions off.
export function lyricInbox() {
  let id, text, complete
  return {
    select(next) {
      if (next === id) return
      id = next
      text = undefined
      complete = false
    },
    read(request) {
      if (id && !text && request(id)) text = []
      if (complete) return text
    },
    receive(msg) {
      if (
        !text ||
        complete ||
        msg.id !== id ||
        msg.start !== text.length ||
        !Array.isArray(msg.text) ||
        msg.text.length > 32 ||
        text.length + msg.text.length > 1500 ||
        msg.text.some((line) => typeof line !== 'string' || line.length > 200)
      )
        return
      text.push(...msg.text)
      complete = msg.last === true
      return complete
    },
  }
}
