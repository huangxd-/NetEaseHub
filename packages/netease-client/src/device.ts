export interface NeteaseDeviceProfile {
  deviceId: string
  ntesNuid: string
  ntesNnid: string
  wnmcid: string
}

const HEX_CHARS = '0123456789ABCDEF'
const LETTER_CHARS = 'abcdefghijklmnopqrstuvwxyz'

function randomString(alphabet: string, length: number): string {
  let value = ''
  for (let index = 0; index < length; index++) {
    value += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return value
}

export function createDeviceProfile(now = Date.now()): NeteaseDeviceProfile {
  const ntesNuid = randomString(HEX_CHARS, 32)
  return {
    deviceId: randomString(HEX_CHARS, 52),
    ntesNuid,
    ntesNnid: `${ntesNuid},${now}`,
    wnmcid: `${randomString(LETTER_CHARS, 6)}.${now}.01.0`
  }
}

export function deviceCookieEntries(
  profile: NeteaseDeviceProfile
): Record<string, string> {
  return {
    __remember_me: 'true',
    ntes_kaola_ad: '1',
    _ntes_nuid: profile.ntesNuid,
    _ntes_nnid: profile.ntesNnid,
    WNMCID: profile.wnmcid,
    WEVNSM: '1.0.0',
    osver: 'Microsoft-Windows-10-Professional-build-19045-64bit',
    deviceId: profile.deviceId,
    os: 'pc',
    channel: 'netease',
    appver: '3.1.17.204416'
  }
}
