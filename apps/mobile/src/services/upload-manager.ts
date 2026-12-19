import { AppState } from 'react-native'
import ReactNativeBlobUtil from 'react-native-blob-util'
import * as Crypto from 'expo-crypto'
import type {
  EditableMetadata,
  QualityPreference,
  TrackRef,
  UploadDraft
} from '@neteasehub/shared'
import {
  MIME_BY_EXTENSION,
  defaultMetadata,
  detectExtension,
  joinArtists,
  sanitizeFilename
} from '@neteasehub/shared'
import {
  completeCloudUpload,
  allocateUploadToken,
  autoMatchCloudSong,
  resolveCloudSongIdByMd5
} from './netease'
import { resolveCover, resolveLyrics } from './metadata'
import { formatFromFilename, mobileTagWriter } from './tag-writer'
import { sourceRuntime } from './source-runtime'
import { useMobileStore } from '../store'

interface EnqueueOptions {
  batchId?: string
  quality?: QualityPreference
  metadata?: Partial<EditableMetadata>
  writeCover?: boolean
  writeLyrics?: boolean
  allowDuplicate?: boolean
}

interface ResolvedFile {
  path: string
  size: number
  extension: string
}

const MAX_RETRIES = 3
const DOWNLOAD_CONCURRENCY = 3

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function withRetry<T>(task: () => Promise<T>): Promise<T> {
  let lastError: unknown
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await task()
    } catch (error) {
      lastError = error
      if (attempt < MAX_RETRIES) await wait(400 * 2 ** (attempt - 1))
    }
  }
  throw lastError
}

class UploadManager {
  private running = false
  private active = new Set<string>()
  private uploadLock: Promise<void> = Promise.resolve()
  private appActive = AppState.currentState === 'active'
  private initialized = false

  initialize(): void {
    if (this.initialized) return
    this.initialized = true
    AppState.addEventListener('change', state => {
      this.appActive = state === 'active'
      if (this.appActive) this.pump()
    })
  }

  async enqueue(
    tracks: TrackRef[],
    options: EnqueueOptions = {}
  ): Promise<string[]> {
    this.initialize()
    const settings = useMobileStore.getState().settings
    const batchId = options.batchId ?? Crypto.randomUUID()
    const created: UploadDraft[] = tracks.map(track => {
      const id = Crypto.randomUUID()
      const now = Date.now()
      const metadata: EditableMetadata = {
        ...defaultMetadata(track),
        ...options.metadata,
        artists: options.metadata?.artists?.length
          ? options.metadata.artists
          : defaultMetadata(track).artists
      }
      return {
        id,
        batchId,
        track,
        requestedQuality: options.quality ?? settings.defaultQuality,
        metadata,
        writeCover: options.writeCover ?? settings.writeCover,
        writeLyrics: options.writeLyrics ?? settings.writeLyrics,
        allowDuplicate: options.allowDuplicate ?? false,
        stage: 'queued',
        progress: 0,
        attempts: 0,
        createdAt: now,
        updatedAt: now
      }
    })
    for (const task of created) await useMobileStore.getState().upsertTask(task)
    void this.pump()
    return created.map(task => task.id)
  }

  retryFailed(): void {
    const store = useMobileStore.getState()
    for (const task of store.tasks) {
      if (task.stage !== 'failed') continue
      void store.updateTask(task.id, {
        stage: 'queued',
        progress: 0,
        error: undefined,
        warning: undefined
      })
    }
    void this.pump()
  }

  cancel(id: string): void {
    const task = useMobileStore.getState().tasks.find(item => item.id === id)
    if (!task || this.active.has(id)) return
    void useMobileStore.getState().updateTask(id, {
      stage: 'cancelled',
      error: undefined
    })
  }

  async pump(): Promise<void> {
    this.initialize()
    if (this.running || !this.appActive) return
    this.running = true
    try {
      while (this.appActive) {
        const all = useMobileStore.getState().tasks
        const available = DOWNLOAD_CONCURRENCY - this.active.size
        const queued = all
          .filter(task => task.stage === 'queued' && !this.active.has(task.id))
          .sort((left, right) => left.createdAt - right.createdAt)
          .slice(0, Math.max(0, available))
        if (!queued.length) break
        for (const task of queued) {
          this.active.add(task.id)
          void this.process(task.id).finally(() => {
            this.active.delete(task.id)
            void this.pump()
          })
        }
        await wait(150)
        if (this.active.size >= DOWNLOAD_CONCURRENCY) break
      }
    } finally {
      this.running = false
    }
  }

