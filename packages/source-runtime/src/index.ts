import type {
  ProviderId,
  Quality,
  SourceRuntimeStatus,
  SourceScriptInfo,
  TrackRef
} from '@neteasehub/shared'
import { PREVIEW_QUALITY_ORDER, QUALITY_ORDER } from '@neteasehub/shared'

export interface RuntimeRequest {
  type: 'request'
  requestKey: string
  data: {
    source: ProviderId
    action: 'musicUrl' | 'lyric' | 'pic'
    info: Record<string, unknown>
  }
}

export interface RuntimeResponse {
  type: 'response'
  requestKey: string
  ok: boolean
  result?: { type?: Quality; url?: string; lyric?: string; headers?: Record<string, string> }
  error?: string
}

export interface RuntimeStatusMessage {
  type: 'status'
  status: SourceRuntimeStatus
}

export type RuntimeMessage = RuntimeRequest | RuntimeResponse | RuntimeStatusMessage

export interface ResolvedAudio {
  url: string
  quality: Quality
  scriptId: string
  scriptName: string
  headers?: Record<string, string>
}

export function sourceQualities(
  preference: 'auto' | Quality,
  capabilities: Quality[] | undefined,
  purpose: 'upload' | 'preview'
): Quality[] {
  if (preference !== 'auto') {
    return capabilities?.includes(preference) ? [preference] : []
  }
  return (purpose === 'preview' ? PREVIEW_QUALITY_ORDER : QUALITY_ORDER).filter(quality =>
    capabilities?.includes(quality)
  )
}

export function selectSources(
  scripts: SourceScriptInfo[],
  provider: ProviderId
): SourceScriptInfo[] {
  return scripts
    .filter(script => script.enabled && script.capabilities?.[provider]?.length)
    .slice()
    .sort((left, right) => left.priority - right.priority)
}

export function scriptRequest(
  requestKey: string,
  track: TrackRef,
  quality: Quality
): RuntimeRequest {
  return {
    type: 'request',
    requestKey,
    data: {
      source: track.provider,
      action: 'musicUrl',
      info: {
        type: quality,
        musicInfo: track.native
      }
    }
  }
}

export function trackRequest(
  requestKey: string,
  track: TrackRef,
  action: 'lyric' | 'pic'
): RuntimeRequest {
  return {
    type: 'request',
    requestKey,
    data: {
      source: track.provider,
      action,
      info: { musicInfo: track.native }
    }
  }
}

