import QRCode from 'qrcode'
import { listen } from './quick.js'
import { invite } from './pair.js'
import { $, modal, close, toast } from './ui.js'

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
    $('invite').lastChild.textContent = url ? '放大扫码' : '邀请朋友'
    if (!$('roomLink')) return
    $('roomLink').hidden = !url
    $('copyLink').disabled = !url
    if (url) render($('roomLink'), url)
    $('summary').textContent = url
      ? '连上大屏所在的 Wi-Fi，大家用手机扫同一个码就能点歌，无需输入房间号。'
      : !wanted
        ? '双向扫码不需要在线配对服务。每台手机单独配对一次。'
        : stalled
          ? '暂时连不上配对服务。已连接的朋友可以继续点歌，新朋友请用双向扫码。'
          : '正在准备共享二维码…'
  }
  function start() {
    stalled = false
    update(null)
    if (!wanted) return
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
  function open() {
    if (!wanted && location.protocol !== 'https:') return invite(register)
    modal(
      '扫码点歌 · 房间 ' + roomNumber,
      '<p id="summary" class="help"></p><canvas id="roomLink" hidden aria-label="共享点歌码"></canvas>' +
        '<div class="actions"><button class="primary" id="copyLink">复制邀请链接</button><button id="other">双向扫码</button></div>' +
        '<details><summary>隐私与入场设置</summary><p class="help">Cloudflare 只转交加密的配对消息，能看到 IP 和连接时间。点歌和歌词通过设备直连传递。请只把链接分享给在场的朋友。</p>' +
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
  return () => stop?.()
}