  private update(id: string, patch: Partial<UploadDraft>): Promise<void> {
    return useMobileStore.getState().updateTask(id, patch)
  }

  private async process(id: string): Promise<void> {
    const store = useMobileStore.getState()
    const task = store.tasks.find(item => item.id === id)
    if (!task || task.stage !== 'queued') return
    let downloaded: ResolvedFile | undefined
    const warnings: string[] = []

    try {
      await this.update(id, {
        stage: 'resolving',
        progress: 2,
        error: undefined,
        warning: undefined,
        attempts: task.attempts + 1
      })
      const resolved = await withRetry(() =>
        sourceRuntime.resolveUrl(task.track, task.requestedQuality, 'upload')
      )
      await this.update(id, {
        stage: 'downloading',
        resolvedQuality: resolved.quality,
        progress: 7
      })
      downloaded = await withRetry(() => this.download(id, resolved.url, resolved.headers))
      const extension = downloaded.extension
      const filename = sanitizeFilename(
        `${joinArtists(task.metadata.artists) || '未知歌手'} - ${task.metadata.title}`,
        extension
      )

      await this.update(id, {
        stage: 'tagging',
        progress: 45,
        downloadedBytes: downloaded.size,
        totalBytes: downloaded.size
      })
      const settings = useMobileStore.getState().settings
      const mediaTrack: TrackRef = {
        ...task.track,
        title: task.metadata.title,
        artists: task.metadata.artists,
        album: task.metadata.album || task.track.album
      }
      try {
        const cover = task.writeCover ? await resolveCover(mediaTrack, settings) : undefined
        if (task.writeCover && !cover) warnings.push('未获取到封面，已跳过封面写入')
        const lyrics = task.writeLyrics
          ? await resolveLyrics(mediaTrack, task.metadata.lyrics, settings)
          : undefined
        if (task.writeLyrics && !lyrics) warnings.push('未获取到同步歌词，已跳过歌词写入')

        const format = formatFromFilename(downloaded.path)
        if (!format) {
          warnings.push(`无法识别 ${extension.toUpperCase()} 标签格式，已上传原文件`)
        } else {
          try {
            const base64 = await ReactNativeBlobUtil.fs.readFile(downloaded.path, 'base64')
            const output = await mobileTagWriter.writeTags({
              dataBase64: base64,
              format,
              metadata: task.metadata,
              cover: cover
                ? { mime: cover.mime, dataBase64: bytesToBase64(cover.data) }
                : undefined,
              lyrics: lyrics || undefined
            })
            await ReactNativeBlobUtil.fs.writeFile(
              downloaded.path,
              output.dataBase64,
              'base64'
            )
            downloaded.size = output.bytes
          } catch (error) {
            warnings.push(`标签写入失败，已上传原文件：${messageOf(error)}`)
          }
        }
      } catch (error) {
        warnings.push(`标签处理失败，已上传原文件：${messageOf(error)}`)
      }

      const md5 = await withRetry(() =>
        ReactNativeBlobUtil.fs.hash(downloaded!.path, 'md5')
      )
      const settingsAfterTag = useMobileStore.getState().settings
      if (!task.allowDuplicate && settingsAfterTag.autoSkipDuplicate) {
        const existingCloudId = await resolveCloudSongIdByMd5(md5).catch(() => undefined)
        if (existingCloudId) {
          await this.update(id, {
            stage: 'skipped',
            progress: 100,
            warning: [...warnings, '云盘中已存在相同 MD5 文件，已跳过'].join('；')
          })
          return
        }
      }

      await this.withUploadLock(async () => {
        await this.update(id, {
          stage: 'uploading',
          progress: 50,
          downloadedBytes: downloaded!.size,
          totalBytes: downloaded!.size
        })
        const token = await withRetry(() =>
          allocateUploadToken({
            md5,
            fileSize: downloaded!.size,
            filename
          })
        )
        if (token.needUpload) {
          await withRetry(() =>
            this.uploadFile(id, downloaded!.path, extension, md5, token.uploadUrl, token.uploadToken)
          )
        }
        const completedCloudId = await withRetry(() =>
          completeCloudUpload({
            songId: token.songId,
            resourceId: token.resourceId,
            md5,
            filename,
            song: task.metadata.title,
            artist: joinArtists(task.metadata.artists) || '未知歌手',
            album: task.metadata.album || '未知专辑'
          })
        )
        let resolvedCloudId: number | undefined
        try {
          resolvedCloudId = await resolveCloudSongIdByMd5(md5)
        } catch {
          // The completion response still provides a usable fallback ID.
        }
        const cloudSongId = resolvedCloudId ?? completedCloudId
        if (settingsAfterTag.autoMatchOnUpload && resolvedCloudId) {
          try {
            await autoMatchCloudSong({
              cloudId: resolvedCloudId,
              title: task.metadata.title,
              artist: task.metadata.artists[0] || '未知歌手',
              durationSec: task.track.durationSec
            })
          } catch (error) {
            warnings.push(`自动匹配失败：${messageOf(error)}`)
          }
        }
        await this.update(id, {
          stage: 'completed',
          progress: 100,
          cloudSongId,
          warning: warnings.length ? warnings.join('；') : undefined
        })
      })
    } catch (error) {
      await this.update(id, {
        stage: 'failed',
        progress: 0,
        error: messageOf(error),
        warning: warnings.length ? warnings.join('；') : undefined
      })
    } finally {
      if (!useMobileStore.getState().settings.keepDownloadedFiles && downloaded) {
        await ReactNativeBlobUtil.fs.unlink(downloaded.path).catch(() => undefined)
      }
    }
  }

