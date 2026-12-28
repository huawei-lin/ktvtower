// Ephemeral silent PCM checks playback timing without bundling or requesting music.
export function silence() {
  const bytes = 8000 * 50
  const body = Buffer.alloc(44 + bytes)
  body.write('RIFF')
  body.writeUInt32LE(bytes + 36, 4)
  body.write('WAVEfmt ', 8)
  body.writeUInt32LE(16, 16)
  body.writeUInt16LE(1, 20)
  body.writeUInt16LE(1, 22)
  body.writeUInt32LE(8000, 24)
  body.writeUInt32LE(8000, 28)
  body.writeUInt16LE(1, 32)
  body.writeUInt16LE(8, 34)
  body.write('data', 36)
  body.writeUInt32LE(bytes, 40)
  body.fill(128, 44)
  return { body, contentType: 'audio/wav' }
}
export async function mockCatalog(p) {
  const json = ['测试甲', '测试乙', '测试丙'].map((title, i) => ({
    id: 'silence' + i,
    artist: '测试',
    title,
    duration: 50,
    lrc: '[00:00.00]标记 1\n[00:04.80]标记 2',
  }))
  await p.route('**/music/catalog.json', (r) => r.fulfill({ json }))
  await p.route('**/music/silence*.mp3', (r) => r.fulfill(silence()))
}
