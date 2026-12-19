import CookieManager from '@react-native-cookies/cookies'
import { NeteaseClient, createDeviceProfile } from '@neteasehub/netease-client'
import type { AuthState, CloudPage, QrCheckResult, QrLoginStart } from '@neteasehub/shared'
import {
  loadCookie,
  loadDeviceProfile,
  loadProfile,
  saveCookie,
  saveDeviceProfile,
  saveProfile
} from './storage'

const BASE_URL = 'https://music.163.com'

const client = new NeteaseClient({
  onCookie: cookie => {
    void saveCookie(cookie)
  }
})

let initialized = false
let deviceReady: Promise<void> | undefined

async function ensureDevice(): Promise<void> {
  deviceReady ??= (async () => {
    const stored = await loadDeviceProfile()
    const device = stored ?? createDeviceProfile()
    if (!stored) await saveDeviceProfile(device)
    client.setDevice(device)
  })().catch(error => {
    deviceReady = undefined
    throw error
  })
  return deviceReady
}

export async function initializeNetease(): Promise<AuthState> {
  await ensureDevice()
  if (!initialized) {
    const [cookie, profile] = await Promise.all([loadCookie(), loadProfile()])
    client.setCookie(cookie)
    client.setProfile(profile)
    initialized = true
  }
  if (!client.getCookie()) return { loggedIn: false }
  try {
    const state = await client.getState(true)
    if (state.loggedIn) await saveProfile(state.profile)
    return state
  } catch {
    return { loggedIn: false }
  }
}

async function cookieJar(): Promise<string | undefined> {
  try {
    if (CookieManager.flush) await CookieManager.flush()
    const cookies = await CookieManager.get(BASE_URL)
    const value = Object.values(cookies)
      .map(cookie => `${cookie.name}=${cookie.value}`)
      .join('; ')
    return value || undefined
  } catch {
    return undefined
  }
}

export async function startQrLogin(): Promise<QrLoginStart> {
  await ensureDevice()
  return client.startQrLogin()
}

export async function checkQrLogin(key: string): Promise<QrCheckResult> {
  await ensureDevice()
  const result = await client.checkQrLogin(key, await cookieJar())
  if (result.code === 803) {
    const cookie = client.getCookie()
    if (cookie) {
      await saveCookie(cookie)
      await CookieManager.setFromResponse(BASE_URL, cookie).catch(() => false)
    }
    await saveProfile(result.auth?.profile)
  }
  return result
}

export async function loginWithCookie(input: string): Promise<AuthState> {
  await ensureDevice()
  const state = await client.loginWithCookie(input)
  const cookie = client.getCookie()
  if (!cookie) throw new Error('Cookie 登录成功但未能保存登录凭证')
  await saveCookie(cookie)
  await CookieManager.setFromResponse(BASE_URL, cookie).catch(() => false)
  await saveProfile(state.profile)
  return state
}

export async function logoutNetease(): Promise<void> {
  await client.logout()
  client.setProfile(undefined)
  await Promise.all([
    saveCookie(undefined),
    saveProfile(undefined),
    CookieManager.clearAll().catch(() => false)
  ])
}

export async function getCurrentAuth(): Promise<AuthState> {
  return client.getState(true)
}

export async function getCloudPage(offset = 0, limit = 200): Promise<CloudPage> {
  return client.getCloudPage(offset, limit)
}

export async function getAllCloudSongs() {
  return client.getAllCloudSongs()
}

export async function deleteCloudSongs(cloudIds: number[]) {
  return client.deleteCloudSongs(cloudIds)
}

export async function searchCatalog(query: string, limit = 20) {
  return client.searchCatalog(query, limit)
}

export async function matchCloudSong(cloudId: number, songId: number): Promise<void> {
  const state = await client.getState()
  const uid = state.profile?.userId
  if (!uid) throw new Error('请先登录网易云音乐')
  await client.matchCloudSong(uid, cloudId, songId)
}

export async function unmatchCloudSong(cloudId: number): Promise<void> {
  await matchCloudSong(cloudId, 0)
}

export async function resolveCloudSongIdByMd5(md5: string): Promise<number | undefined> {
  return client.resolveCloudSongIdByMd5(md5)
}

export async function allocateUploadToken(input: {
  md5: string
  fileSize: number
  filename: string
}) {
  return client.allocateUploadToken(input)
}

export async function completeCloudUpload(input: {
  songId: string
  resourceId: string
  md5: string
  filename: string
  song: string
  artist: string
  album: string
}) {
  return client.completeUpload(input)
}

export async function autoMatchCloudSong(input: {
  cloudId: number
  title: string
  artist: string
  durationSec?: number
}) {
  return client.autoMatchCloudSong(input)
}

export function setNeteaseCookie(cookie: string | undefined): void {
  client.setCookie(cookie)
}
