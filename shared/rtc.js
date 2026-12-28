import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'

// Common SDP strings only, never a user's actual connection parameters.
// Both ends need this exact dictionary so version the pairing format.
const dictionary = strToU8(
  [
    'v=0',
    'o=- 0 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=extmap-allow-mixed',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    'a=candidate:0 1 udp 2122260223 host.local 9 typ host generation 0 ufrag ',
    ' network-cost 999',
    'a=ice-ufrag:',
    'a=ice-pwd:',
    'a=ice-options:trickle',
    'a=fingerprint:sha-256 ',
    'a=setup:actpass',
    'a=setup:active',
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
    '',
  ].join('\r\n')
)

// Complete, non-trickled SDP fits in a QR after compression. The fragment
// never travels in the HTTP request for the static page.
export function pack(id, sdp) {
  const bytes = deflateSync(strToU8(sdp), { level: 9, dictionary })
  return (
    '1.' +
    id +
    '.' +
    btoa(String.fromCharCode(...bytes))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '')
  )
}

export function unpack(raw, internet = false) {
  const value = raw
    .trim()
    .split(/#(?:join|reply)=/)
    .pop()
  if (!/^1\.[a-f0-9]{12}\.[\w-]{10,5000}$/.test(value)) throw Error('配对码格式不正确')
  const [, id, data] = value.split('.')
  const bytes = Uint8Array.from(atob(data.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0)
  )
  const sdp = strFromU8(inflateSync(bytes, { out: new Uint8Array(16384), dictionary }))
  if (
    !sdp.startsWith('v=0') ||
    !/^m=application /m.test(sdp) ||
    /^m=(?!application )/m.test(sdp) ||
    !/^a=candidate:/m.test(sdp) ||
    (internet
      ? /^a=candidate:(?!.* typ (?:host|srflx)\b)/m.test(sdp)
      : /^a=candidate:(?!.* typ host\b)/m.test(sdp))
  )
    throw Error('需要局域网数据通道')
  return { id, sdp }
}

async function gather(pc, description, internet) {
  await pc.setLocalDescription(description)
  if (pc.iceGatheringState !== 'complete')
    await new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        pc.removeEventListener('icegatheringstatechange', check)
        resolve()
      }
      const timer = setTimeout(done, internet ? 1200 : 5000)
      const check = () => {
        if (pc.iceGatheringState === 'complete') done()
      }
      pc.addEventListener('icegatheringstatechange', check)
    })
  const sdp = pc.localDescription?.sdp
  if (!sdp?.includes('a=candidate:')) throw Error('没有可用的局域网地址，请检查网络和浏览器权限')
  return sdp
}

export function link({ opened, received, closed }, internet = false) {
  const pc = new RTCPeerConnection({
    iceServers: internet ? [{ urls: 'stun:stun.cloudflare.com:3478' }] : [],
  })
  let dc,
    ended = false,
    timeout
  const stop = () => {
    if (ended) return
    ended = true
    clearTimeout(timeout)
    pc.close()
    closed()
  }
  pc.onconnectionstatechange = () => {
    clearTimeout(timeout)
    if (pc.connectionState === 'failed') stop()
    if (pc.connectionState === 'disconnected') timeout = setTimeout(stop, 15000)
  }
  const attach = (channel) => {
    if (dc || channel.label !== 'ktv') return channel.close()
    dc = channel
    dc.onopen = opened
    dc.onclose = stop
    dc.onmessage = (e) => {
      if (typeof e.data !== 'string' || e.data.length > 65535) return stop()
      let msg
      try {
        msg = JSON.parse(e.data)
      } catch {
        return stop()
      }
      if (msg && typeof msg === 'object') received(msg)
    }
  }
  return {
    stop,
    send(msg) {
      if (dc?.readyState !== 'open') return false
      if (dc.bufferedAmount > 512000) {
        stop()
        return false
      }
      dc.send(JSON.stringify(msg))
      return true
    },
    async invite(id) {
      attach(pc.createDataChannel('ktv'))
      return pack(id, await gather(pc, await pc.createOffer(), internet))
    },
    async join(raw) {
      const { id, sdp } = unpack(raw, internet)
      pc.ondatachannel = (e) => attach(e.channel)
      await pc.setRemoteDescription({ type: 'offer', sdp })
      return pack(id, await gather(pc, await pc.createAnswer(), internet))
    },
    async accept(id, raw) {
      const answer = unpack(raw, internet)
      if (answer.id !== id) throw Error('回执与本次邀请不匹配，请重新扫码')
      await pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp })
    },
  }
}
