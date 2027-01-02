// A seeded dusk panorama drawn locally. No remote images, fonts or animation loop.
export function landscape(canvas, album = false) {
  const c = canvas.getContext('2d')
  const W = canvas.width,
    H = canvas.height
  let seed = 23046
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const gradient = (from, to, colors) => {
    const g = c.createLinearGradient(0, from * H, 0, to * H)
    colors.forEach(([at, color]) => g.addColorStop(at, color))
    return g
  }
  const box = (color, x, y, w, h) => {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  const glow = (x, y, r, scale, color) => {
    c.save()
    c.translate(x, y)
    c.scale(1, scale)
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r)
    g.addColorStop(0, color)
    g.addColorStop(1, 'transparent')
    box(g, -r, -r, r * 2, r * 2)
    c.restore()
  }
  const horizon = Math.round(H * 0.727)
  const moonX = W * (album ? 0.57 : 0.775),
    moonY = H * (album ? 0.38 : 0.246)
  box(
    gradient(0, 0.74, [
      [0, '#0c1029'],
      [0.27, '#242454'],
      [0.55, '#534585'],
      [0.77, '#955d99'],
      [0.91, '#fb9493'],
      [1, '#ffd2a9'],
    ]),
    0,
    0,
    W,
    H
  )
  glow(W * 0.23, H * 0.67, W * 0.52, 0.34, '#ff918d88')
  for (let i = 0; i < (W * H) / 1800; i++) {
    const x = rand() * W,
      y = rand() ** 1.55 * H * 0.56,
      r = ((0.45 + rand() ** 6 * 1.9) * H) / 1250
    c.globalAlpha = rand() * 0.75 + 0.12
    box('#ffeaff', x, y, r, r)
    if (r > H / 620) glow(x, y, r * 5, 1, '#dfd5ff8a')
  }
  c.globalAlpha = 1
  for (const [a, b] of [
    [0.14, 0.26],
    [0.62, 0.15],
    [0.91, 0.35],
  ]) {
    const x = a * W,
      y = b * H
    const g = c.createLinearGradient(x, y, x + W * 0.06, y - H * 0.032)
    g.addColorStop(0, '#ffffffbb')
    g.addColorStop(1, 'transparent')
    c.strokeStyle = g
    c.lineWidth = H * 0.001
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(x + W * 0.06, y - H * 0.032)
    c.stroke()
  }
  const r = H * (album ? 0.155 : 0.037)
  glow(moonX, moonY, r * 4.5, 1, '#ffe1cc37')
  glow(moonX, moonY, r * 1.85, 1, '#ffe5ce44')
  c.fillStyle = '#fff2e3'
  c.beginPath()
  c.arc(moonX, moonY, r, 0, Math.PI * 2)
  if (!album) {
    c.moveTo(moonX + r, moonY - r * 0.42)
    c.arc(moonX + r * 0.34, moonY - r * 0.42, r * 0.93, 0, Math.PI * 2)
  }
  // Draw a crescent without cutting through the underlying sky.
  if (!album) {
    const mask = document.createElement('canvas')
    mask.width = mask.height = Math.ceil(2 * r + 4)
    const ctx = mask.getContext('2d')
    for (const [dx, dy] of [
      [0, 0],
      [0.33, -0.34],
    ]) {
      ctx.fillStyle = '#fff0dd'
      ctx.beginPath()
      ctx.arc(r + 2 + r * dx, r + 2 + r * dy, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalCompositeOperation = 'destination-out'
    }
    c.drawImage(mask, moonX - r - 2, moonY - r - 2)
  } else c.fill()
  // Thin windblown streaks of cloud
  for (let i = 0; i < 46; i++) {
    let x = rand() * W,
      y = (0.41 + rand() * 0.27) * H
    const len = W * (0.025 + rand() * 0.12)
    for (let j = 0; j < 30; j++) {
      const u = rand() - 0.5
      c.globalAlpha = rand() * 0.055
      box(
        '#ffc9bf',
        x + u * len,
        y + u * H * 0.012 + rand() * H * 0.014,
        len * rand(),
        rand() * H * 0.0025
      )
    }
  }
  c.globalAlpha = 1
  // Ridgelines use octave noise over a hand-authored silhouette.
  const ridge = (points, color, rough, trees = 0) => {
    const samples = [13, 31, 67, 151, 359, 810].map((n) =>
      Array.from({ length: n + 2 }, () => rand() - 0.5)
    )
    for (let x = 0; x < W; x++) {
      const t = x / W
      const i = points.findIndex(([at]) => at > t)
      const [start, a] = points[i - 1],
        [end, b] = points[i]
      let h = a + (b - a) * ((t - start) / (end - start))
      samples.forEach((s, j) => {
        const f = t * (s.length - 2),
          k = Math.floor(f)
        h += (rough * (1 - j * 0.17) * (s[k] + (s[k + 1] - s[k]) * (f - k))) / Math.pow(1.48, j)
      })
      const y = Math.floor(h * H)
      if (y >= horizon) continue
      box(color, x, y, 1, horizon - y)
      if (trees && rand() < 0.27) {
        const ht = H * trees * (0.12 + rand() ** 3)
        for (let j = 0; j < ht; j++) {
          const w = j * 0.19 * (0.45 + rand() * 0.55)
          box(color, x - w, y - ht + j, w * 2 + 1, 2)
        }
      }
    }
  }
  ridge(
    [
      [0, 0.49],
      [0.17, 0.62],
      [0.31, 0.59],
      [0.35, 0.622],
      [0.44, 0.602],
      [0.56, 0.66],
      [0.72, 0.59],
      [0.79, 0.62],
      [1, 0.47],
    ],
    '#995e8b',
    0.054
  )
  ridge(
    [
      [0, 0.59],
      [0.15, 0.55],
      [0.31, 0.66],
      [0.45, 0.64],
      [0.55, 0.686],
      [0.66, 0.625],
      [0.7, 0.648],
      [0.87, 0.548],
      [1, 0.57],
    ],
    '#67487c',
    0.046
  )
  ridge(
    [
      [0, 0.51],
      [0.14, 0.604],
      [0.19, 0.59],
      [0.27, 0.66],
      [0.45, 0.685],
      [0.52, 0.75],
      [0.62, 0.68],
      [0.78, 0.615],
      [0.82, 0.64],
      [1, 0.49],
    ],
    '#44376c',
    0.032,
    0.008
  )
  ridge(
    [
      [0, 0.532],
      [0.09, 0.575],
      [0.18, 0.66],
      [0.36, 0.7],
      [0.39, 0.717],
      [0.6, 0.77],
      [0.72, 0.665],
      [0.84, 0.64],
      [0.94, 0.55],
      [1, 0.585],
    ],
    '#292654',
    0.031,
    0.014
  )
  ridge(
    [
      [0, 0.57],
      [0.07, 0.65],
      [0.16, 0.686],
      [0.245, 0.718],
      [0.58, 0.832],
      [0.79, 0.685],
      [0.89, 0.654],
      [1, 0.565],
    ],
    '#161833',
    0.018,
    0.027
  )
  // Reflect the shoreline in shallow ripples using an offscreen slice
  // instead of self-copying the live canvas on every scanline.
  const reflectH = Math.max(0, Math.min(horizon, H - horizon))
  if (reflectH > 0) {
    const water = document.createElement('canvas')
    water.width = W
    water.height = reflectH
    water.getContext('2d').drawImage(canvas, 0, horizon - reflectH, W, reflectH, 0, 0, W, reflectH)
    for (let i = 0; i < reflectH; i++) {
      const dx = (rand() - 0.5) * (3 + i * 0.15)
      c.drawImage(water, 0, reflectH - 1 - i, W, 1, dx - 20, horizon + i, W + 40, 1)
      for (let j = 0; j < 6; j++)
        box(rand() > 0.6 ? '#ffc2ab33' : '#14132822', rand() * W, horizon + i, rand() * W * 0.09, 1)
    }
  }
  box(
    gradient(0.68, 1, [
      [0, '#0d0b2200'],
      [0.2, '#0b0a243d'],
      [0.66, '#0b0b22ed'],
      [1, '#080919'],
    ]),
    0,
    0,
    W,
    H
  )
  box(
    gradient(0, 0.7, [
      [0, '#0a0a1b66'],
      [0.5, '#1b103026'],
      [1, '#25142f00'],
    ]),
    0,
    0,
    W,
    H
  )
}
