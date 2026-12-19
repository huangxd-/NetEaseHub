import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'
import * as SQLite from 'expo-sqlite'
import type { NeteaseDeviceProfile } from '@neteasehub/netease-client'
import type {
  AppSettings,
  SourceScriptInfo,
  UploadDraft,
  UserProfile
} from '@neteasehub/shared'

const SETTINGS_KEY = 'neteasehub.mobile.settings.v1'
const SOURCES_KEY = 'neteasehub.mobile.sources.v1'
const COOKIE_KEY = 'neteasehub.mobile.cookie'
const PROFILE_KEY = 'neteasehub.mobile.profile'
const DEVICE_KEY = 'neteasehub.mobile.device.v1'

export const DEFAULT_MOBILE_SETTINGS: AppSettings = {
  defaultQuality: 'auto',
  previewQuality: '128k',
  writeCover: true,
  writeLyrics: true,
  autoMatchOnUpload: true,
  lrclibEnabled: true,
  customLyricsApiUrl: 'https://api.lrc.cx/lyrics',
  customCoverApiUrl: 'https://api.lrc.cx/cover',
  autoSkipDuplicate: true,
  downloadConcurrency: 3,
  uploadConcurrency: 1,
  keepDownloadedFiles: false,
  theme: 'dark',
  disclaimerAccepted: false
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY)
    return raw ? { ...DEFAULT_MOBILE_SETTINGS, ...JSON.parse(raw) } : DEFAULT_MOBILE_SETTINGS
  } catch {
    return DEFAULT_MOBILE_SETTINGS
  }
}

async function secureGet(key: string): Promise<string | undefined> {
  try {
    return (await SecureStore.getItemAsync(key)) ?? undefined
  } catch (reason) {
    console.warn(
      `[secure-store] 无法读取 ${key}:`,
      reason instanceof Error ? reason.message : reason
    )
    return undefined
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
}

export async function loadSources(): Promise<SourceScriptInfo[]> {
  try {
    const raw = await AsyncStorage.getItem(SOURCES_KEY)
    const sources = raw ? (JSON.parse(raw) as SourceScriptInfo[]) : []
    return sources.sort((left, right) => left.priority - right.priority)
  } catch {
    return []
  }
}

export async function saveSources(sources: SourceScriptInfo[]): Promise<void> {
  await AsyncStorage.setItem(
    SOURCES_KEY,
    JSON.stringify(sources.map((source, priority) => ({ ...source, priority })))
  )
}

export async function loadDeviceProfile(): Promise<
  NeteaseDeviceProfile | undefined
> {
  try {
    const raw = await AsyncStorage.getItem(DEVICE_KEY)
    if (!raw) return undefined
    const profile = JSON.parse(raw) as Partial<NeteaseDeviceProfile>
    if (
      !profile.deviceId ||
      !profile.ntesNuid ||
      !profile.ntesNnid ||
      !profile.wnmcid
    ) {
      return undefined
    }
    return profile as NeteaseDeviceProfile
  } catch {
    return undefined
  }
}

export async function saveDeviceProfile(
  profile: NeteaseDeviceProfile
): Promise<void> {
  await AsyncStorage.setItem(DEVICE_KEY, JSON.stringify(profile))
}

export async function loadCookie(): Promise<string | undefined> {
  return secureGet(COOKIE_KEY)
}

export async function saveCookie(cookie: string | undefined): Promise<void> {
  if (cookie) await SecureStore.setItemAsync(COOKIE_KEY, cookie)
  else await SecureStore.deleteItemAsync(COOKIE_KEY)
}

export async function loadProfile(): Promise<UserProfile | undefined> {
  const raw = await secureGet(PROFILE_KEY)
  if (!raw) return undefined
  try {
    return JSON.parse(raw) as UserProfile
  } catch {
    return undefined
  }
}

export async function saveProfile(profile: UserProfile | undefined): Promise<void> {
  if (profile) await SecureStore.setItemAsync(PROFILE_KEY, JSON.stringify(profile))
  else await SecureStore.deleteItemAsync(PROFILE_KEY)
}

let databasePromise: Promise<SQLite.SQLiteDatabase> | undefined

function database(): Promise<SQLite.SQLiteDatabase> {
  databasePromise ??= (async () => {
    const db = await SQLite.openDatabaseAsync('neteasehub-mobile.db')
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS upload_tasks (
        id TEXT PRIMARY KEY NOT NULL,
        batch_id TEXT NOT NULL,
        stage TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_upload_tasks_updated_at
      ON upload_tasks(updated_at DESC);
    `)
    return db
  })()
  return databasePromise
}

export async function listStoredTasks(): Promise<UploadDraft[]> {
  const db = await database()
  const rows = await db.getAllAsync<{ payload: string }>(
    'SELECT payload FROM upload_tasks ORDER BY updated_at ASC LIMIT 500'
  )
  return rows.flatMap(row => {
    try {
      const task = JSON.parse(row.payload) as UploadDraft
      if (['resolving', 'downloading', 'tagging', 'uploading'].includes(task.stage)) {
        return [
          {
            ...task,
            stage: 'queued' as const,
            progress: 0,
            error: '应用重启后已恢复为等待上传',
            updatedAt: Date.now()
          }
        ]
      }
      return [task]
    } catch {
      return []
    }
  })
}

export async function storeTask(task: UploadDraft): Promise<void> {
  const db = await database()
  await db.runAsync(
    `INSERT INTO upload_tasks (id, batch_id, stage, updated_at, payload)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       batch_id = excluded.batch_id,
       stage = excluded.stage,
       updated_at = excluded.updated_at,
       payload = excluded.payload`,
    task.id,
    task.batchId,
    task.stage,
    task.updatedAt,
    JSON.stringify(task)
  )
}

export async function removeStoredTask(id: string): Promise<void> {
  const db = await database()
  await db.runAsync('DELETE FROM upload_tasks WHERE id = ?', id)
}

export async function clearFinishedTasks(): Promise<void> {
  const db = await database()
  await db.runAsync(
    "DELETE FROM upload_tasks WHERE stage IN ('completed', 'failed', 'cancelled', 'skipped')"
  )
}
