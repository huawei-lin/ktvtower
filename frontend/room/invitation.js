import { createElement, QrCode } from 'lucide'
import { authorizeHost, hostCheckEnabled } from './host-access.js'
import { random } from '../../shared/sealed.js'
import { label, tr } from './language.js'
import QRCode from 'qrcode'
import { listen } from './quick.js'
import { $, modal, close, toast } from '../ui.js'

function render(canvas, link) {
  QRCode.toCanvas(canvas, link, { scale: 10, margin: 4, errorCorrectionLevel: 'M' })
}

export function shareInvitation(current) {
  const url = current()
  if (!url) return toast('邀请暂不可用，请联系房主')
  modal(
    '邀请成员',
    `<div id="phoneInvitation">
      <canvas id="phoneQR" aria-label="扫码点歌"></canvas>
      <p class="help">扫码加入房间，请勿公开分享。</p>
      <button class="primary" id="phoneCopy">复制邀请链接</button>
    </div>`,
    () => $('phoneInvitation').remove()
  )
  const canvas = $('phoneQR')
  render(canvas, url)
  // Keep the full resolution bitmap but let the dialog size the displayed code.
  canvas.removeAttribute('style')
  $('phoneCopy').onclick = () => copyInvite(current)
}

async function copyInvite(current) {
  const url = current()
  if (!url) return toast('邀请暂不可用，请联系房主')
  try {
    await navigator.clipboard.writeText(url)
    toast(url === current() ? '邀请链接已复制' : '邀请已更改，请重新复制')
  } catch {
    if (url !== current()) return
    modal(
      '复制邀请链接',
      '<p class="help">复制失败，请手动复制下方链接。请勿公开分享。</p><textarea id="shareText" aria-label="邀请链接" rows="5" readonly></textarea>',
      () => {
        $('shareText').value = ''
      }
    )
    $('shareText').value = url
    $('shareText').select()
  }
}

function setupCodeChange(rotate) {
  const open = $('settingsRotate')
  const confirm = $('confirmRotate')
  const cancel = $('cancelRotate')
  const group = $('rotateConfirm')
  const allow = $('allowNew')
  open.prepend(createElement(QrCode))
  function show(asking) {
    open.parentElement.hidden = asking
    group.hidden = !asking
    open.setAttribute('aria-expanded', String(asking))
    if (asking) cancel.focus()
    else open.focus()
  }
  open.onclick = () => show(true)
  cancel.onclick = () => show(false)
  group.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      if (!cancel.disabled) show(false)
    }
  }
  confirm.onclick = async () => {
    if (confirm.disabled || group.hidden || !allow.checked) return
    allow.disabled = cancel.disabled = confirm.disabled = true
    try {
      await rotate()
    } finally {
      allow.disabled = cancel.disabled = confirm.disabled = false
      if (open.isConnected && $('panel').open) show(false)
    }
  }
  return () => {
    open.disabled = !allow.checked
    if (!allow.checked && !group.hidden) show(false)
    label(
      $('rotateHint'),
      allow.checked ? '旧邀请将失效，已连接的成员不受影响。' : '请先开启「允许新成员加入」。'
    )
  }
}

export function invitations(register, session, changed) {
  const pin = $('pin')
  const seats = new Set()
  let url, listener, problem, checking
  function update(address) {
    if (url !== address) {
      if ($('shareText')?.value) close()
      url = address
      changed(url)
    }
    pin.hidden = !url
    if (url) render($('pinCode'), url)
    label($('invite').lastChild, session.data.locked ? '已暂停加入' : '邀请成员')
    if (!$('roomLink')) return
    $('roomLink').hidden = !url
    $('copyLink').disabled = !url
    $('retryInvite').hidden = !problem || problem === 'offline'
    if (url) render($('roomLink'), url)
    label(
      $('summary'),
      url
        ? '多人可共用此码或邀请链接，请勿公开分享。'
        : problem === 'offline'
          ? '大屏已离线，联网后将自动恢复邀请。'
          : problem
            ? '正在恢复邀请连接，房间和歌单已保留。'
            : '正在准备共享二维码…'
    )
  }
  function start() {
    problem = null
    update(null)
    if (session.data.locked) return
    listener = listen(
      register,
      session.data.token,
      (address, reason) => {
        problem = reason
        update(address)
      },
      seats
    )
  }
  function setLocked(locked) {
    if (locked === session.data.locked) return
    listener?.stop()
    listener = null
    session.data.locked = locked
    session.save()
    start()
    toast(locked ? '已暂停加入' : '已重新开放加入')
  }
  async function checkAccess(token, rotating) {
    if (checking) return false
    const buttons = [$('rotate'), $('retryInvite'), $('confirmRotate')].filter(Boolean)
    checking = true
    for (const button of buttons) button.disabled = true
    try {
      const allowed = await authorizeHost(token.slice(0, 32), rotating)
      return allowed && buttons[0].isConnected && $('panel').open
    } finally {
      checking = false
      for (const button of buttons) button.disabled = false
    }
  }
  async function rotate() {
    if (session.data.locked || checking) return
    const token = random(48)
    if (hostCheckEnabled() && !(await checkAccess(token, true))) return
    listener?.stop()
    session.rotate(token)
    start()
    toast('二维码已更换，旧邀请失效')
  }
  function open() {
    if (session.data.locked) {
      $('settings').click()
      $('allowNew').focus()
      return
    }
    modal(
      tr('扫码点歌 · 房间 {0}', session.data.number),
      '<p id="summary" role="status" class="help"></p><canvas id="roomLink" hidden aria-label="共享点歌码"></canvas>' +
        '<div class="actions"><button hidden id="retryInvite">立即重试</button><button class="primary" id="copyLink">复制邀请链接</button></div>' +
        '<details><summary>邀请设置与隐私</summary><p class="help">点歌指令、歌单和歌词经网络加密转发。音视频由大屏直接播放。服务商可见 IP 和连接时间。</p>' +
        '<p class="help">更换后，原二维码和邀请链接失效，已连接的成员不受影响。</p>' +
        '<div class="actions"><button id="rotate">更换二维码</button></div></details>'
    )
    update(url)
    $('retryInvite').onclick = async () => {
      // Only a deliberate retry can replace an expired or cleared grant.
      if (hostCheckEnabled() && !(await checkAccess(session.data.token, false))) return
      listener?.retry()
    }
    $('copyLink').onclick = () => copyInvite(() => url)
    $('rotate').onclick = rotate
  }
  pin.onclick = $('invite').onclick = open
  $('dialogQR').onclick = open
  start()
  return {
    stop(waitForClose) {
      const old = listener
      listener = null
      if (waitForClose) update(null)
      return old?.stop(waitForClose)
    },
    release(peer) {
      // The socket can still be flushing its final removal notice.
      seats.delete(peer)
    },
    resume() {
      if (!listener) start()
    },
    setLocked,
    setupCodeChange: () => setupCodeChange(rotate),
    copy: () => copyInvite(() => url),
    url: () => url,
  }
}
