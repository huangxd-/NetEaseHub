import { describe, expect, it } from 'vitest'
import {
  NeteaseClient,
  createDeviceProfile,
  deviceCookieEntries,
  normalizeLoginCookie
} from '../../packages/netease-client/src'

function json(
  body: unknown,
  headers: Record<string, string> = {},
  status = 200
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  })
}

function recorder(handler: (url: string, index: number) => Response) {
  const calls: Record<string, string>[] = []
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    calls.push(headers)
    return handler(String(input), calls.length - 1)
  }) as typeof fetch
  return { calls, fetcher }
}

describe('device profile', () => {
  it('creates stable-shape identifiers', () => {
    const profile = createDeviceProfile(1_700_000_000_000)
    expect(profile.deviceId).toMatch(/^[0-9A-F]{52}$/)
    expect(profile.ntesNuid).toMatch(/^[0-9A-F]{32}$/)
    expect(profile.ntesNnid).toBe(`${profile.ntesNuid},1700000000000`)
    expect(profile.wnmcid).toMatch(/^[a-z]{6}\.1700000000000\.01\.0$/)
  })

  it('exposes the device cookies expected by the desktop fingerprints', () => {
    const cookies = deviceCookieEntries(createDeviceProfile(1_700_000_000_000))
    expect(cookies).toMatchObject({
      __remember_me: 'true',
      ntes_kaola_ad: '1',
      WEVNSM: '1.0.0',
      os: 'pc',
      channel: 'netease',
      appver: '3.1.17.204416'
    })
    expect(cookies.deviceId).toHaveLength(52)
    expect(cookies._ntes_nnid).toContain(cookies._ntes_nuid)
  })
})

describe('normalizeLoginCookie', () => {
  it('keeps a full cookie string', () => {
    expect(normalizeLoginCookie('MUSIC_U=abc; __csrf=def')).toBe('MUSIC_U=abc; __csrf=def')
  })

  it('accepts a bare MUSIC_U value', () => {
    expect(normalizeLoginCookie('  abc123  ')).toBe('MUSIC_U=abc123')
  })

  it('strips a Cookie header prefix and normalizes separators', () => {
    expect(normalizeLoginCookie('Cookie: MUSIC_U=abc;  __csrf=def')).toBe(
      'MUSIC_U=abc; __csrf=def'
    )
  })

  it('rejects values without MUSIC_U', () => {
    expect(normalizeLoginCookie('')).toBeUndefined()
    expect(normalizeLoginCookie('__csrf=def')).toBeUndefined()
  })
})

describe('NeteaseClient QR login', () => {
  it('sends device cookies and follows 801 → 802 → 803', async () => {
    const device = createDeviceProfile(1_700_000_000_000)
    let qrCalls = 0
    const { calls, fetcher } = recorder(url => {
      if (url.includes('/api/login/qrcode/client/login')) {
        qrCalls += 1
        if (qrCalls === 1) return json({ code: 801 })
        if (qrCalls === 2) return json({ code: 802 })
        return json({ code: 803 }, { 'set-cookie': 'MUSIC_U=session-value; Path=/' })
      }
      if (url.includes('/api/nuser/account/get')) {
        return json({ code: 200, profile: { userId: 42, nickname: '测试用户' } })
      }
      return json({ code: 200 })
    })
    const client = new NeteaseClient({ fetcher, device })

    expect((await client.checkQrLogin('key')).code).toBe(801)
    expect((await client.checkQrLogin('key')).code).toBe(802)
    const done = await client.checkQrLogin('key')

    expect(done.code).toBe(803)
    expect(done.auth?.profile?.nickname).toBe('测试用户')
    expect(client.getCookie()).toContain('MUSIC_U=session-value')
    expect(calls[0].Cookie).toContain(`deviceId=${device.deviceId}`)
    expect(calls[0].Cookie).toContain('os=pc')
    expect(calls.at(-1)?.Cookie).toContain('MUSIC_U=session-value')
  })

  it('retries a 502 without the session cookie', async () => {
    const device = createDeviceProfile(1_700_000_000_000)
    let qrCalls = 0
    const { calls, fetcher } = recorder(url => {
      if (url.includes('/api/login/qrcode/client/login')) {
        qrCalls += 1
        return json({ code: qrCalls === 1 ? 502 : 801 })
      }
      return json({ code: 200 })
    })
    const client = new NeteaseClient({ fetcher, device, cookie: 'MUSIC_U=stale' })

    const result = await client.checkQrLogin('key')

    expect(result.code).toBe(801)
    expect(calls).toHaveLength(2)
    expect(calls[0].Cookie).toContain('MUSIC_U=stale')
    expect(calls[1].Cookie).not.toContain('MUSIC_U')
    expect(calls[1].Cookie).toContain(`deviceId=${device.deviceId}`)
  })

  it('surfaces the risk-control code with a cookie fallback hint', async () => {
    const { fetcher } = recorder(url =>
      url.includes('/api/login/qrcode/client/login')
        ? json({ code: 8821 })
        : json({ code: 200 })
    )
    const client = new NeteaseClient({ fetcher, device: createDeviceProfile() })

    const result = await client.checkQrLogin('key')

    expect(result.code).toBe(8821)
    expect(result.message).toContain('Cookie')
  })
})

describe('NeteaseClient cookie login', () => {
  it('accepts a bare MUSIC_U value after validating the profile', async () => {
    const { calls, fetcher } = recorder(url =>
      url.includes('/api/nuser/account/get')
        ? json({ code: 200, profile: { userId: 7, nickname: '网页用户' } })
        : json({ code: 200 })
    )
    const client = new NeteaseClient({ fetcher, device: createDeviceProfile() })

    const state = await client.loginWithCookie('raw-music-u')

    expect(state.loggedIn).toBe(true)
    expect(state.profile?.nickname).toBe('网页用户')
    expect(client.getCookie()).toBe('MUSIC_U=raw-music-u')
    expect(calls[0].Cookie).toContain('MUSIC_U=raw-music-u')
    expect(calls[0].Cookie).toContain('deviceId=')
  })

  it('rejects input without MUSIC_U', async () => {
    const client = new NeteaseClient({ fetcher: (async () => json({})) as typeof fetch })
    await expect(client.loginWithCookie('__csrf=only')).rejects.toThrow('MUSIC_U')
  })

  it('restores the previous cookie when validation fails', async () => {
    const { fetcher } = recorder(() => json({ code: 200 }))
    const client = new NeteaseClient({
      fetcher,
      device: createDeviceProfile(),
      cookie: 'MUSIC_U=old'
    })

    await expect(client.loginWithCookie('MUSIC_U=new')).rejects.toThrow('Cookie 无效')
    expect(client.getCookie()).toBe('MUSIC_U=old')
  })
})
