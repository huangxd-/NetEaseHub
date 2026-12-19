import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import {
  constants,
  generateKeyPairSync,
  privateDecrypt,
  webcrypto
} from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { buildSourceRuntimeHtml } from '../../packages/source-runtime/src'

function loadLibrary(name: string): string {
  return readFileSync(resolve('apps/mobile/assets', name), 'utf8')
}

describe('mobile LX runtime crypto and compression', () => {
  it('runs synchronous AES, pako deflate/inflate and request dispatch in a WebView-like context', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 1024,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    })
    const script = `
      lx.on('request', async () => {
        const key = new Uint8Array(16)
        const iv = new Uint8Array(16)
        const encrypted = lx.utils.crypto.aesEncrypt(
          new Uint8Array([1, 2, 3, 4, 5]),
          'aes-128-cbc',
          key,
          iv
        )
        const compressed = await lx.utils.zlib.deflate(new Uint8Array([9, 8, 7, 6]))
        const restored = await lx.utils.zlib.inflate(compressed)
        const encryptedRsa = lx.utils.crypto.rsaEncrypt(
          new Uint8Array([1, 2, 3]),
          ${JSON.stringify(publicKey)}
        )
        window.__runtimeResult = {
          aesBytes: encrypted.length,
          restored: Array.from(restored),
          rsa: Array.from(encryptedRsa)
        }
        return 'https://example.com/a.mp3'
      })
      lx.send('inited', {
        sources: {
          tx: { type: 'music', actions: ['musicUrl'], qualitys: ['128k'] }
        }
      })
    `
    const html = buildSourceRuntimeHtml(
      {
        id: 'runtime-test',
        name: 'runtime-test',
        enabled: true,
        priority: 0,
        capabilities: { tx: ['128k'] },
        script
      },
      {
        forge: loadLibrary('runtime-forge.js.txt'),
        pako: loadLibrary('runtime-pako.js.txt')
      }
    )

    const messages: Array<Record<string, unknown>> = []
    const context: Record<string, unknown> = {
      console,
      TextEncoder,
      TextDecoder,
      Uint8Array,
      ArrayBuffer,
      DataView,
      Int32Array,
      WebAssembly,
      URL,
      URLSearchParams,
      AbortController,
      setTimeout,
      clearTimeout,
      crypto: webcrypto,
      atob,
      btoa,
      Promise
    }
    context.window = context
    context.addEventListener = () => undefined
    context.ReactNativeWebView = {
      postMessage: (value: string) => messages.push(JSON.parse(value))
    }
    vm.createContext(context)
    for (const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      vm.runInContext(match[1], context, { timeout: 20_000 })
    }

    await vm.runInContext(
      `window.__neteaseHubDispatch({type:'request',requestKey:'crypto-1',data:{source:'tx',action:'musicUrl',info:{type:'128k'}}})`,
      context
    )

    expect(context.__runtimeResult).toMatchObject({ aesBytes: 16, restored: [9, 8, 7, 6] })
    const rsa = (context.__runtimeResult as { rsa: number[] }).rsa
    const decrypted = privateDecrypt(
      { key: privateKey, padding: constants.RSA_NO_PADDING },
      Buffer.from(rsa)
    )
    expect(Array.from(decrypted.subarray(-3))).toEqual([1, 2, 3])
    const response = messages.find(
      message => message.type === 'response' && message.requestKey === 'crypto-1'
    )
    expect(response).toMatchObject({
      ok: true,
      result: { url: 'https://example.com/a.mp3', type: '128k' }
    })
  })
})
