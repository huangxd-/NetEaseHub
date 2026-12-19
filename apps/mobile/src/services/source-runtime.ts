import * as ExpoCrypto from 'expo-crypto'
import type {
  ProviderId,
  Quality,
  SourceRuntimeStatus,
  SourceScriptInfo,
  TrackRef
} from '@neteasehub/shared'
import { MAX_SCRIPT_BYTES, parseSourceHeader } from '@neteasehub/shared'
import {
  buildSourceRuntimeHtml,
  parseRuntimeMessage,
  runtimeDispatchScript,
  selectSources,
  sourceQualities,
  trackRequest,
  type ResolvedAudio,
  type RuntimeRequest,
  type SourceRuntimeLibraries
} from '@neteasehub/source-runtime'

export interface RuntimeHandle {
  injectJavaScript: (script: string) => void
}

interface PendingRequest {
  resolve: (value: any) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export type SourceStatusListener = (status: SourceRuntimeStatus) => void

class SourceRuntimeManager {
  private readonly handles = new Map<string, RuntimeHandle>()
  private readonly ready = new Map<string, Promise<Partial<Record<ProviderId, Quality[]>>>>()
  private readonly readyResolvers = new Map<
    string,
    (capabilities: Partial<Record<ProviderId, Quality[]>>) => void
  >()
  private readonly pending = new Map<string, PendingRequest>()
  private sources: SourceScriptInfo[] = []
  private statusListener?: SourceStatusListener
  private libraries: SourceRuntimeLibraries = {}

  setLibraries(libraries: SourceRuntimeLibraries): void {
    this.libraries = libraries
  }

  setSources(sources: SourceScriptInfo[]): void {
    this.sources = sources
  }

  setStatusListener(listener: SourceStatusListener | undefined): void {
    this.statusListener = listener
  }

  register(scriptId: string, handle: RuntimeHandle): void {
    this.handles.set(scriptId, handle)
    if (!this.ready.has(scriptId)) {
      this.ready.set(
        scriptId,
        new Promise(resolve => this.readyResolvers.set(scriptId, resolve))
      )
    }
  }

  unregister(scriptId: string): void {
    this.handles.delete(scriptId)
    this.ready.delete(scriptId)
    this.readyResolvers.delete(scriptId)
  }

  html(script: SourceScriptInfo): string {
    return buildSourceRuntimeHtml(script, this.libraries)
  }

  handleMessage(scriptId: string, raw: string): void {
    const message = parseRuntimeMessage(raw)
    if (!message) return
    if (message.type === 'status') {
      if (message.status.status === 'ready') {
        this.readyResolvers.get(scriptId)?.(message.status.capabilities)
      } else if (message.status.status === 'failed') {
        this.readyResolvers.get(scriptId)?.({})
      }
      this.statusListener?.(message.status)
      return
    }
    if (message.type === 'response') {
      const pending = this.pending.get(message.requestKey)
      if (!pending) return
      clearTimeout(pending.timer)
      this.pending.delete(message.requestKey)
      if (message.ok) pending.resolve(message.result)
      else pending.reject(new Error(message.error ?? '音源请求失败'))
    }
  }

  private waitReady(
    scriptId: string,
    timeout = 20_000
  ): Promise<Partial<Record<ProviderId, Quality[]>>> {
    const ready = this.ready.get(scriptId)
    if (!ready) return Promise.resolve({})
    return Promise.race([
      ready,
      new Promise<Partial<Record<ProviderId, Quality[]>>>(resolve =>
        setTimeout(() => resolve({}), timeout)
      )
    ])
  }

  private async request(
    script: SourceScriptInfo,
    request: RuntimeRequest,
    timeout = 20_000
  ): Promise<any> {
    const handle = this.handles.get(script.id)
    if (!handle) throw new Error('音源运行时尚未加载')
    const capabilities = await this.waitReady(script.id)
    if (!capabilities[request.data.source]?.length) {
      throw new Error(`${script.name} 不支持 ${request.data.source} 平台`)
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(request.requestKey)
        reject(new Error('音源请求超时'))
      }, timeout)
      this.pending.set(request.requestKey, { resolve, reject, timer })
      handle.injectJavaScript(runtimeDispatchScript(request))
    })
  }

  async resolveUrl(
    track: TrackRef,
    preference: 'auto' | Quality,
    purpose: 'upload' | 'preview'
  ): Promise<ResolvedAudio> {
    const errors: string[] = []
    for (const script of selectSources(this.sources, track.provider)) {
      const capabilities = script.capabilities?.[track.provider] ?? []
      for (const quality of sourceQualities(preference, capabilities, purpose)) {
        try {
          const result = await this.request(script, {
            type: 'request',
            requestKey: ExpoCrypto.randomUUID(),
            data: {
              source: track.provider,
              action: 'musicUrl',
              info: { type: quality, musicInfo: track.native }
            }
          })
          if (typeof result?.url !== 'string' || !/^https?:\/\//i.test(result.url)) {
            throw new Error('音源返回了无效播放地址')
          }
          return {
            url: result.url,
            headers:
              result.headers && typeof result.headers === 'object'
                ? (result.headers as Record<string, string>)
                : undefined,
            quality,
            scriptId: script.id,
            scriptName: script.name
          }
        } catch (error) {
          errors.push(`${script.name}/${quality}: ${error instanceof Error ? error.message : error}`)
        }
      }
    }
    throw new Error(errors.at(-1) ?? '没有可用的洛雪兼容音源脚本')
  }

  async requestLyric(track: TrackRef): Promise<string | undefined> {
    for (const script of selectSources(this.sources, track.provider)) {
      try {
        const result = await this.request(
          script,
          trackRequest(ExpoCrypto.randomUUID(), track, 'lyric'),
          12_000
        )
        if (typeof result?.lyric === 'string') return result.lyric
      } catch {
        // Next script.
      }
    }
    return undefined
  }

  async requestPic(track: TrackRef): Promise<string | undefined> {
    for (const script of selectSources(this.sources, track.provider)) {
      try {
        const result = await this.request(
          script,
          trackRequest(ExpoCrypto.randomUUID(), track, 'pic'),
          12_000
        )
        if (typeof result?.url === 'string') return result.url
      } catch {
        // Next script.
      }
    }
    return undefined
  }
}

export const sourceRuntime = new SourceRuntimeManager()

export async function importSourceText(
  value: string,
  sourceUrl?: string
): Promise<SourceScriptInfo> {
  if (new TextEncoder().encode(value).byteLength > MAX_SCRIPT_BYTES) {
    throw new Error('音源脚本不能超过 2 MB')
  }
  if (!value.includes('globalThis.lx') && !value.includes('EVENT_NAMES')) {
    throw new Error('这不是有效的洛雪自定义音源脚本')
  }
  const header = parseSourceHeader(value)
  return {
    id: ExpoCrypto.randomUUID(),
    name: header.name,
    description: header.description,
    version: header.version,
    author: header.author,
    homepage: header.homepage,
    sourceUrl,
    enabled: true,
    priority: 999,
    script: value,
    capabilities: {},
    lastCheckedAt: Date.now()
  }
}

export async function fetchSourceFromUrl(url: string): Promise<SourceScriptInfo> {
  if (!/^https?:\/\//i.test(url)) throw new Error('音源地址必须是 HTTP/HTTPS URL')
  const response = await fetch(url)
  if (!response.ok) throw new Error(`下载音源失败 (${response.status})`)
  return importSourceText(await response.text(), url)
}
