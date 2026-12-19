import { ID3_LYRICS_SCRIPT } from '@neteasehub/shared'

function prepareBrowserBundle(source: string): string {
  let script = source.replace(/import\.meta\.url/g, '"https://localhost/taglib-browser.js"')
  const exportIndex = script.lastIndexOf('export{')
  if (exportIndex >= 0) {
    script = `${script.slice(0, exportIndex)}window.__TagLibBundle={TagLib,createTagLib};`
  }
  return script.replace(/<\/script/gi, '<\\/script')
}

function prepareBrowserWrapper(source: string): string {
  let script = source.replace(/import\.meta\.url/g, '"https://localhost/taglib-wrapper.js"')
  script = script.replace(
    /export\s+default\s+createTagLibModule\s*;?\s*$/,
    'window.__createTagLibModule=createTagLibModule;'
  )
  return script.replace(/<\/script/gi, '<\\/script')
}

const PAGE_SCRIPT = String.raw`
let taglibInstance = null
let tagSession = null

function post(message) {
  try {
    window.ReactNativeWebView.postMessage(JSON.stringify(message))
  } catch {}
}

function decodeBase64(value) {
  const binary = atob(value || '')
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

function encodeBase64(bytes) {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

function parseLrcLines(lyrics) {
  const lines = []
  for (const rawLine of String(lyrics || '').split(/\r?\n/)) {
    const matches = Array.from(rawLine.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g))
    if (!matches.length) continue
    const text = rawLine.replace(/\[[^\]]+\]/g, '').trim()
    for (const match of matches) {
      const minutes = Number(match[1])
      const seconds = Number(match[2])
      const fraction = match[3] || '0'
      const milliseconds = Number(fraction.padEnd(3, '0').slice(0, 3))
      lines.push({ timeMs: (minutes * 60 + seconds) * 1000 + milliseconds, text })
    }
  }
  return lines.sort((left, right) => left.timeMs - right.timeMs)
}

${ID3_LYRICS_SCRIPT}

async function writeTags(input) {
  const file = await taglibInstance.open(decodeBase64(input.dataBase64))
  try {
    const metadata = input.metadata || {}
    const tag = file.tag()
    tag.setTitle(metadata.title || '')
    tag.setArtist(metadata.artistText || '未知歌手')
    if (metadata.album) tag.setAlbum(metadata.album)
    if (metadata.genre) tag.setGenre(metadata.genre)
    if (metadata.year) tag.setDate(metadata.year)
    if (metadata.trackNo || metadata.trackTotal) {
      tag.setTrack(metadata.trackNo || 0, metadata.trackTotal)
    }
    if (metadata.albumArtist) file.setProperty('ALBUMARTIST', metadata.albumArtist)
    if (metadata.discNo) {
      const disc = metadata.discTotal
        ? metadata.discNo + '/' + metadata.discTotal
        : String(metadata.discNo)
      file.setProperty('DISCNUMBER', disc)
    }
    if (input.cover && input.cover.dataBase64) {
      file.setPictures([
        {
          type: 'FrontCover',
          mimeType: input.cover.mime || 'image/jpeg',
          data: decodeBase64(input.cover.dataBase64),
          description: 'Cover (front)'
        }
      ])
    }
    const lyrics = String(input.lyrics || '').trim()
    if (lyrics) {
      try {
        file.setLyrics([{ text: lyrics, description: '', language: 'chi' }])
      } catch {}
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
        } catch {}
      }
      if (input.format === 'mp3' || input.format === 'aac') {
        writeId3LyricsFrame(file, lyrics)
      } else if (input.format === 'wav') {
        try {
          writeId3LyricsFrame(file, lyrics)
        } catch {
          try {
            file.setProperty('LYRICS', lyrics)
          } catch {}
        }
      } else {
        try {
          file.setProperty('LYRICS', lyrics)
        } catch {}
      }
    }
    if (!file.save({ id3v2Version: 4 })) throw new Error('标签保存失败')
    const buffer = file.getFileBuffer()
    return buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  } finally {
    file.dispose()
  }
}

window.__neteasehubTagWriter = {
  begin(payload) {
    tagSession = { ...payload, chunks: [] }
  },
  chunk(seq, data) {
    if (tagSession) tagSession.chunks[seq] = data
  },
  async finish(count) {
    const session = tagSession
    tagSession = null
    if (!session) return
    const id = session.id
    try {
      if (!taglibInstance) throw new Error('标签引擎尚未就绪')
      const chunks = []
      for (let index = 0; index < count; index++) chunks.push(session.chunks[index] || '')
      const output = await writeTags({
        dataBase64: chunks.join(''),
        format: session.format,
        metadata: session.metadata,
        cover: session.cover,
        lyrics: session.lyrics
      })
      const base64 = encodeBase64(output)
      const size = 512 * 1024
      let seq = 0
      for (let offset = 0; offset < base64.length; offset += size) {
        post({ type: 'tag-writer-output', id, seq, data: base64.slice(offset, offset + size) })
        seq += 1
      }
      post({ type: 'tag-writer-done', id, bytes: output.byteLength })
    } catch (error) {
      post({
        type: 'tag-writer-error',
        id,
        message: error && error.message ? error.message : String(error)
      })
    }
  }
}

;(async () => {
  try {
    const wasmBinary = decodeBase64(WASM_BASE64)
    const module = await window.__createTagLibModule({ wasmBinary })
    taglibInstance = await window.__TagLibBundle.createTagLib(module)
    post({ type: 'tag-writer-ready' })
  } catch (error) {
    post({
      type: 'tag-writer-init-error',
      message: error && error.message ? error.message : String(error)
    })
  }
})()
`

export function buildTagWriterHtml(
  browserBundle: string,
  browserWrapper: string,
  wasmBase64: string
): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
</head>
<body>
<script>${prepareBrowserWrapper(browserWrapper)}</script>
<script>${prepareBrowserBundle(browserBundle)}</script>
<script>
const WASM_BASE64 = ${JSON.stringify(wasmBase64)};
${PAGE_SCRIPT}
</script>
</body>
</html>`
}
