import { danmakuChars, danmakuCooldownMs } from '../../shared/limits.js'
import { $ } from '../ui.js'
import { label } from './language.js'
import { commentText } from './danmaku.js'

export function danmakuInput(submit) {
  const input = $('commentText')
  const send = $('sendComment')
  const status = $('commentStatus')
  const group = $('interactions')
  let mode,
    pending,
    timer,
    request = 0
  function render() {
    const count = Array.from(input.value.trim()).length
    $('commentCount').textContent = count + ' / ' + danmakuChars
    $('commentCount').classList.toggle('overLimit', count > danmakuChars)
    input.readOnly = pending === 'sending'
    send.disabled = group.disabled || !!pending || !commentText(input.value)
    if (group.disabled) {
      label(
        $('reactionHint'),
        mode === 'youtube'
          ? '为遵守 YouTube 播放器规则，弹幕和表情互动仅在播放 Apple Music 或 Spotify 时开放。'
          : '房主已关闭互动'
      )
      return
    }
    label(
      $('reactionHint'),
      count || document.activeElement === input ? '点表情加入弹幕' : '点表情发特效，点输入框可组合'
    )
  }
  function reset(next) {
    mode = next
    group.hidden = !mode
    group.disabled = mode !== 'open'
    $('commentCount').hidden = group.disabled
    request++
    clearTimeout(timer)
    pending = null
    input.value = ''
    status.textContent = ''
    render()
  }
  function ack(msg) {
    if (msg.request !== request || !['sending', 'queued'].includes(pending)) return
    clearTimeout(timer)
    if (msg.status === 'queued') {
      pending = 'queued'
      input.value = ''
      label(status, '已排队，等待上屏')
    } else if (msg.status === 'shown') {
      if (pending === 'sending') input.value = ''
      pending = 'cooldown'
      label(status, '已上屏 · {0} 秒后可再发', Math.ceil(danmakuCooldownMs / 1000))
      timer = setTimeout(() => {
        pending = null
        status.textContent = ''
        render()
      }, danmakuCooldownMs)
    } else {
      pending = null
      label(status, '未能发送，请稍后重试')
    }
    render()
  }
  input.onfocus = input.onblur = render
  // Keep the caret and keyboard in place when a tap inserts the first emoji.
  $('reactions').onpointerdown = (event) => {
    if (document.activeElement === input && event.target.closest('button')) event.preventDefault()
  }
  input.oninput = () => {
    if (!pending) status.textContent = ''
    render()
  }
  $('commentForm').onsubmit = (event) => {
    event.preventDefault()
    if (send.disabled) return
    const id = ++request
    if (!submit(commentText(input.value), id)) {
      label(status, '未能发送，请稍后重试')
      return
    }
    pending = 'sending'
    input.blur()
    label(status, '发送中…')
    timer = setTimeout(() => ack({ request: id, status: 'timeout' }), 8000)
    render()
  }
  input.onkeydown = (event) => {
    if (event.key === 'Enter' && event.isComposing) event.preventDefault()
  }
  reset()
  return {
    reset,
    ack,
    insert(symbol) {
      if (group.disabled) return true
      if (!input.value.trim() && document.activeElement !== input) return false
      if (input.readOnly) return true
      input.setRangeText(symbol, input.selectionStart, input.selectionEnd, 'end')
      input.focus()
      input.oninput()
      return true
    },
  }
}
