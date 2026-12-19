import { describe, expect, it } from 'vitest'
import { ID3_LYRICS_SCRIPT } from '@neteasehub/shared'

interface Frame {
  id: string
  data: Uint8Array
}

interface FrameFile {
  getId3v2Frames(id: string): Frame[]
  setId3v2Frames(id: string, frames: Uint8Array[]): void
}

interface Helpers {
  buildTxxxFrame: (description: string, text: string) => Uint8Array
  readTxxxDescription: (data: Uint8Array) => string
  writeId3LyricsFrame: (file: FrameFile, lyrics: string) => void
}

function loadHelpers(): Helpers {
  return new Function(
    `${ID3_LYRICS_SCRIPT}; return { buildTxxxFrame, readTxxxDescription, writeId3LyricsFrame }`
  )() as Helpers
}

function encodeTxxx(description: string, text: string, encoding = 3): Uint8Array {
  const name = new TextEncoder().encode(description)
  const value = new TextEncoder().encode(text)
  const frame = new Uint8Array(1 + name.length + 1 + value.length)
  frame[0] = encoding
  frame.set(name, 1)
  frame[1 + name.length] = 0
  frame.set(value, name.length + 2)
  return frame
}

function readValue(frame: Uint8Array): string {
  const rest = frame.subarray(1)
  const end = rest.indexOf(0)
  return new TextDecoder('utf-8').decode(rest.subarray(end + 1))
}

describe('mobile ID3 lyrics frame', () => {
  it('builds a UTF-8 TXXX:LYRICS frame that NetEase reads', () => {
    const { buildTxxxFrame, readTxxxDescription } = loadHelpers()
    const lrc = '[00:01.00]第一行\n[00:03.50]第二行'
    const frame = buildTxxxFrame('LYRICS', lrc)

    expect(frame[0]).toBe(3)
    expect(readTxxxDescription(frame)).toBe('LYRICS')
    expect(readValue(frame)).toBe(lrc)
  })

  it('keeps foreign TXXX frames while replacing an existing lyrics frame', () => {
    const { writeId3LyricsFrame, readTxxxDescription } = loadHelpers()
    const replayGain = encodeTxxx('REPLAYGAIN_TRACK_GAIN', '-6.54 dB')
    const oldLyrics = encodeTxxx('LYRICS', '[00:00.00]旧歌词')
    let written: Uint8Array[] = []
    const file: FrameFile = {
      getId3v2Frames: () => [
        { id: 'TXXX', data: replayGain },
        { id: 'TXXX', data: oldLyrics }
      ],
      setId3v2Frames: (_id, frames) => {
        written = frames
      }
    }

    writeId3LyricsFrame(file, '[00:02.00]新歌词')

    expect(written).toHaveLength(2)
    const descriptions = written.map(readTxxxDescription)
    expect(descriptions).toEqual(['REPLAYGAIN_TRACK_GAIN', 'LYRICS'])
    expect(readValue(written[1])).toBe('[00:02.00]新歌词')
  })

  it('writes lyrics even when reading existing frames fails', () => {
    const { writeId3LyricsFrame, readTxxxDescription } = loadHelpers()
    let written: Uint8Array[] = []
    const file: FrameFile = {
      getId3v2Frames: () => {
        throw new Error('unsupported')
      },
      setId3v2Frames: (_id, frames) => {
        written = frames
      }
    }

    writeId3LyricsFrame(file, '[00:01.00]歌词')

    expect(written).toHaveLength(1)
    expect(readTxxxDescription(written[0])).toBe('LYRICS')
  })
})
