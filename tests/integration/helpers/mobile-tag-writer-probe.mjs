import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseBuffer } from 'music-metadata'
import { ID3_LYRICS_SCRIPT } from '../../../packages/shared/src/id3-lyrics.ts'

const assets = fileURLToPath(new URL('../../../apps/mobile/assets/', import.meta.url))
const fixture = fileURLToPath(new URL('../../fixtures/silence.mp3', import.meta.url))
const lrc = '[ti:大梦归]\n[00:01.00]第一行\n[00:03.50]第二行'

globalThis.window = globalThis

const wrapper = readFileSync(`${assets}taglib-wrapper.js.txt`, 'utf8')
  .replace(/import\.meta\.url/g, '"file:///tmp/taglib-wrapper.js"')
  .replace(
    /export\s+default\s+createTagLibModule\s*;?\s*$/,
    'window.__createTagLibModule=createTagLibModule;'
  )
const bundleSource = readFileSync(`${assets}taglib-browser.js.txt`, 'utf8').replace(
  /import\.meta\.url/g,
  '"file:///tmp/taglib-browser.js"'
)
const exportIndex = bundleSource.lastIndexOf('export{')
const bundle =
  exportIndex >= 0
    ? `${bundleSource.slice(0, exportIndex)}window.__TagLibBundle={TagLib,createTagLib};`
    : bundleSource

new Function(wrapper)()
new Function(bundle)()

const module = await window.__createTagLibModule({
  wasmBinary: readFileSync(`${assets}taglib-web.wasm`)
})
const taglib = await window.__TagLibBundle.createTagLib(module)
const { writeId3LyricsFrame } = new Function(
  `${ID3_LYRICS_SCRIPT}; return { writeId3LyricsFrame }`
)()

const file = await taglib.open(new Uint8Array(readFileSync(fixture)))
let output
try {
  const tag = file.tag()
  tag.setTitle('大梦归')
  tag.setArtist('周深')
  tag.setAlbum('兰香如故')
  file.setLyrics([{ text: lrc, description: '', language: 'chi' }])
  writeId3LyricsFrame(file, lrc)
  if (!file.save({ id3v2Version: 4 })) throw new Error('标签保存失败')
  output = new Uint8Array(file.getFileBuffer())
} finally {
  file.dispose()
}

const metadata = await parseBuffer(
  Buffer.from(output),
  { mimeType: 'audio/mpeg', size: output.byteLength },
  { includeNative: true }
)
const frames = metadata.native['ID3v2.4'] ?? []
const lyricsFrame = frames.find(frame => frame.id === 'TXXX:LYRICS')

process.stdout.write(
  JSON.stringify({
    title: metadata.common.title,
    lyricsFrame: lyricsFrame?.value,
    hasUslt: frames.some(frame => frame.id === 'USLT')
  })
)
