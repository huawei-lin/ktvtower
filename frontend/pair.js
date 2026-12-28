import QRCode from 'qrcode'
import jsQR from 'jsqr'
import { link } from '../shared/rtc.js'
import { $, modal, close, toast } from './ui.js'

function uid() {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) =>
    x.toString(16).padStart(2, '0')
  ).join('')
}

function drawCode(value) {
  const canvas = $('code')
  const side = QRCode.create(value, { errorCorrectionLevel: 'M' }).modules.size
  QRCode.toCanvas(canvas, value, {
    errorCorrectionLevel: 'M',
    margin: 4,
    scale: Math.max(4, Math.floor(700 / side)),
  })
  canvas.hidden = false
  $('copy').onclick = async () => {
    $('manual').open = true
    $('output').select()
    try {
      await navigator.clipboard.writeText(value)
      toast('已复制')
    } catch {
      toast('请手动复制选中的文字')
    }
  }
  $('output').value = value
}

const copyArea =
  '<textarea id="output" rows="2" readonly aria-label="配对信息"></textarea><div class="actions"><button id="copy">复制</button></div>'

export function invite(onConnect, admin = false) {
  let active = true,
    connected = false,
    applying = false,
    stream,
    frame,
    timer
  const id = uid()
  function stopCamera() {
    clearTimeout(frame)
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
  }
  const dispose = () => {
    active = false
    clearTimeout(timer)
    stopCamera()
    if (!connected) peer?.stop()
  }
  let peer, handle
  modal(
    admin ? '配对房主手机' : '邀请朋友',
    '<div class="steps"><span class="here">1　手机扫电脑</span><span>2　电脑扫手机</span></div>' +
      '<p class="help" id="steps">连上同一 Wi-Fi，用手机相机扫描下方二维码。</p>' +
      '<canvas hidden id="code" aria-label="邀请二维码"></canvas>' +
      '<video hidden playsinline muted id="camera"></video>' +
      '<div role="status" id="status">正在生成本次邀请…</div>' +
      '<div class="actions"><button class="primary" id="scan" disabled>打开摄像头扫手机</button><button id="refresh">换一张码</button></div>' +
      '<details id="manual"><summary>没有摄像头？手动配对</summary><p class="help">把邀请发给朋友，让对方打开链接，复制手机上的配对码发回来。</p>' +
      copyArea +
      '<textarea id="input" rows="2" aria-label="回执" placeholder="在这里粘贴手机发回的配对码"></textarea><div class="actions"><button id="accept">连接这台手机</button></div></details>' +
      (admin
        ? '<p class="help">房主码能控制播放。请先暂停投屏，只用自己的手机扫码。</p>'
        : '<p class="help">一次只连一台手机。连接成功后，再点「邀请朋友」添加下一位。</p>'),
    dispose
  )
  const status = $('status')
  $('refresh').onclick = () => invite(onConnect, admin)
  try {
    peer = link({
      opened() {
        if (!active) return
        connected = true
        handle = onConnect(id, admin, peer)
        close()
        toast(admin ? '房主手机已连接，可以遥控播放了' : '手机已连接，朋友可以点歌了')
      },
      received: (msg) => handle?.message(msg),
      closed() {
        if (connected) handle?.leave()
        else if (active) status.textContent = '未连接，请检查 Wi-Fi 后换一张码'
      },
    })
  } catch {
    status.textContent = '浏览器不支持 WebRTC，请使用新版浏览器'
    return
  }
  const accept = async (raw) => {
    if (!active || applying) return
    applying = true
    try {
      await peer.accept(id, raw)
      if (!active) return
      stopCamera()
      $('camera').hidden = true
      $('scan').disabled = true
      status.textContent = '已识别配对码，正在连接手机…'
      timer = setTimeout(() => {
        status.textContent =
          '还没连上。请确认两台设备在同一 Wi-Fi，避开访客网络，再点「换一张码」。'
      }, 12000)
    } catch (e) {
      applying = false
      status.textContent = e.message.includes('回执')
        ? '这张码已失效。请用手机重新扫电脑上的二维码。'
        : '没认出配对码，请让手机完整显示二维码后再试。'
    }
  }
  $('accept').onclick = () => accept($('input').value)
  $('scan').onclick = async () => {
    if (stream) {
      stopCamera()
      $('camera').hidden = true
      $('code').hidden = false
      $('scan').textContent = '打开摄像头扫手机'
      $('steps').textContent = '连上同一 Wi-Fi，用手机相机扫描下方二维码。'
      $('steps').previousElementSibling.classList.remove('second')
      status.textContent = '手机上出现配对码后，点击下方按钮。'
      return
    }
    const video = $('camera'),
      button = $('scan')
    button.disabled = true
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, facingMode: 'user' },
        audio: false,
      })
      if (!active) {
        media.getTracks().forEach((t) => t.stop())
        return
      }
      stream = media
      video.srcObject = stream
      await video.play()
      if (!active) return
      $('code').hidden = true
      video.hidden = false
      button.textContent = '返回上一步'
      $('steps').previousElementSibling.classList.add('second')
      $('steps').textContent = '把手机上的配对码对准电脑摄像头。'
      status.textContent = '请让整个二维码进入画面，保持片刻。'
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const sample = () => {
        if (!stream) return
        const { width: w, height: h } = canvas
        ctx.drawImage(video, 0, 0)
        const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, {
          inversionAttempts: 'dontInvert',
        })
        if (code) accept(code.data)
        frame = setTimeout(sample, 180)
      }
      sample()
    } catch {
      stopCamera()
      if (active) {
        status.textContent = '摄像头未开启。请允许浏览器访问摄像头，或在下方粘贴配对码。'
        $('manual').open = true
      }
    } finally {
      button.disabled = false
    }
  }
  peer
    .invite(id)
    .then((code) => {
      if (!active) return
      const local =
        location.protocol === 'file:' ||
        ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
      const url = local ? code : location.href.split('#')[0] + '#join=' + code
      drawCode(url)
      if (local) {
        $('steps').textContent =
          '在另一台设备打开同一网页，点「房间已开启 → 加入其他房间」，粘贴下方的邀请。'
        $('manual').open = true
      }
      status.textContent = local
        ? '当前网页仅本机可用。跨设备扫码请使用 HTTPS 网站。'
        : '手机上出现配对码后，点击下方按钮。'
      $('scan').disabled = false
    })
    .catch((e) => {
      status.textContent = e.message
    })
}

