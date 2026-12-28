import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import jsQR from 'jsqr'
import assert from 'node:assert/strict'
import { observe } from './controls.mjs'
import { identify, mockArt } from './phone.mjs'

const url = process.env.TEST_SITE || 'https://127.0.0.1:8848/'
const browser = await chromium.launch()
const context = await browser.newContext({
  ignoreHTTPSErrors: new URL(url).hostname === '127.0.0.1',
})
const host = await context.newPage()
const phone = await context.newPage()
const labels = [
  '天空出现白云',
  '城市交通信息',
  '今天测试画面',
  '本机识别文字',
  '这是数字标记',
  '显示不同内容',
  '校准程序运行',
  '结束测试画面',
]
const files = new Set()
let errors = []
try {
  await observe(host)
  await mockArt(host)
  await mockArt(phone)
  host.setDefaultTimeout(16000)
  host.on('pageerror', (e) => errors.push(e.message))
  await context.route('**/*', (r) => {
    const req = r.request(),
      target = new URL(req.url())
    if (target.origin === new URL(url).origin) {
      if (target.pathname.startsWith('/ocr/')) files.add(target.pathname)
      return r.continue()
    }
    if (target.origin === 'https://lrclib.net')
      return r.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: [
          {
            trackName: '晴天',
            artistName: '周杰伦',
            duration: 240,
            syncedLyrics: labels.map((l, i) => '[00:' + String(i * 2 + 10) + '.00]' + l).join('\n'),
          },
        ],
      })
    if (target.hostname === 'v.qq.com')
      return r.fulfill({
        contentType: 'text/html',
        body: `<body style="background:#111">模拟字幕测试<script>
       const emit=(action,args)=>parent.postMessage({type:'listen',playerSpecifyId:'ktvtower',action,args},new URL(location.href).searchParams.get('origin'))
       onmessage=e=>{if(e.data.action==='getDuration'){parent.postMessage({type:'send',action:'getDuration',seq:e.data.seq,value:240},e.origin);}}
       window.step=t=>emit('timeupdate',[{currentTime:t,duration:240}])
       parent.postMessage({type:'ready',playerSpecifyId:'ktvtower'},new URL(location.href).searchParams.get('origin'))
       setTimeout(()=>{emit('VIDEO_PLAYING');step(11)},250)
    </script>`,
      })
    if (req.method() !== 'GET' || req.resourceType() === 'media')
      errors.push('unexpected upload or media request')
    return r.abort()
  })
  // No desktop access. Only the generated synthetic canvas can enter this stream.
  await host.addInitScript(() => {
    if (window !== top) return
    let handle
    const media = navigator.mediaDevices
    media.setCaptureHandleConfig = (config) => {
      handle = config.handle
    }
    window.CropTarget = { fromElement: async (el) => el.id }
    window.mode = 'deny'
    media.getDisplayMedia = async (options) => {
      window.requested = options
      if (window.mode === 'deny') throw new DOMException('deny', 'NotAllowedError')
      const canvas = document.createElement('canvas')
      canvas.width = 1024
      canvas.height = 576
      const ctx = canvas.getContext('2d')
      window.draw = (text) => {
        ctx.fillStyle = '#181828'
        ctx.fillRect(0, 0, 1024, 576)
        ctx.font = '44px "WenQuanYi Zen Hei",sans-serif'
        ctx.textAlign = 'center'
        ctx.fillStyle = 'white'
        ctx.fillText(text, 512, 474)
      }
      draw('')
      const stream = canvas.captureStream(5)
      const track = (window.capture = stream.getVideoTracks()[0])
      track.getSettings = () => ({ displaySurface: 'browser' })
      track.getCaptureHandle = () => ({ handle: window.mode === 'wrong' ? 'other' : handle })
      track.cropTo = async (target) => {
        window.cropped = target
      }
      return stream
    }
  })
  await host.goto(url)
  await host.click('#createRoom')
  await host.waitForSelector('#pinCode:visible')
  const qr = PNG.sync.read(
    Buffer.from(
      await host.locator('#pinCode').evaluate((el) => el.toDataURL().split(',')[1]),
      'base64'
    )
  )
  await phone.goto(jsQR(qr.data, qr.width, qr.height).data)
  await identify(phone, '字幕测试')
  await phone.fill('#search', '晴天')
  await phone.getByRole('button', { name: /点歌 晴天 .*QQ 音乐/ }).click()
  await host.waitForSelector('#mvLyrics:visible')
  await phone.click('#lyricsTab')
  await phone.waitForSelector('#phoneLyrics.full')
  await host.click('#settings')
  assert.equal(files.size, 0)
  await host.click('#ocrToggle')
  await host.getByText(/未授权共享/).waitFor()
  await host.evaluate(() => (window.mode = 'wrong'))
  await host.click('#ocrToggle')
  await host.getByText(/其他画面不会/).waitFor()
  assert.equal(await host.evaluate(() => capture.readyState), 'ended')
  assert.equal(files.size, 0)
  await host.evaluate(() => (window.mode = 'self'))
  await host.click('#ocrToggle')
  await host.getByText(/正在比对字幕/).waitFor({ timeout: 32000 })
  assert.deepEqual(await host.evaluate(() => [requested.audio, window.cropped]), [
    false,
    'videoFrame',
  ])
  assert.equal(files.size, 4)
  await host.click('#close')
  await host.bringToFront()
  const mv = host.frames().find((f) => f.url().includes('v.qq.com'))
  for (let i = 0; i < labels.length; i++) {
    await host.evaluate((label) => draw(label), labels[i])
    for (const elapsed of [0, 0.5, 1, 1.5]) {
      await mv.evaluate((t) => step(t), 12 + 2 * i + elapsed)
      await host.waitForTimeout(515)
    }
  }
  await host.click('#settings')
  console.log('Local OCR', await host.textContent('#ocrStatus'), await host.textContent('#offset'))
  assert.match(await host.textContent('#ocrStatus'), /已根据画面字幕校准/)
  assert.match(await host.textContent('#offset'), /延后/)
  await host.click('#ocrToggle')
  assert.equal(await host.evaluate(() => capture.readyState), 'ended')
  await host.click('#late')
  assert.equal(await host.textContent('#offset'), '延后 0.5 秒')
  assert.match(await host.textContent('#offsetSong'), /晴天.*QQ 音乐/)
  await host.click('#close')
  await phone.click('#pick')
  await phone.fill('#search', '晴天')
  await phone.getByRole('button', { name: /点歌 晴天 .*YouTube/ }).click()
  await phone.getByText('已点 1').waitFor()
  await phone.click('[data-cmd=next]')
  await host.waitForSelector('iframe[src*="youtube-nocookie"]')
  await host.click('#settings')
  assert.equal(await host.textContent('#offset'), '原始时间')
  assert.ok(!(await host.evaluate(() => JSON.stringify(localStorage).includes('城市交通信息'))))
  assert.deepEqual(errors, [])
  console.log(
    'Passed real OCR with synthetic subtitles, simulated tab consent, privacy and per-play timing'
  )
} finally {
  if (!host.isClosed() && (await host.isVisible('#settings'))) {
    if (!(await host.isVisible('#end'))) await host.click('#settings')
    await host.click('#end')
    await host.click('#returnHome')
    await host.waitForSelector('#createRoom')
  }
  await browser.close()
}