function encodeScript(script: string): string {
  const bytes = new TextEncoder().encode(script)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export interface SourceRuntimeLibraries {
  forge?: string
  pako?: string
}

export function buildSourceRuntimeHtml(
  script: SourceScriptInfo,
  libraries: SourceRuntimeLibraries = {}
): string {
  const info = {
    id: script.id,
    name: script.name,
    description: script.description ?? '',
    version: script.version ?? '',
    author: script.author ?? '',
    homepage: script.homepage ?? ''
  }
  const encoded = encodeScript(script.script ?? '')
  const cryptoLibrary = libraries.forge
    ? `<script>${libraries.forge.replace(/<\/script/gi, '<\\/script')}</script>`
    : ''
  const zlibLibrary = libraries.pako
    ? `<script>${libraries.pako.replace(/<\/script/gi, '<\\/script')}</script>`
    : ''
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body>
${cryptoLibrary}
${zlibLibrary}
<script>
(function () {
  const eventNames = { request: 'request', inited: 'inited', updateAlert: 'updateAlert' }
  const allEvents = Object.values(eventNames)
  const scriptInfo = ${JSON.stringify(info)}
  const actions = { kw:['musicUrl'], kg:['musicUrl'], tx:['musicUrl'], wy:['musicUrl'], mg:['musicUrl'], local:['musicUrl','lyric','pic'] }
  const qualities = ['128k','320k','flac','flac24bit']
  let handler = null
  let inited = false
  let updateAlerted = false
  const pending = new Map()
  const post = value => window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(value))
  const status = (next, message, capabilities) => post({ type:'status', status:{ scriptId:scriptInfo.id, status:next, message, capabilities: capabilities || {} } })
  const b64ToBytes = value => Uint8Array.from(atob(value), char => char.charCodeAt(0))
  const bytesToText = value => new TextDecoder().decode(value)
  const bytesToBinary = value => {
    let binary = ''
    const bytes = value instanceof Uint8Array ? value : new Uint8Array(value)
    const chunk = 0x8000
    for (let index = 0; index < bytes.length; index += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunk))
    }
    return binary
  }
  const binaryToBytes = value => {
    const bytes = new Uint8Array(value.length)
    for (let index = 0; index < value.length; index++) bytes[index] = value.charCodeAt(index)
    return bytes
  }
  const toBase64 = value => {
    let binary = ''
    const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value)
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary)
  }
  const md5 = value => {
    const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value)
    const paddedLength = (((bytes.length + 8) >> 6) + 1) * 64
    const buffer = new Uint8Array(paddedLength)
    buffer.set(bytes)
    buffer[bytes.length] = 0x80
    const bits = bytes.length * 8
    const view = new DataView(buffer.buffer)
    view.setUint32(paddedLength - 8, bits >>> 0, true)
    view.setUint32(paddedLength - 4, Math.floor(bits / 0x100000000), true)
    const shifts = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21]
    let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476
    const words = new Int32Array(16)
    for (let offset = 0; offset < paddedLength; offset += 64) {
      for (let index = 0; index < 16; index++) words[index] = view.getInt32(offset + index * 4, true)
      let a = a0, b = b0, c = c0, d = d0
      for (let index = 0; index < 64; index++) {
        let f, word
        if (index < 16) { f = (b & c) | (~b & d); word = index }
        else if (index < 32) { f = (d & b) | (~d & c); word = (5 * index + 1) % 16 }
        else if (index < 48) { f = b ^ c ^ d; word = (3 * index + 5) % 16 }
        else { f = c ^ (b | ~d); word = (7 * index) % 16 }
        const constant = Math.floor(Math.abs(Math.sin(index + 1)) * 0x100000000) | 0
        const sum = (a + f + constant + words[word]) | 0
        const shifted = (sum << shifts[index]) | (sum >>> (32 - shifts[index]))
        a = d; d = c; c = b; b = (b + shifted) | 0
      }
      a0 = (a0 + a) | 0
      b0 = (b0 + b) | 0
      c0 = (c0 + c) | 0
      d0 = (d0 + d) | 0
    }
    const output = new DataView(new ArrayBuffer(16))
    output.setInt32(0, a0, true)
    output.setInt32(4, b0, true)
    output.setInt32(8, c0, true)
    output.setInt32(12, d0, true)
    return Array.from(new Uint8Array(output.buffer), byte => byte.toString(16).padStart(2, '0')).join('')
  }
  const streamBuffer = async (bytes, direction) => {
    if (globalThis.pako) {
      return direction === 'inflate' ? globalThis.pako.inflate(new Uint8Array(bytes)) : globalThis.pako.deflate(new Uint8Array(bytes))
    }
    const Stream = direction === 'inflate' ? window.DecompressionStream : window.CompressionStream
    if (!Stream) throw new Error('当前 WebView 不支持 zlib 流式解压')
    const input = new Blob([bytes]).stream()
    const transformed = input.pipeThrough(new Stream('deflate'))
    return new Uint8Array(await new Response(transformed).arrayBuffer())
  }
  const lx = {
    EVENT_NAMES: eventNames,
    version: '2.0.0',
    env: 'mobile',
    currentScriptInfo: { ...scriptInfo, rawScript: '' },
    request(url, options, callback) {
      if (!/^https?:\\/\\//i.test(String(url))) {
        callback(new Error('仅允许 HTTP/HTTPS 请求'))
        return () => undefined
      }
      const controller = new AbortController()
      const headers = { ...(options && options.headers || {}) }
      let body = options && options.body
      if (options && options.form) {
        body = new URLSearchParams(Object.entries(options.form).map(([key,value]) => [key,String(value)])).toString()
        headers['Content-Type'] = 'application/x-www-form-urlencoded'
      }
      fetch(url, {
        method: (options && options.method) || 'GET',
        headers,
        body,
        signal: controller.signal
      }).then(async response => {
        const buffer = await response.arrayBuffer()
        const text = bytesToText(new Uint8Array(buffer))
        let parsed = text
        try { parsed = JSON.parse(text) } catch {}
        const result = {
          statusCode: response.status,
          statusMessage: response.statusText,
          headers: Object.fromEntries(response.headers.entries()),
          bytes: buffer.byteLength,
          raw: new Uint8Array(buffer),
          body: parsed
        }
        callback(null, result, parsed)
      }).catch(error => callback(error instanceof Error ? error : new Error(String(error))))
      return () => controller.abort()
    },
    send(eventName, data) {
      return new Promise((resolve, reject) => {
        if (!allEvents.includes(eventName)) return reject(new Error('不支持的事件: ' + eventName))
        if (eventName === eventNames.inited) {
          if (inited) return reject(new Error('音源脚本已经初始化'))
          inited = true
          const capabilities = {}
          const sources = data && data.sources || {}
          for (const source of Object.keys(actions)) {
            const input = sources[source]
            if (!input || input.type !== 'music') continue
            if (!actions[source].every(action => input.actions && input.actions.includes(action))) continue
            const supported = qualities.filter(quality => input.qualitys && input.qualitys.includes(quality))
            if (supported.length) capabilities[source] = supported
          }
          status('ready', undefined, capabilities)
          return resolve()
        }
        if (eventName === eventNames.updateAlert) {
          if (updateAlerted) return reject(new Error('更新提示只能调用一次'))
          updateAlerted = true
          return resolve()
        }
      })
    },
    on(eventName, callback) {
      if (eventName !== eventNames.request) return Promise.reject(new Error('不支持的事件: ' + eventName))
      handler = callback
      return Promise.resolve()
    },
    utils: {
      crypto: {
        md5,
        aesEncrypt(buffer, mode, key, iv) {
          if (!globalThis.forge) throw new Error('AES 运行库尚未加载')
          const normalized = String(mode || 'aes-128-cbc').toLowerCase()
          const parts = normalized.split('-')
          const algorithm = parts[0] === 'des' ? 'DES' : 'AES'
          const blockMode = (parts[parts.length - 1] || 'cbc').toUpperCase()
          const cipher = globalThis.forge.cipher.createCipher(algorithm + '-' + blockMode, bytesToBinary(key))
          if (blockMode === 'ECB') cipher.start()
          else cipher.start({ iv: bytesToBinary(iv || new Uint8Array(algorithm === 'AES' ? 16 : 8)) })
          cipher.update(globalThis.forge.util.createBuffer(bytesToBinary(buffer)))
          cipher.finish()
          return binaryToBytes(cipher.output.getBytes())
        },
        rsaEncrypt(buffer, key) {
          if (!globalThis.forge) throw new Error('RSA 运行库尚未加载')
          let publicKey
          const text = String(key || '')
          if (text.includes('BEGIN')) {
            publicKey = globalThis.forge.pki.publicKeyFromPem(text)
          } else {
            publicKey = globalThis.forge.pki.publicKeyFromAsn1(
              globalThis.forge.asn1.fromDer(globalThis.forge.util.decode64(text.replace(/\\s+/g, '')))
            )
          }
          const size = Math.ceil(publicKey.n.bitLength() / 8)
          const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
          if (bytes.length > size) throw new Error('RSA 明文长度超过密钥长度')
          const padded = new Uint8Array(size)
          padded.set(bytes, size - bytes.length)
          return binaryToBytes(publicKey.encrypt(bytesToBinary(padded), 'RAW'))
        },
        randomBytes(size) {
          const bytes = new Uint8Array(size)
          crypto.getRandomValues(bytes)
          return bytes
        }
      },
      buffer: {
        from(value, encoding) {
          return encoding === 'base64' ? b64ToBytes(value) : new TextEncoder().encode(String(value))
        },
        bufToString(value, encoding) {
          if (encoding === 'base64') return toBase64(value)
          return bytesToText(new Uint8Array(value))
        }
      },
      zlib: {
        inflate(value) { return streamBuffer(value, 'inflate') },
        deflate(value) { return streamBuffer(value, 'deflate') }
      }
    }
  }
  Object.defineProperty(globalThis, 'lx', { value: lx, writable: false, configurable: false })
  window.__neteaseHubDispatch = async function (message) {
    if (!message || !message.requestKey) return
    try {
      if (!handler) throw new Error('音源脚本未注册 request 处理器')
      const response = await handler(message.data)
      let result
      if (message.data.action === 'musicUrl') {
        const url = typeof response === 'string' ? response : response && response.url
        if (typeof url !== 'string' || !/^https?:\\/\\//.test(url)) throw new Error('音源返回的播放地址无效')
        const headers = response && typeof response === 'object' && response.headers && typeof response.headers === 'object'
          ? Object.fromEntries(Object.entries(response.headers).filter(([, value]) => typeof value === 'string'))
          : undefined
        result = { type: message.data.info.type, url, headers }
      } else if (message.data.action === 'lyric') {
        if (!response || typeof response.lyric !== 'string') throw new Error('音源返回的歌词无效')
        result = { lyric: response.lyric }
      } else if (message.data.action === 'pic') {
        if (typeof response !== 'string' || !/^https?:\\/\\//.test(response)) throw new Error('音源返回的封面地址无效')
        result = { url: response }
      } else {
        throw new Error('不支持的操作: ' + message.data.action)
      }
      post({ type:'response', requestKey:message.requestKey, ok:true, result })
    } catch (error) {
      post({ type:'response', requestKey:message.requestKey, ok:false, error:error && error.message || String(error) })
    }
  }
  window.addEventListener('error', event => { if (!inited) status('failed', String(event.message || '脚本执行失败')) })
  window.addEventListener('unhandledrejection', event => {
    if (!inited) status('failed', event.reason && event.reason.message || String(event.reason))
  })
  try {
    const raw = new TextDecoder().decode(b64ToBytes('${encoded}'))
    ;(0, eval)(raw)
  } catch (error) {
    status('failed', error && error.message || String(error))
  }
})()
</script>
</body>
</html>`
}

export function parseRuntimeMessage(value: string): RuntimeMessage | undefined {
  try {
    const parsed = JSON.parse(value) as RuntimeMessage
    if (
      parsed?.type === 'request' ||
      parsed?.type === 'response' ||
      parsed?.type === 'status'
    ) {
      return parsed
    }
  } catch {
    // Ignore non-runtime messages.
  }
  return undefined
}

export function runtimeDispatchScript(message: RuntimeRequest): string {
  return `window.__neteaseHubDispatch(${JSON.stringify(message)}); true;`
}
