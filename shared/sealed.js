// Only the public room ID goes in the WebSocket path. The QR fragment
// additionally carries the AES key, which never goes to the relay.
export const random = (n) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) =>
    x.toString(16).padStart(2, '0')
  ).join('')
const utf8 = new TextEncoder()
export async function box(secret) {
  if (!/^[a-f0-9]{64}$/.test(secret)) throw Error('Invalid key')
  const key = await crypto.subtle.importKey(
    'raw',
    Uint8Array.from(secret.match(/../g), (x) => parseInt(x, 16)),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt']
  )
  const options = (iv, label) => ({ name: 'AES-GCM', iv, additionalData: utf8.encode(label) })
  return {
    async seal(label, text) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const data = await crypto.subtle.encrypt(options(iv, label), key, utf8.encode(text))
      return btoa(String.fromCharCode(...iv, ...new Uint8Array(data)))
    },
    async open(label, packet) {
      const data = Uint8Array.from(atob(packet), (c) => c.charCodeAt(0))
      const plain = await crypto.subtle.decrypt(
        options(data.slice(0, 12), label),
        key,
        data.slice(12)
      )
      return new TextDecoder().decode(plain)
    },
  }
}
