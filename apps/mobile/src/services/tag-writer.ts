import type { EditableMetadata } from '@neteasehub/shared'
import { joinArtists } from '@neteasehub/shared'

export type TagFormat = 'mp3' | 'flac' | 'm4a' | 'aac' | 'wav' | 'ogg'

export interface TagCoverInput {
  mime: string
  dataBase64: string
}

export interface MobileTagWriteInput {
  dataBase64: string
  format: TagFormat
  metadata: EditableMetadata
  cover?: TagCoverInput
  lyrics?: string
}

export interface MobileTagWriteOutput {
  dataBase64: string
  bytes: number
}

interface PendingWrite {
  id: string
  chunks: string[]
  expected?: number
  resolve: (value: MobileTagWriteOutput) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
  output: string[]
}

interface BridgeMessage {
  type?: string
  id?: string
  seq?: number
  data?: string
  bytes?: number
  message?: string
}

const CHUNK_SIZE = 256 * 1024
const WRITE_TIMEOUT_MS = 180_000
const READY_TIMEOUT_MS = 30_000

class MobileTagWriter {
  private injector?: (script: string) => void
  private htmlSource?: string
  private ready = false
  private readyPromise?: Promise<void>
  private resolveReady?: () => void
  private rejectReady?: (error: Error) => void
  private pending = new Map<string, PendingWrite>()
  private queue: Promise<unknown> = Promise.resolve()

  configure(html: string): void {
    this.htmlSource = html
  }

  get source(): string | undefined {
    return this.htmlSource
  }

  attach(injector: (script: string) => void): void {
    this.injector = injector
    if (!this.readyPromise) {
      this.readyPromise = new Promise<void>((resolve, reject) => {
        this.resolveReady = resolve
        this.rejectReady = reject
      })
      this.readyPromise.catch(() => undefined)
    }
  }

  detach(): void {
    this.injector = undefined
    this.ready = false
    this.readyPromise = undefined
    this.resolveReady = undefined
    this.rejectReady = undefined
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error('标签写入器已断开'))
    }
    this.pending.clear()
  }

  markReady(): void {
    this.ready = true
    this.resolveReady?.()
  }

  handleMessage(raw: string): void {
    let message: BridgeMessage
    try {
      message = JSON.parse(raw) as BridgeMessage
    } catch {
      return
    }
    if (message.type === 'tag-writer-ready') {
      this.markReady()
      return
    }
    if (message.type === 'tag-writer-init-error') {
      const error = new Error(message.message || '标签写入器初始化失败')
      this.rejectReady?.(error)
      return
    }
    const id = message.id
    if (!id) return
    const pending = this.pending.get(id)
    if (!pending) return
    if (message.type === 'tag-writer-output') {
      const seq = message.seq ?? pending.output.length
      pending.output[seq] = message.data ?? ''
      return
    }
    if (message.type === 'tag-writer-done') {
      clearTimeout(pending.timer)
      this.pending.delete(id)
      pending.resolve({
        dataBase64: pending.output.join(''),
        bytes: message.bytes ?? 0
      })
      return
    }
    if (message.type === 'tag-writer-error') {
      clearTimeout(pending.timer)
      this.pending.delete(id)
      pending.reject(new Error(message.message || '标签写入失败'))
    }
  }

  writeTags(input: MobileTagWriteInput): Promise<MobileTagWriteOutput> {
    const run = this.queue.then(() => this.performWrite(input))
    this.queue = run.catch(() => undefined)
    return run
  }

  private async performWrite(input: MobileTagWriteInput): Promise<MobileTagWriteOutput> {
    await this.waitReady()
    const inject = this.injector
    if (!inject) throw new Error('标签写入器尚未挂载')
    const id = randomId()
    let pending!: PendingWrite
    const result = new Promise<MobileTagWriteOutput>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error('标签写入超时'))
      }, WRITE_TIMEOUT_MS)
      pending = { id, chunks: [], resolve, reject, timer, output: [] }
    })
    this.pending.set(id, pending)

    const metadata: EditableMetadata = {
      ...input.metadata,
      cover: undefined
    }
    inject(
      `window.__neteasehubTagWriter.begin(${JSON.stringify({
        id,
        format: input.format,
        metadata: {
          ...metadata,
          artistText: joinArtists(metadata.artists) || '未知歌手'
        },
        cover: input.cover,
        lyrics: input.lyrics
      })});true;`
    )
    let seq = 0
    for (let offset = 0; offset < input.dataBase64.length; offset += CHUNK_SIZE) {
      const chunk = input.dataBase64.slice(offset, offset + CHUNK_SIZE)
      inject(`window.__neteasehubTagWriter.chunk(${seq}, ${JSON.stringify(chunk)});true;`)
      seq += 1
      await new Promise(resolve => setTimeout(resolve, 0))
    }
    inject(`window.__neteasehubTagWriter.finish(${seq});true;`)

    try {
      return await result
    } finally {
      const entry = this.pending.get(id)
      if (entry) clearTimeout(entry.timer)
      this.pending.delete(id)
    }
  }

  private waitReady(): Promise<void> {
    if (this.ready) return Promise.resolve()
    if (!this.readyPromise) {
      return Promise.reject(new Error('标签写入器尚未初始化'))
    }
    return Promise.race([
      this.readyPromise,
      new Promise<void>((_, reject) => {
        setTimeout(() => reject(new Error('标签写入器启动超时')), READY_TIMEOUT_MS)
      })
    ])
  }
}

export function formatFromFilename(filename: string): TagFormat | undefined {
  const extension = filename.split('.').pop()?.toLowerCase()
  if (extension === 'mp3') return 'mp3'
  if (extension === 'flac') return 'flac'
  if (extension === 'm4a' || extension === 'mp4') return 'm4a'
  if (extension === 'aac') return 'aac'
  if (extension === 'wav') return 'wav'
  if (extension === 'ogg' || extension === 'opus') return 'ogg'
  return undefined
}

function randomId(): string {
  return `tag-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export const mobileTagWriter = new MobileTagWriter()