  private async download(
    id: string,
    url: string,
    headers?: Record<string, string>
  ): Promise<ResolvedFile> {
    const extension = detectExtension(url)
    const directory = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/neteasehub`
    if (!(await ReactNativeBlobUtil.fs.exists(directory))) {
      await ReactNativeBlobUtil.fs.mkdir(directory)
    }
    const path = `${directory}/${id}.${extension}`
    let lastReport = 0
    const startedAt = Date.now()
    const response = await ReactNativeBlobUtil.config({
      path,
      overwrite: true,
      timeout: 10 * 60 * 1000
    })
      .fetch('GET', url, headers)
      .progress({ interval: 300 }, (received, total) => {
        const now = Date.now()
        const seconds = Math.max(1, (now - startedAt) / 1000)
        const totalNumber = Number(total) || 0
        const receivedNumber = Number(received) || 0
        if (now - lastReport < 300) return
        lastReport = now
        void this.update(id, {
          stage: 'downloading',
          progress: totalNumber ? 7 + Math.round((receivedNumber / totalNumber) * 35) : 20,
          downloadedBytes: receivedNumber,
          totalBytes: totalNumber || undefined,
          speedBytesPerSec: Math.round(receivedNumber / seconds)
        })
      })
    const status = response.info().status
    if (status < 200 || status >= 300) {
      await ReactNativeBlobUtil.fs.unlink(path).catch(() => undefined)
      throw new Error(`音频下载失败（HTTP ${status}）`)
    }
    const actualPath = response.path() || path
    const stat = await ReactNativeBlobUtil.fs.stat(actualPath)
    return {
      path: actualPath,
      size: Number(stat.size) || 0,
      extension: actualPath.split('.').pop()?.toLowerCase() || extension
    }
  }

  private async uploadFile(
    id: string,
    path: string,
    extension: string,
    md5: string,
    uploadUrl: string,
    uploadToken: string
  ): Promise<void> {
    let lastReport = 0
    const response = await ReactNativeBlobUtil.config({
      timeout: 10 * 60 * 1000
    })
      .fetch(
        'POST',
        uploadUrl,
        {
          'x-nos-token': uploadToken,
          'Content-MD5': md5,
          'Content-Type': MIME_BY_EXTENSION[extension] ?? 'application/octet-stream',
          'User-Agent': 'NetEaseHub-Mobile/0.1.0'
        },
        ReactNativeBlobUtil.wrap(path)
      )
      .uploadProgress({ interval: 300 }, (sent, total) => {
        const now = Date.now()
        if (now - lastReport < 300) return
        lastReport = now
        const totalNumber = Number(total) || 0
        const sentNumber = Number(sent) || 0
        void this.update(id, {
          progress: totalNumber ? 50 + Math.round((sentNumber / totalNumber) * 45) : 70
        })
      })
    const status = response.info().status
    if (status < 200 || status >= 300) {
      throw new Error(`上传失败（HTTP ${status}）`)
    }
  }

  private async withUploadLock<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.uploadLock
    let release: () => void = () => undefined
    this.uploadLock = new Promise<void>(resolve => {
      release = resolve
    })
    await previous
    try {
      return await task()
    } finally {
      release()
    }
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return globalThis.btoa(binary)
}

export const uploadManager = new UploadManager()
