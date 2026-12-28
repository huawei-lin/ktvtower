import QRCode from 'qrcode'
import { listen } from './quick.js'
import { $, modal, close, toast } from '../ui.js'

function render(canvas, link) {
  QRCode.toCanvas(canvas, link, { scale: 10, margin: 4, errorCorrectionLevel: 'M' })
}

export async function copyInvite(current) {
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

export function invitations(register, session, changed) {
  const pin = $('pin')
  let url, stop, stalled
  function update(address) {
    if (url !== address) {
      if ($('shareText')?.value) close()
      url = address
      changed(url)
    }
    pin.hidden = !url
    if (url) render($('pinCode'), url)
    $('invite').lastChild.textContent = session.data.locked
      ? '已暂停加入'
      : url
        ? '放大二维码'
        : '邀请成员'
    if (!$('roomLink')) return
    $('roomLink').hidden = !url
    $('copyLink').disabled = !url
    if (url) render($('roomLink'), url)
    $('summary').textContent = url
      ? '多人可共用此码或邀请链接，请勿公开分享。'
      : stalled
        ? '邀请服务暂不可用，正在重试…'
        : '正在准备共享二维码…'
  }
  function start() {
    stalled = false
    update(null)
    if (session.data.locked) return
    try {
      stop = listen(register, session.data.token, (address) => {
        stalled = !address
        update(address)
      })
    } catch {
      stalled = true
      update(null)
    }
  }
  function configure(locked) {
    stop?.()
    session.data.locked = locked
    session.rotate()
    start()
    toast(locked ? '已暂停加入' : '二维码已更换，旧邀请失效')
  }
  function open() {
    if (session.data.locked) {
      $('settings').click()
      $('allowNew').focus()
      return
    }
    modal(
      '扫码点歌 · 房间 ' + session.data.number,
      '<p id="summary" class="help"></p><canvas id="roomLink" hidden aria-label="共享点歌码"></canvas>' +
        '<div class="actions"><button class="primary" id="copyLink">复制邀请链接</button></div>' +
        '<details><summary>邀请设置与隐私</summary><p class="help">点歌指令、歌单和歌词经网络加密转发。音视频由大屏直接播放。服务商可见 IP 和连接时间。</p>' +
        '<div class="actions"><button id="rotate">更换共享码</button></div></details>'
    )
    update(url)
    $('copyLink').onclick = () => copyInvite(() => url)
    $('rotate').onclick = () => configure(false)
  }
  pin.onclick = $('invite').onclick = open
  $('dialogQR').onclick = open
  start()
  return { stop: () => stop?.(), configure, url: () => url }
}
