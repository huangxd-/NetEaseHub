import { create } from 'zustand'
import type {
  AppSettings,
  AuthState,
  CloudSong,
  SourceScriptInfo,
  UploadDraft
} from '@neteasehub/shared'
import {
  DEFAULT_MOBILE_SETTINGS,
  clearFinishedTasks,
  listStoredTasks,
  loadCookie,
  loadProfile,
  loadSettings,
  loadSources,
  removeStoredTask,
  saveCookie,
  saveProfile,
  saveSettings,
  saveSources,
  storeTask
} from './services/storage'

interface MobileState {
  hydrated: boolean
  settings: AppSettings
  sources: SourceScriptInfo[]
  tasks: UploadDraft[]
  auth: AuthState
  cloudSongs: CloudSong[]
  cloudTotal: number
  hydrate: () => Promise<void>
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>
  setSources: (sources: SourceScriptInfo[]) => Promise<void>
  setAuth: (auth: AuthState) => Promise<void>
  setCloud: (songs: CloudSong[], total: number) => void
  upsertTask: (task: UploadDraft) => Promise<void>
  updateTask: (id: string, patch: Partial<UploadDraft>) => Promise<void>
  removeTask: (id: string) => Promise<void>
  clearFinished: () => Promise<void>
}

export const useMobileStore = create<MobileState>((set, get) => ({
  hydrated: false,
  settings: DEFAULT_MOBILE_SETTINGS,
  sources: [],
  tasks: [],
  auth: { loggedIn: false },
  cloudSongs: [],
  cloudTotal: 0,

  hydrate: async () => {
    const [settings, sources, tasks, cookie, profile] = await Promise.all([
      loadSettings(),
      loadSources(),
      listStoredTasks(),
      loadCookie(),
      loadProfile()
    ])
    set({
      hydrated: true,
      settings,
      sources,
      tasks,
      auth: cookie ? { loggedIn: Boolean(profile), profile } : { loggedIn: false }
    })
  },

  updateSettings: async patch => {
    const settings = { ...get().settings, ...patch }
    set({ settings })
    await saveSettings(settings)
  },

  setSources: async sources => {
    set({ sources })
    await saveSources(sources)
  },

  setAuth: async auth => {
    set({ auth })
    await saveProfile(auth.profile)
    if (!auth.loggedIn) await saveCookie(undefined)
  },

  setCloud: (cloudSongs, cloudTotal) => set({ cloudSongs, cloudTotal }),

  upsertTask: async task => {
    const tasks = get().tasks.slice()
    const index = tasks.findIndex(item => item.id === task.id)
    if (index >= 0) tasks[index] = task
    else tasks.push(task)
    set({ tasks })
    await storeTask(task)
  },

  updateTask: async (id, patch) => {
    const tasks = get().tasks.slice()
    const index = tasks.findIndex(item => item.id === id)
    if (index < 0) return
    const task = {
      ...tasks[index],
      ...patch,
      updatedAt: Date.now()
    }
    tasks[index] = task
    set({ tasks })
    await storeTask(task)
  },

  removeTask: async id => {
    set({ tasks: get().tasks.filter(task => task.id !== id) })
    await removeStoredTask(id)
  },

  clearFinished: async () => {
    await clearFinishedTasks()
    set({
      tasks: get().tasks.filter(
        task => !['completed', 'failed', 'cancelled', 'skipped'].includes(task.stage)
      )
    })
  }
}))
