import type { AppSettings, TrackRef } from '@neteasehub/shared'
import { diceCoefficient, joinArtists } from '@neteasehub/shared'
import { sourceRuntime } from './source-runtime'

const LRC_TIME = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/
const PLACEHOLDER = /\{(title|artist|artists|album|duration|provider|songId)\}/g

export interface CoverImage {
  mime: string
  data: Uint8Array
}

function decodeBase64Text(value: string): string | undefined {
  try {
    const bytes = Uint8Array.from(atob(value.trim()), char => char.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  } catch {
    return undefined
  }
}

export function normalizeSyncedLrc(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  const text = LRC_TIME.test(value) ? value : decodeBase64Text(value)
  if (!text || !LRC_TIME.test(text)) return undefined
  return text.replace(/\r\n?/g, '\n').trim()
}

function formatLrcTime(value: unknown): string {
  const seconds = Number(value)
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.00'
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${(seconds % 60)
    .toFixed(2)
    .padStart(5, '0')}`
}

function decodeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
      ...(init?.headers ?? {})
    }
  })
  if (!response.ok) throw new Error(`歌词接口请求失败 (${response.status})`)
  return (await response.json()) as T
}

async function builtInLyric(track: TrackRef): Promise<string | undefined> {
  try {
    if (track.provider === 'tx') {
      const body = await requestJson<Record<string, any>>(
        'https://u.y.qq.com/cgi-bin/musicu.fcg',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Referer: 'https://y.qq.com/' },
          body: JSON.stringify({
            comm: { ct: '19', cv: '1859', uin: '0' },
            req: {
              method: 'GetPlayLyricInfo',
              module: 'music.musichallSong.PlayLyricInfo',
              param: {
                format: 'json',
                crypt: 0,
                ct: 19,
                cv: 1873,
                interval: 0,
                lrc_t: 0,
                qrc: 0,
                qrc_t: 0,
                roma: 0,
                roma_t: 0,
                songID: Number(track.native.songId),
                trans: 0,
                trans_t: 0,
                type: -1
              }
            }
          })
        }
      )
      return normalizeSyncedLrc(body.req?.data?.lyric)
    }

    if (track.provider === 'kw') {
      const id = String(track.native.songmid ?? '')
      const body = await requestJson<Record<string, any>>(
        `https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=${encodeURIComponent(id)}`
      )
      const lrc = (body.data?.lrclist ?? [])
        .map((line: Record<string, unknown>) =>
          line.lineLyric
            ? `[${formatLrcTime(line.time)}]${decodeHtml(line.lineLyric)}`
            : ''
        )
        .filter(Boolean)
        .join('\n')
      return normalizeSyncedLrc(lrc)
    }

    if (track.provider === 'kg') {
      const hash = String(track.native.hash ?? '')
      const keyword = `${track.artists[0] ?? ''} - ${track.title}`
      const search = await requestJson<Record<string, any>>(
        `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(keyword)}&hash=${encodeURIComponent(hash)}&timelength=${Math.round((track.durationSec ?? 0) * 1000)}&lrctxt=1`,
        {
          headers: {
            'KG-RC': '1',
            'KG-THash': 'expand_search_manager.cpp:852736169:451'
          }
        }
      )
      const candidate = search.candidates?.[0]
      if (!candidate?.id || !candidate?.accesskey) return undefined
      const download = await requestJson<Record<string, any>>(
        `https://lyrics.kugou.com/download?ver=1&client=pc&id=${candidate.id}&accesskey=${encodeURIComponent(candidate.accesskey)}&fmt=lrc&charset=utf8`
      )
      return normalizeSyncedLrc(download.content)
    }

    if (track.provider === 'wy') {
      const id = String(track.native.songmid ?? '')
      const body = await requestJson<Record<string, any>>(
        `https://music.163.com/api/song/lyric?id=${encodeURIComponent(id)}&lv=-1&kv=-1&tv=-1`,
        { headers: { Referer: 'https://music.163.com/' } }
      )
      return normalizeSyncedLrc(body.lrc?.lyric)
    }

    if (track.provider === 'mg' && track.native.lrcUrl) {
      const response = await fetch(String(track.native.lrcUrl))
      return normalizeSyncedLrc(await response.text())
    }
  } catch {
    return undefined
  }
  return undefined
}

