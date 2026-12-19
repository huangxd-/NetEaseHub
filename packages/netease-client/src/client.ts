import type {
  AuthState,
  CloudDeleteResult,
  CloudPage,
  CloudSong,
  MatchCandidate,
  QrCheckResult,
  QrLoginStart,
  UserProfile
} from '@neteasehub/shared'
import { CLOUD_PAGE_SIZE, joinArtists } from '@neteasehub/shared'
import {
  cloudSongFromRaw,
  deleteCloudIds,
  selectAutoMatchCandidate
} from '@neteasehub/core'
import { weapiPayload } from './crypto'
import { deviceCookieEntries, type NeteaseDeviceProfile } from './device'

const BASE_URL = 'https://music.163.com'
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 Chrome/91.0.4472.164 NeteaseMusicDesktop/3.1.29.205117'

export interface NeteaseClientOptions {
  fetcher?: typeof fetch
  cookie?: string
  device?: NeteaseDeviceProfile
  onCookie?: (cookie: string) => void
}

export interface NeteaseUploadToken {
  needUpload: boolean
  songId: string
  resourceId: string
  uploadToken: string
  uploadUrl: string
  objectKey: string
  md5: string
  fileSize: number
  filename: string
}

function normalizeCookie(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (Array.isArray(value)) {
    const cookie = value.filter(item => typeof item === 'string').join('; ')
    return cookie || undefined
  }
  return undefined
}

export function normalizeLoginCookie(value: string): string | undefined {
  let cookie = value.trim().replace(/^cookie:\s*/i, '')
  if (!cookie) return undefined
  if (!cookie.includes('=')) cookie = `MUSIC_U=${cookie}`
  if (!/(^|;\s*)MUSIC_U=/.test(cookie)) return undefined
  return cookie.replace(/\s*;\s*/g, '; ')
}

function profileFromBody(body: Record<string, any>): UserProfile | undefined {
  const profile = body.profile ?? body.data?.profile ?? body.account
  const userId = Number(profile?.userId ?? profile?.id ?? 0)
  if (!userId) return undefined
  return {
    userId,
    nickname: String(profile.nickname ?? profile.userName ?? '网易云用户'),
    avatarUrl: profile.avatarUrl ? String(profile.avatarUrl) : undefined,
    vipType: profile.vipType
  }
}

function cookiesFromHeaders(headers: Headers): string | undefined {
  const withGetSetCookie = headers as Headers & { getSetCookie?: () => string[] }
  const values = withGetSetCookie.getSetCookie?.() ?? []
  if (!values.length) {
    const combined = headers.get('set-cookie')
    if (combined) values.push(...combined.split(/,(?=\s*[^;,]+=)/))
  }
  const cookie = values
    .map(value => value.split(';', 1)[0]?.trim())
    .filter(Boolean)
    .join('; ')
  return cookie || undefined
}

export class NeteaseClient {
  private readonly fetcher: typeof fetch
  private cookie?: string
  private device?: NeteaseDeviceProfile
  private profile?: UserProfile
  readonly onCookie?: (cookie: string) => void

  constructor(options: NeteaseClientOptions = {}) {
    this.fetcher = options.fetcher ?? fetch
    this.cookie = options.cookie
    this.device = options.device
    this.onCookie = options.onCookie
  }

  setCookie(cookie: string | undefined): void {
    this.cookie = cookie?.trim() || undefined
  }

  setDevice(device: NeteaseDeviceProfile | undefined): void {
    this.device = device
  }

  getCookie(): string | undefined {
    return this.cookie
  }

  setProfile(profile: UserProfile | undefined): void {
    this.profile = profile
  }

  getProfile(): UserProfile | undefined {
    return this.profile
  }

  private cookieHeader(includeSession = true): string | undefined {
    const map = new Map<string, string>(
      this.device ? Object.entries(deviceCookieEntries(this.device)) : []
    )
    const session = includeSession ? this.cookie : undefined
    for (const part of (session ?? '').split(';')) {
      const index = part.indexOf('=')
      if (index <= 0) continue
      map.set(part.slice(0, index).trim(), part.slice(index + 1).trim())
    }
    if (!map.size) return undefined
    return Array.from(map, ([key, value]) => `${key}=${value}`).join('; ')
  }

