import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const probe = fileURLToPath(new URL('./helpers/mobile-tag-writer-probe.mjs', import.meta.url))

interface ProbeResult {
  title?: string
  lyricsFrame?: string
  hasUslt: boolean
}

function runProbe(): ProbeResult {
  const output = execFileSync(process.execPath, [probe], { encoding: 'utf8' })
  return JSON.parse(output) as ProbeResult
}

describe('mobile tag writer', () => {
  it('writes NetEase-compatible TXXX:LYRICS next to USLT for MP3', () => {
    const result = runProbe()

    expect(result.title).toBe('大梦归')
    expect(result.lyricsFrame).toBe('[ti:大梦归]\n[00:01.00]第一行\n[00:03.50]第二行')
    expect(result.hasUslt).toBe(true)
  })
})