async function lrclibLyric(track: TrackRef): Promise<string | undefined> {
  const params = new URLSearchParams({
    track_name: track.title,
    artist_name: track.artists[0] ?? ''
  })
  if (track.album) params.set('album_name', track.album)
  if (track.durationSec) params.set('duration', String(Math.round(track.durationSec)))
  try {
    const direct = await requestJson<Record<string, any>>(
      `https://lrclib.net/api/get?${params}`
    )
    const synced = normalizeSyncedLrc(direct.syncedLyrics)
    if (synced) return synced
  } catch {
    // Search fallback.
  }
  try {
    const candidates = await requestJson<Array<Record<string, any>>>(
      `https://lrclib.net/api/search?${params}`
    )
    const ranked = candidates
      .filter(candidate => normalizeSyncedLrc(candidate.syncedLyrics))
      .map(candidate => {
        const title = diceCoefficient(track.title, String(candidate.trackName ?? ''))
        const artist = diceCoefficient(track.artists[0] ?? '', String(candidate.artistName ?? ''))
        const delta =
          track.durationSec && candidate.duration
            ? Math.abs(track.durationSec - Number(candidate.duration))
            : 0
        return {
          candidate,
          score: title * 0.6 + artist * 0.3 + Math.max(0, 1 - delta / 8) * 0.1,
          delta
        }
      })
      .filter(item => item.delta <= 8)
      .sort((left, right) => right.score - left.score)
    return ranked[0] ? normalizeSyncedLrc(ranked[0].candidate.syncedLyrics) : undefined
  } catch {
    return undefined
  }
}

function nativeSongId(track: TrackRef): string {
  const value =
    track.native.songId ??
    track.native.songmid ??
    track.native.hash ??
    track.native.copyrightId ??
    track.native.audioId ??
    track.native.id
  return value == null ? '' : String(value)
}

function customApiUrl(template: string | undefined, track: TrackRef): string | undefined {
  const source = template?.trim()
  if (!source) return undefined
  const values: Record<string, string> = {
    title: track.title,
    artist: track.artists[0] ?? '',
    artists: joinArtists(track.artists),
    album: track.album ?? '',
    duration: track.durationSec ? String(Math.round(track.durationSec)) : '',
    provider: track.provider,
    songId: nativeSongId(track)
  }
  try {
    if (PLACEHOLDER.test(source)) {
      PLACEHOLDER.lastIndex = 0
      return source.replace(PLACEHOLDER, (_match, key: string) =>
        encodeURIComponent(values[key] ?? '')
      )
    }
    PLACEHOLDER.lastIndex = 0
    const url = new URL(source)
    if (!['http:', 'https:'].includes(url.protocol)) return undefined
    for (const [key, value] of Object.entries(values)) url.searchParams.set(key, value)
    return url.toString()
  } catch {
    return undefined
  } finally {
    PLACEHOLDER.lastIndex = 0
  }
}

function extractLyrics(value: unknown, depth = 0): string | undefined {
  if (depth > 5 || value == null) return undefined
  if (typeof value === 'string') return normalizeSyncedLrc(value)
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = extractLyrics(item, depth + 1)
      if (found) return found
    }
    return undefined
  }
  if (typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  for (const key of ['syncedLyrics', 'lyrics', 'lyric', 'lrc']) {
    const found = extractLyrics(record[key], depth + 1)
    if (found) return found
  }
  for (const item of Object.values(record)) {
    const found = extractLyrics(item, depth + 1)
    if (found) return found
  }
  return undefined
}

