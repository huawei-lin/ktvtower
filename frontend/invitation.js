import QRCode from 'qrcode'
import { listen } from './quick.js'
import { invite } from './pair.js'
import { $, modal, toast } from './ui.js'

function render(canvas, link) {
  QRCode.toCanvas(canvas, link, { scale: 10, margin: 4, errorCorrectionLevel: 'M' })
}

export function invitations(register, session) {
  const roomNumber = session.data.number
  const pin = $('pin')
  let url,
    stop,
    stalled,
    wanted = location.protocol === 'https:' && location.hash !== '#offline'
  function update(address) {
    url = address
    pin.hidden = !url
    if (url) render($('pinCode'), url)
    $('invite').lastChild.textContent = session.data.locked
      ? '已暂停加入'
      : url
        ? '放大扫码'
        : '邀请朋友'
    if (!$('roomLink')) return
    $('roomLink').hidden = !url
    $('copyLink').disabled = !url
    if (url) render($('roomLink'), url)
    $('summary').textContent = url
      ? session.data.localOnly
        ? '仅限局域网直连。请连接大屏所在的 Wi-Fi 后扫码。'
        : '手机扫码或打开邀请链接就能点歌，使用移动网络也可以。请只分享给信任的朋友。'
      : !wanted
        ? '双向扫码不需要在线配对服务。每台手机单独配对一次。'
        : stalled
          ? '暂时连不上配对服务。已连接的朋友可以继续点歌，新朋友请用双向扫码。'
          : '正在准备共享二维码…'
  }
  function start() {
    stalled = false
    update(null)
    if (!wanted || session.data.locked) return
    try {
      stop = listen(register, session.data.token, !session.data.localOnly, (address) => {
        stalled = !address
        update(address)
      })
    } catch {
      stalled = true
      update(null)
    }
  }
  function configure(locked, localOnly) {
    stop?.()
    session.data.locked = locked
    session.data.localOnly = localOnly
    session.rotate(!wanted)
    start()
    toast(
      locked ? '已暂停新成员加入，已连接的朋友可以继续点歌' : '旧邀请已失效，已连接的朋友不受影响'
    )
  }
  function open() {
    if (session.data.locked) {
      $('settings').click()
      $('allowNew').focus()
      return
    }
    if (!wanted && location.protocol !== 'https:') return invite(register)
    modal(
      '扫码点歌 · 房间 ' + roomNumber,
      '<p id="summary" class="help"></p><canvas id="roomLink" hidden aria-label="共享点歌码"></canvas>' +
        '<div class="actions"><button class="primary" id="copyLink">复制邀请链接</button><button id="other">双向扫码</button></div>' +
        '<details><summary>隐私与入场设置</summary><p class="help">优先直连。跨网直连失败时，Cloudflare 会中转加密的点歌指令、歌单和歌词，不转发音频。服务商可见 IP 和连接时间。可在房间设置里限制跨网加入。</p>' +
        '<div class="actions"><button id="rotate">更换共享码</button><button id="toggle"></button></div></details>'
    )
    update(url)
    $('other').onclick = () => invite(register)
    $('copyLink').onclick = async () => {
      try {
        await navigator.clipboard.writeText(url)
        toast('邀请链接已复制')
      } catch {
        toast('复制失败，请让朋友直接扫码')
      }
    }
    $('rotate').disabled = !wanted
    $('rotate').onclick = () => {
      stop?.()
      session.rotate(false)
      start()
      toast('旧码已失效，已连接的朋友不受影响')
    }
    $('toggle').textContent = wanted ? '关闭在线配对' : '启用一次扫码'
    $('toggle').onclick = () => {
      stop?.()
      wanted = !wanted
      session.rotate(!wanted)
      history.replaceState(null, '', wanted ? location.pathname : location.pathname + '#offline')
      start()
      open()
    }
  }
  pin.onclick = $('invite').onclick = open
  $('dialogQR').onclick = open
  start()
  return { stop: () => stop?.(), configure }
}
