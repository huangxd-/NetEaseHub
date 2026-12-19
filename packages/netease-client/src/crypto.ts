import forge from 'node-forge'

const IV = '0102030405060708'
const PRESET_KEY = '0CoJUm6Qyw8W8jud'
const BASE62 = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDgtQn2JZ34ZC28NWYpAUd98iZ37BUrX/aKzmFbt7clFSs6sXqHauqKWqdtLkF2KexO40H1YTX8z2lSgBBOAxLsvaklV8k4cBFK9snQXE9/DDaFt6Rr7iVZMldczhC0JNgTz+SHXT6CBHuX3e9SdB1Ua44oncaTWz7OBGLbCiK45wIDAQAB
-----END PUBLIC KEY-----`

function randomSecret(): string {
  let value = ''
  for (let index = 0; index < 16; index++) {
    value += BASE62[Math.floor(Math.random() * BASE62.length)]
  }
  return value
}

function aesEncrypt(text: string, key: string): string {
  const cipher = forge.cipher.createCipher('AES-CBC', forge.util.createBuffer(key))
  cipher.start({ iv: forge.util.createBuffer(IV) })
  cipher.update(forge.util.createBuffer(forge.util.encodeUtf8(text)))
  cipher.finish()
  return forge.util.encode64(cipher.output.getBytes())
}

function rsaEncrypt(text: string): string {
  const key = forge.pki.publicKeyFromPem(PUBLIC_KEY)
  const encrypted = key.encrypt(text, 'NONE')
  return forge.util.bytesToHex(encrypted)
}

export function weapiPayload(data: Record<string, unknown>): Record<string, string> {
  const text = JSON.stringify(data)
  const secret = randomSecret()
  return {
    params: aesEncrypt(aesEncrypt(text, PRESET_KEY), secret),
    encSecKey: rsaEncrypt(secret.split('').reverse().join(''))
  }
}

export const NET_EASE_PUBLIC_KEY = PUBLIC_KEY
