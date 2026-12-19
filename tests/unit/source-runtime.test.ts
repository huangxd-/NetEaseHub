import { describe, expect, it } from 'vitest'
import {
  buildSourceRuntimeHtml,
  parseRuntimeMessage,
  selectSources,
  sourceQualities
} from '../../packages/source-runtime/src'
import type { SourceScriptInfo } from '../../packages/shared/src'

function source(
  id: string,
  priority: number,
  capabilities: SourceScriptInfo['capabilities'],
  enabled = true
): SourceScriptInfo {
  return {
    id,
    name: id,
    enabled,
    priority,
    capabilities
  }
}

describe('shared source runtime', () => {
  it('selects enabled scripts by priority and provider capability', () => {
    const selected = selectSources(
      [
        source('disabled', 0, { tx: ['flac'] }, false),
        source('second', 20, { tx: ['320k'] }),
        source('first', 10, { tx: ['128k'] }),
        source('other-provider', 0, { wy: ['flac'] })
      ],
      'tx'
    )
    expect(selected.map(item => item.id)).toEqual(['first', 'second'])
  })

  it('uses fast preview ordering and explicit quality without downgrade', () => {
    expect(sourceQualities('auto', ['flac24bit', 'flac', '320k', '128k'], 'preview')).toEqual([
      '128k',
      '320k',
      'flac',
      'flac24bit'
    ])
    expect(sourceQualities('auto', ['flac', '320k'], 'upload')).toEqual(['flac', '320k'])
    expect(sourceQualities('flac24bit', ['flac', '320k'], 'upload')).toEqual([])
  })

  it('emits an isolated LX runtime with bridge and 60-second-compatible requests', () => {
    const html = buildSourceRuntimeHtml(
      source('test-source', 0, { tx: ['128k'] })
    )
    expect(html).toContain('globalThis, \'lx\'')
    expect(html).toContain('window.ReactNativeWebView')
    expect(html).toContain('window.__neteaseHubDispatch')
    expect(html).toContain('headers')
    expect(html).toContain('md5')
  })

  it('inlines forge and pako for mobile LX crypto and compression', () => {
    const html = buildSourceRuntimeHtml(source('test-source', 0, { tx: ['128k'] }), {
      forge: 'window.forge={cipher:{}};',
      pako: 'window.pako={inflate(){}};'
    })
    expect(html).toContain('window.forge={cipher:{}};')
    expect(html).toContain('window.pako={inflate(){}};')
    expect(html).toContain('publicKeyFromPem')
    expect(html).toContain('createCipher')
    expect(html).toContain('pako.inflate')
  })

  it('rejects arbitrary postMessage payloads', () => {
    expect(parseRuntimeMessage('not-json')).toBeUndefined()
    expect(parseRuntimeMessage('{"type":"unknown"}')).toBeUndefined()
    expect(
      parseRuntimeMessage(
        '{"type":"response","requestKey":"1","ok":true,"result":{"url":"https://example.com/a.mp3"}}'
      )
    ).toMatchObject({ type: 'response', requestKey: '1', ok: true })
  })
})