  private headers(
    extra: Record<string, string> = {},
    includeSession = true
  ): Record<string, string> {
    const cookie = this.cookieHeader(includeSession)
    return {
      'User-Agent': DEFAULT_UA,
      Referer: `${BASE_URL}/`,
      Origin: BASE_URL,
      ...(cookie ? { Cookie: cookie } : {}),
      ...extra
    }
  }

  private async api(
    path: string,
    data: Record<string, unknown>,
    method: 'GET' | 'POST' = 'POST',
    includeSession = true
  ): Promise<{ body: Record<string, any>; response: Response }> {
    const params = new URLSearchParams(
      Object.entries(data)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [key, String(value)])
    )
    const url = method === 'GET' ? `${BASE_URL}${path}?${params}` : `${BASE_URL}${path}`
    const response = await this.fetcher(url, {
      method,
      headers: this.headers(
        method === 'POST'
          ? { 'Content-Type': 'application/x-www-form-urlencoded' }
          : {},
        includeSession
      ),
      body: method === 'POST' ? params.toString() : undefined
    })
    const text = await response.text()
    let body: Record<string, any>
    try {
      body = text ? JSON.parse(text) : {}
    } catch {
      throw new Error(`网易云返回了无法解析的数据 (${response.status})`)
    }
    const headerCookie = cookiesFromHeaders(response.headers)
    if (headerCookie) this.applyCookie(headerCookie)
    return { body, response }
  }

  private async weapi(
    path: string,
    data: Record<string, unknown>
  ): Promise<Record<string, any>> {
    const payload = weapiPayload({ ...data, csrf_token: '' })
    const response = await this.fetcher(`${BASE_URL}/weapi${path}`, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/x-www-form-urlencoded' }),
      body: new URLSearchParams(payload).toString()
    })
    const text = await response.text()
    let body: Record<string, any>
    try {
      body = text ? JSON.parse(text) : {}
    } catch {
      throw new Error(`网易云接口 ${path} 返回无效数据 (${response.status})`)
    }
    const headerCookie = cookiesFromHeaders(response.headers)
    if (headerCookie) this.applyCookie(headerCookie)
    if (Number(body.code ?? 200) === 301) {
      throw new Error('网易云登录态已失效')
    }
    return body
  }

  private applyCookie(cookie: string): void {
    const map = new Map<string, string>()
    for (const part of `${this.cookie ?? ''}; ${cookie}`.split(';')) {
      const index = part.indexOf('=')
      if (index <= 0) continue
      map.set(part.slice(0, index).trim(), part.slice(index + 1).trim())
    }
    this.cookie = Array.from(map, ([key, value]) => `${key}=${value}`).join('; ')
    this.onCookie?.(this.cookie)
  }

  async startQrLogin(): Promise<QrLoginStart> {
    const { body } = await this.api('/api/login/qrcode/unikey', {
      type: 3,
      timestamp: Date.now()
    })
    const key = body.unikey ?? body.data?.unikey
    if (!key) throw new Error(body.message ?? body.msg ?? '无法获取网易云二维码登录 key')
    return {
      key: String(key),
      qrUrl: `${BASE_URL}/login?codekey=${encodeURIComponent(String(key))}`,
      qrDataUrl: '',
      expiresAt: Date.now() + 3 * 60 * 1000
    }
  }

  async checkQrLogin(key: string, cookieJar?: string): Promise<QrCheckResult> {
    if (cookieJar) this.applyCookie(cookieJar)
    const check = (includeSession: boolean) =>
      this.api(
        '/api/login/qrcode/client/login',
        { type: 3, key, timestamp: Date.now() },
        'GET',
        includeSession
      )
    let result = await check(true)
    let code = Number(result.body.code ?? 502) as QrCheckResult['code']
    if (code === 502) {
      result = await check(false)
      code = Number(result.body.code ?? 502) as QrCheckResult['code']
    }
    const { body, response } = result
    if (code === 803) {
      const cookie =
        normalizeCookie(body.cookie) ??
        normalizeCookie(body.data?.cookie) ??
        cookiesFromHeaders(response.headers) ??
        cookieJar
      if (!cookie) throw new Error('扫码成功但未能读取登录 Cookie，请检查系统 Cookie 权限')
      this.applyCookie(cookie)
      const state = await this.getState(true)
      if (!state.loggedIn) throw new Error('扫码成功但登录态校验失败')
      return { code, message: '登录成功', auth: state }
    }
    const messages: Record<number, string> = {
      800: '二维码已过期，请重新获取',
      801: '等待扫码',
      802: '已扫码，请在手机上确认',
      502: '登录状态检查异常，请重试',
      8821: '网易云触发扫码风控，请改用 Cookie 登录'
    }
    return {
      code,
      message: messages[code] ?? String(body.message ?? body.msg ?? '未知状态')
    }
  }

  async loginWithCookie(input: string): Promise<AuthState> {
    const cookie = normalizeLoginCookie(input)
    if (!cookie) throw new Error('请输入有效的 MUSIC_U 或完整 Cookie')
    const previousCookie = this.cookie
    const previousProfile = this.profile
    this.cookie = cookie
    try {
      const state = await this.getState(true)
      if (!state.loggedIn || !state.profile) {
        throw new Error('Cookie 无效或已过期，请重新获取')
      }
      return state
    } catch (error) {
      this.cookie = previousCookie
      this.profile = previousProfile
      throw error instanceof Error ? error : new Error('Cookie 登录失败')
    }
  }

  async getState(validate = false): Promise<{ loggedIn: boolean; profile?: UserProfile }> {
    if (!this.cookie) return { loggedIn: false }
    if (!validate && this.profile) return { loggedIn: true, profile: this.profile }
    const { body } = await this.api('/api/nuser/account/get', {
      timestamp: Date.now()
    })
    const profile = profileFromBody(body)
    if (profile) this.profile = profile
    return this.profile ? { loggedIn: true, profile: this.profile } : { loggedIn: false }
  }

  async logout(): Promise<void> {
    if (this.cookie) {
      await this.api('/api/logout', { timestamp: Date.now() }).catch(() => undefined)
    }
    this.cookie = undefined
    this.profile = undefined
  }

  async getCloudPage(offset = 0, limit = CLOUD_PAGE_SIZE): Promise<CloudPage> {
    const body = await this.weapi('/v1/cloud/get', { offset, limit })
    const raw = body.data ?? body.cloudSongs ?? []
    const list = Array.isArray(raw)
      ? raw
          .map(item => (item && typeof item === 'object' ? cloudSongFromRaw(item) : null))
          .filter((item): item is CloudSong => Boolean(item))
      : []
    return {
      list,
      total: Number(body.count ?? body.total ?? list.length),
      offset,
      hasMore: Boolean(body.hasMore) || list.length >= limit
    }
  }

  async getAllCloudSongs(): Promise<CloudSong[]> {
    const all: CloudSong[] = []
    for (let offset = 0; offset < CLOUD_PAGE_SIZE * 100; offset += CLOUD_PAGE_SIZE) {
      const page = await this.getCloudPage(offset)
      all.push(...page.list)
      if (!page.hasMore || !page.list.length) break
    }
    return all
  }

  async deleteCloudSongs(cloudIds: number[]): Promise<CloudDeleteResult> {
    return deleteCloudIds(cloudIds, async id => ({
      body: await this.weapi('/cloud/del', { songIds: [id] })
    }))
  }

  async matchCloudSong(uid: number, cloudId: number, songId: number): Promise<void> {
    const body = await this.weapi('/cloud/user/song/match', {
      userId: uid,
      songId: cloudId,
      adjustSongId: songId
    })
    if (Number(body.code ?? 200) !== 200) {
      throw new Error(`${String(body.msg ?? '云盘匹配失败')}（code ${body.code}）`)
    }
  }

  async searchCatalog(keywords: string, limit = 20): Promise<MatchCandidate[]> {
    const { body } = await this.api('/api/cloudsearch/pc', {
      s: keywords,
      type: 1,
      limit,
      offset: 0,
      total: true
    })
    const songs = body.result?.songs ?? body.data?.songs ?? []
    return (Array.isArray(songs) ? songs : [])
      .filter(item => item?.id)
      .map(item => ({
        songId: Number(item.id),
        title: String(item.name ?? ''),
        artist: joinArtists(
          (item.ar ?? item.artists ?? []).map((artist: any) => String(artist.name ?? ''))
        ),
        album: String(item.al?.name ?? item.album?.name ?? ''),
        durationSec: Math.round(Number(item.dt ?? item.duration ?? 0) / 1000),
        coverUrl: item.al?.picUrl ? String(item.al.picUrl) : undefined,
        score: 0
      }))
  }

  async autoMatchCloudSong(input: {
    cloudId: number
    title: string
    artist: string
    durationSec?: number
  }): Promise<MatchCandidate | undefined> {
    if (!this.profile?.userId) return undefined
    const candidates = await this.searchCatalog(`${input.title} ${input.artist}`, 10)
    const selected = selectAutoMatchCandidate(input, candidates)
    if (!selected) return undefined
    await this.matchCloudSong(this.profile.userId, input.cloudId, selected.songId)
    return selected
  }

  async resolveCloudSongIdByMd5(md5: string): Promise<number | undefined> {
    const expected = md5.trim().toLowerCase()
    if (!expected) return undefined
    for (let pageIndex = 0; pageIndex < 5; pageIndex++) {
      const page = await this.getCloudPage(pageIndex * CLOUD_PAGE_SIZE)
      const song = page.list.find(item => item.md5?.toLowerCase() === expected)
      if (song) return song.cloudId
      if (!page.hasMore) break
    }
    return undefined
  }

  async allocateUploadToken(input: {
    md5: string
    fileSize: number
    filename: string
    bitrate?: number
  }): Promise<NeteaseUploadToken> {
    const ext = input.filename.includes('.')
      ? input.filename.split('.').pop() ?? 'mp3'
      : 'mp3'
    const check = await this.api('/api/cloud/upload/check', {
      bitrate: String(input.bitrate ?? 999000),
      ext: '',
      length: input.fileSize,
      md5: input.md5,
      songId: '0',
      version: 1
    })
    const bucket = 'jd-musicrep-privatecloud-audio-public'
    const alloc = await this.weapi('/nos/token/alloc', {
      bucket,
      ext,
      filename: input.filename
        .replace(/\.[^.]+$/, '')
        .replace(/\s/g, '')
        .replace(/\./g, '_'),
      local: false,
      nos_product: 3,
      type: 'audio',
      md5: input.md5
    })
    const result = alloc.result
    if (!result?.objectKey) {
      throw new Error(String(alloc.msg ?? alloc.message ?? '获取上传 token 失败'))
    }
    const lbsResponse = await this.fetcher(
      `https://wanproxy.127.net/lbs?version=1.0&bucketname=${bucket}`
    )
    const lbs = (await lbsResponse.json()) as Record<string, any>
    const uploadHost = lbs.upload?.[0]
    if (!uploadHost) throw new Error('没有可用的网易云上传节点')
    return {
      needUpload: Boolean(check.body.needUpload),
      songId: String(check.body.songId ?? ''),
      resourceId: String(result.resourceId ?? ''),
      uploadToken: String(result.token ?? ''),
      uploadUrl: `${uploadHost}/${bucket}/${String(result.objectKey).replace(/\//g, '%2F')}?offset=0&complete=true&version=1.0`,
      objectKey: String(result.objectKey),
      md5: input.md5,
      fileSize: input.fileSize,
      filename: input.filename
    }
  }

  async completeUpload(input: {
    songId: string
    resourceId: string
    md5: string
    filename: string
    song: string
    artist: string
    album: string
  }): Promise<number> {
    const info = await this.api('/api/upload/cloud/info/v2', {
      md5: input.md5,
      songid: input.songId,
      filename: input.filename,
      song: input.song,
      album: input.album || '未知专辑',
      artist: input.artist || '未知艺术家',
      bitrate: '999000',
      resourceId: input.resourceId
    })
    if (Number(info.body.code ?? 500) !== 200) {
      throw new Error(String(info.body.msg ?? info.body.message ?? '上传云盘信息失败'))
    }
    await this.api('/api/cloud/pub/v2', {
      songid: info.body.songId
    })
    return Number(info.body.songId ?? 0)
  }
}
