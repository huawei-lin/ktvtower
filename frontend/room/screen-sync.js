import { $ } from '../ui.js'
import { subtitleMatcher } from './subtitle-match.js'

const promptText = '仅共享当前标签页。字幕在本机识别，不采集声音，不上传画面。'
const unavailable = '此浏览器不支持标签页区域识别。请在电脑上使用新版 Chrome 或 Edge。'

// The video element is never attached to the page. Only draw after the browser
// confirms self-capture AND applies the crop to the embedded player.
export function screenSync(changed) {
  let session,
    notice,
    handle,
    player,
    sheet,
    seq,
    match,
    offset = 0,
    manual = false
  function display() {
    if (!$('ocrToggle')) return
    const enabled = $('lrclib').checked
    const supported = !!handle
    $('ocrBar').hidden = $('ocrStatus').hidden = !enabled
    $('ocrToggle').disabled = !supported
    $('ocrToggle').textContent = session ? '停止' : '开启'
    $('ocrStatus').textContent = !supported ? unavailable : notice || promptText
  }
  function stop(reason = '') {
    const old = session
    session = null
    notice = reason
    if (old) {
      clearTimeout(old.timer)
      old.stream?.getTracks().forEach((t) => t.stop())
      if (old.video) old.video.srcObject = null
      old.engine?.terminate()
      offset = 0
      match = null
      changed()
    }
    display()
  }
  function status() {
    if (!session?.engine) return
    notice = manual
      ? '本曲已手动调整，下一首恢复自动校准。'
      : !player
        ? '已开启，等待播放 MV。'
        : !sheet?.length
          ? '已开启，等待匹配同步歌词。'
          : session.matched
            ? '已根据画面字幕校准本曲。'
            : '正在比对字幕，匹配前保留原始时间。'
    display()
  }
  function update(next, rows, number) {
    if (seq !== number) {
      seq = number
      manual = false
    }
    const current = rows.length ? rows : null
    if (next !== player || sheet !== current) {
      player = next
      sheet = current
      offset = 0
      match = null
      if (session) session.matched = false
      status()
    }
    return offset
  }
  function override(value) {
    manual = value
    offset = 0
    match = null
    if (session) session.matched = false
    status()
  }
  async function start() {
    const job = (session = {})
    notice = '请选择当前 KTV Tower 标签页。'
    display()
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        audio: false,
        video: { displaySurface: 'browser', frameRate: { ideal: 4, max: 6 } },
        preferCurrentTab: true,
        surfaceSwitching: 'exclude',
        monitorTypeSurfaces: 'exclude',
      })
      if (session !== job) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      job.stream = stream
      const [track] = stream.getVideoTracks()
      if (
        track?.getSettings().displaySurface !== 'browser' ||
        track.getCaptureHandle?.()?.handle !== handle ||
        !track.cropTo
      ) {
        return stop('请仅选择当前 KTV Tower 标签页，其他画面不会用于识别。')
      }
      track.onended = () => {
        if (session === job) stop()
      }
      track.oncapturehandlechange = () => {
        if (session === job && track.getCaptureHandle()?.handle !== handle) stop()
      }
      const target = await CropTarget.fromElement($('videoFrame'))
      if (session !== job) return
      await track.cropTo(target)
      if (session !== job) return
      notice = '正在加载本地中文识别模型…'
      display()
      const { default: ocr } = await import('tesseract.js')
      if (session !== job) return
      const worker = await ocr.createWorker(['chi_sim', 'chi_tra'], 1, {
        workerPath: '/ocr/worker.min.js',
        workerBlobURL: false,
        corePath: '/ocr/core.wasm.js',
        langPath: '/ocr',
        cacheMethod: 'none',
        errorHandler: () => {
          if (session === job) stop('识别模型加载失败，请重试。')
        },
      })
      if (session !== job) return worker.terminate()
      job.engine = worker
      await worker.setParameters({ tessedit_pageseg_mode: '6' })
      if (session !== job) return
      const video = (job.video = document.createElement('video'))
      video.muted = true
      video.playsInline = true
      video.srcObject = stream
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      status()
      await video.play()
      while (session === job) {
        if (track.readyState === 'ended' || track.getCaptureHandle()?.handle !== handle)
          return stop()
        if (
          !manual &&
          player?.timed &&
          !player.paused &&
          sheet &&
          !document.hidden &&
          !$('panel').open &&
          video.readyState >= 2 &&
          !track.muted
        ) {
          if (!match) match = subtitleMatcher(sheet)
          const read = match
          const time = player.position
          const w = video.videoWidth,
            h = video.videoHeight
          // Stay inside the lower subtitle band, above the transport controls.
          canvas.width = 1024
          canvas.height = Math.max(1, Math.min(420, Math.round((1024 * h * 0.32) / w)))
          ctx.drawImage(video, 0, h * 0.63, w, h * 0.32, 0, 0, canvas.width, canvas.height)
          const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const pixels = image.data
          let ink = 0
          for (let i = 0; i < pixels.length; i += 4) {
            const bright = pixels[i] > 178 && pixels[i + 1] > 178 && pixels[i + 2] > 145
            if (bright) ink++
            pixels[i] = pixels[i + 1] = pixels[i + 2] = bright ? 0 : 255
          }
          if (ink > 200 && ink < pixels.length * 0.045) {
            ctx.putImageData(image, 0, 0)
            const { data } = await worker.recognize(canvas)
            if (session !== job) return
            if (read === match && !player.paused && data.confidence >= 45) {
              const delta = read(data.text, time)
              if (delta !== undefined) {
                job.matched = true
                offset = delta
                status()
                changed()
              }
            }
          }
          ctx.clearRect(0, 0, canvas.width, canvas.height)
        }
        await new Promise((resolve) => {
          job.timer = setTimeout(resolve, 400)
        })
      }
    } catch (e) {
      if (session === job)
        stop(
          e?.name === 'NotAllowedError'
            ? '未授权共享，已保留原始时间。'
            : '暂时无法识别字幕，请检查共享授权和浏览器支持。'
        )
    }
  }
  function bind() {
    if (
      !handle &&
      window.CropTarget &&
      navigator.mediaDevices?.getDisplayMedia &&
      navigator.mediaDevices.setCaptureHandleConfig
    ) {
      try {
        const id = crypto.randomUUID()
        navigator.mediaDevices.setCaptureHandleConfig({
          handle: id,
          permittedOrigins: [location.origin],
        })
        handle = id
      } catch {}
    }
    $('ocrToggle').onclick = () => (session ? stop() : start())
    display()
  }
  return { update, bind, stop, override }
}