async function customLyric(track: TrackRef, template: string): Promise<string | undefined> {
  const url = customApiUrl(template, track)
  if (!url) return undefined
  try {
    const response = await fetch(url)
    if (!response.ok) return undefined
    const text = await response.text()
    const direct = normalizeSyncedLrc(text)
    if (direct) return direct
    try {
      return extractLyrics(JSON.parse(text))
    } catch {
      return undefined
    }
  } catch {
    return undefined
  }
}

export async function resolveLyrics(
  track: TrackRef,
  manual: string | undefined,
  settings: AppSettings
): Promise<string | undefined> {
  if (manual?.trim()) return normalizeSyncedLrc(manual) ?? manual.trim()
  const script = normalizeSyncedLrc(await sourceRuntime.requestLyric(track))
  if (script) return script
  const builtIn = await builtInLyric(track)
  if (builtIn) return builtIn
  if (settings.lrclibEnabled) {
    const lrclib = await lrclibLyric(track)
    if (lrclib) return lrclib
  }
  if (settings.customLyricsApiUrl) {
    return customLyric(track, settings.customLyricsApiUrl)
  }
  return undefined
}

function sniffImageMime(data: Uint8Array): string | undefined {
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    return 'image/png'
  }
  if (
    data[0] === 0x52 &&
    data[1] === 0x49 &&
    data[2] === 0x46 &&
    data[3] === 0x46 &&
    data[8] === 0x57
  ) {
    return 'image/webp'
  }
  return undefined
}

async function downloadImage(url: string): Promise<CoverImage | undefined> {
  try {
    const parsed = new URL(url, 'https://music.163.com')
    if (!['http:', 'https:'].includes(parsed.protocol)) return undefined
    const response = await fetch(parsed.toString(), { headers: { Accept: 'image/*' } })
    if (!response.ok) return undefined
    const data = new Uint8Array(await response.arrayBuffer())
    if (!data.byteLength || data.byteLength > 10 * 1024 * 1024) return undefined
    const mime =
      sniffImageMime(data) ??
      (response.headers.get('content-type')?.startsWith('image/')
        ? response.headers.get('content-type')!.split(';')[0]
        : undefined)
    return mime ? { mime, data } : undefined
  } catch {
    return undefined
  }
}

function extractCoverUrl(value: unknown, depth = 0): string | undefined {
  if (depth > 6 || value == null) return undefined
  if (typeof value === 'string') {
    return /^https?:\/\//i.test(value) || value.startsWith('data:image/') ? value : undefined
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = extractCoverUrl(item, depth + 1)
      if (found) return found
    }
    return undefined
  }
  if (typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  for (const [key, item] of Object.entries(record)) {
    if (!/cover|pic|image|artwork|thumb|poster/i.test(key)) continue
    const found = extractCoverUrl(item, depth + 1)
    if (found) return found
  }
  return undefined
}

export async function resolveCover(
  track: TrackRef,
  settings: AppSettings
): Promise<CoverImage | undefined> {
  for (const candidate of [
    track.coverUrl,
    await sourceRuntime.requestPic(track),
    customApiUrl(settings.customCoverApiUrl, track)
  ]) {
    if (!candidate) continue
    try {
      const response = await fetch(candidate, { headers: { Accept: 'image/*, application/json' } })
      if (!response.ok) continue
      const data = new Uint8Array(await response.arrayBuffer())
      const mime = sniffImageMime(data)
      if (mime) return { mime, data }
      const text = new TextDecoder().decode(data)
      const payload = JSON.parse(text)
      const coverUrl = extractCoverUrl(payload)
      if (coverUrl) {
        if (coverUrl.startsWith('data:image/')) {
          const match = coverUrl.match(/^data:(image\/[^;]+);base64,(.+)$/)
          if (match) {
            return {
              mime: match[1],
              data: Uint8Array.from(atob(match[2]), char => char.charCodeAt(0))
            }
          }
        } else {
          const image = await downloadImage(coverUrl)
          if (image) return image
        }
      }
    } catch {
      // Continue with the next source.
    }
  }
  return undefined
}