export function connect(raw, client) {
  let connected = false,
    active = true,
    peer
  modal(
    '还差一步，就能点歌',
    '<p class="help">请房主在电脑上点「打开摄像头扫手机」，然后把下面的配对码对准电脑摄像头。</p>' +
      '<canvas id="code" hidden aria-label="回执二维码"></canvas><div id="status" role="status">正在生成配对码…</div>' +
      '<details id="manual"><summary>电脑扫不到？复制配对码</summary><p class="help">把这段文字发给房主，粘贴到电脑的「手动配对」中。</p>' +
      copyArea +
      '</details>',
    () => {
      active = false
      if (!connected) peer?.stop()
    }
  )
  const status = $('status')
  try {
    peer = link({
      opened() {
        if (!active) return
        connected = true
        close()
        client.open(peer)
      },
      received: client.message,
      closed() {
        if (connected) client.leave()
        else if (active) status.textContent = '无法连接，请在同一 Wi-Fi 下重新扫码'
      },
    })
    peer
      .join(raw)
      .then((value) => {
        if (!active) return
        drawCode(value)
        status.textContent = '等待电脑扫码，请保持屏幕常亮。'
      })
      .catch(() => {
        status.textContent = '无法读取邀请，请检查局域网权限或重新扫码'
      })
  } catch {
    status.textContent = '此浏览器不支持 WebRTC'
  }
}
