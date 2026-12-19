import { TagLib, type LoadTagLibOptions } from 'taglib-wasm'
import type { EditableMetadata } from '@neteasehub/shared'
import { joinArtists } from '@neteasehub/shared'

export type TagFormat = 'mp3' | 'flac' | 'm4a' | 'aac' | 'wav' | 'ogg'

export interface TagCover {
  mime: string
  data: Uint8Array
}

export interface TagExtras {
  cover?: TagCover
  lyrics?: string
}

export interface TagWriteInput {
  data: Uint8Array
  format: TagFormat
  metadata: EditableMetadata
  extras?: TagExtras
}

export interface TagWriteResult {
  data: Uint8Array
  bytes: number
}

let taglibPromise: Promise<TagLib> | undefined

export function configureTagLib(options?: LoadTagLibOptions): void {
  taglibPromise = TagLib.initialize(options)
}

function getTagLib(): Promise<TagLib> {
  taglibPromise ??= TagLib.initialize()
  return taglibPromise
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

export async function writeTagsBuffer(input: TagWriteInput): Promise<TagWriteResult> {
  const taglib = await getTagLib()
  const file = await taglib.open(input.data)
  try {
    const tag = file.tag()
    tag.setTitle(input.metadata.title)
    tag.setArtist(joinArtists(input.metadata.artists) || '未知歌手')
    if (input.metadata.album) tag.setAlbum(input.metadata.album)
    if (input.metadata.genre) tag.setGenre(input.metadata.genre)
    if (input.metadata.year) tag.setDate(input.metadata.year)
    if (input.metadata.trackNo || input.metadata.trackTotal) {
      tag.setTrack(input.metadata.trackNo ?? 0, input.metadata.trackTotal)
    }

    if (input.metadata.albumArtist) {
      file.setProperty('ALBUMARTIST', input.metadata.albumArtist)
    }
    if (input.metadata.discNo) {
      const disc = input.metadata.discTotal
        ? `${input.metadata.discNo}/${input.metadata.discTotal}`
        : String(input.metadata.discNo)
      file.setProperty('DISCNUMBER', disc)
    }

    const extras = input.extras ?? {}
    const cover = extras.cover ?? decodeMetadataCover(input.metadata)
    if (cover) {
      file.setPictures([
        {
          type: 'FrontCover',
          mimeType: cover.mime,
          data: cover.data,
          description: 'Cover (front)'
        }
      ])
    }

    if (extras.lyrics?.trim()) {
      const lyrics = extras.lyrics.trim()
      try {
        file.setLyrics([{ text: lyrics, description: '', language: 'chi' }])
      } catch {
        // Formats without an unsynchronized lyrics field fall back to the text tag.
      }
      const synchronized = parseLrcLines(lyrics)
      if (synchronized.length) {
        try {
          file.setSynchronizedLyrics([
            {
              language: 'chi',
              description: '',
              type: 'lyrics',
              timestampFormat: 'ms',
              lines: synchronized
            }
          ])
        } catch {
          // Formats such as FLAC/Vorbis keep synchronized LRC in the text field.
        }
      }
      if (['mp3', 'aac', 'wav'].includes(input.format)) {
        try {
          writeId3LyricsFrame(file, lyrics)
        } catch {
          // WAV and legacy ID3 layouts may reject raw frames; keep the other tags.
        }
      } else {
        try {
          file.setProperty('LYRICS', lyrics)
        } catch {
          // Vorbis/MP4 lyric fields are optional.
        }
      }
    }

    if (!file.save({ id3v2Version: 4 })) {
      throw new Error('标签保存失败')
    }
    const data = file.getFileBuffer()
    return { data: new Uint8Array(data), bytes: data.byteLength }
  } finally {
    file.dispose()
  }
}

interface Id3FrameSource {
  getId3v2Frames(id: string): Array<{ data: Uint8Array }>
  setId3v2Frames(id: string, frames: Uint8Array[]): void
}

function buildTxxxFrame(description: string, text: string): Uint8Array {
  const encoder = new TextEncoder()
  const name = encoder.encode(description)
  const value = encoder.encode(text)
  const frame = new Uint8Array(1 + name.length + 1 + value.length)
  frame[0] = 3
  frame.set(name, 1)
  frame[1 + name.length] = 0
  frame.set(value, 1 + name.length + 1)
  return frame
}

function readTxxxDescription(data: Uint8Array): string {
  if (!data?.length) return ''
  const rest = data.subarray(1)
  let end = rest.indexOf(0)
  if (end < 0) end = rest.length
  const raw = rest.subarray(0, end)
  try {
    if (data[0] === 1) return new TextDecoder('utf-16').decode(raw)
    if (data[0] === 2) return new TextDecoder('utf-16be').decode(raw)
    return new TextDecoder(data[0] === 0 ? 'latin1' : 'utf-8').decode(raw)
  } catch {
    return ''
  }
}

function writeId3LyricsFrame(file: unknown, lyrics: string): void {
  const source = file as Id3FrameSource
  let frames: Uint8Array[]
  try {
    frames = (source.getId3v2Frames('TXXX') ?? [])
      .filter(frame => readTxxxDescription(frame.data).toUpperCase() !== 'LYRICS')
      .map(frame => frame.data)
  } catch {
    frames = []
  }
  frames.push(buildTxxxFrame('LYRICS', lyrics))
  source.setId3v2Frames('TXXX', frames)
}

function parseLrcLines(lyrics: string): Array<{ timeMs: number; text: string }> {
  const lines: Array<{ timeMs: number; text: string }> = []
  for (const rawLine of lyrics.split(/\r?\n/)) {
    const matches = Array.from(
      rawLine.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)
    )
    if (!matches.length) continue
    const text = rawLine.replace(/\[[^\]]+\]/g, '').trim()
    for (const match of matches) {
      const minutes = Number(match[1])
      const seconds = Number(match[2])
      const fraction = match[3] ?? '0'
      const milliseconds = Number(fraction.padEnd(3, '0').slice(0, 3))
      lines.push({
        timeMs: (minutes * 60 + seconds) * 1000 + milliseconds,
        text
      })
    }
  }
  return lines.sort((left, right) => left.timeMs - right.timeMs)
}

function decodeMetadataCover(metadata: EditableMetadata): TagCover | undefined {
  if (!metadata.cover?.dataBase64) return undefined
  const binary = globalThis.atob(metadata.cover.dataBase64)
  const data = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) {
    data[index] = binary.charCodeAt(index)
  }
  return { mime: metadata.cover.mime, data }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return globalThis.btoa(binary)
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = globalThis.atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}
