export interface Id3TxxxFrameSource {
  getId3v2Frames(id: string): Array<{ data: Uint8Array }>
  setId3v2Frames(id: string, frames: Uint8Array[]): void
}

/**
 * JavaScript source injected into the tag-writer WebView. It runs inside the
 * hidden WebView next to taglib-wasm, so it stays as plain JS source instead of
 * being bundled with the renderer.
 */
export const ID3_LYRICS_SCRIPT = String.raw`
function buildTxxxFrame(description, text) {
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

function readTxxxDescription(data) {
  if (!data || !data.length) return ''
  let rest = data.subarray(1)
  let end = rest.indexOf(0)
  if (end < 0) end = rest.length
  rest = rest.subarray(0, end)
  try {
    if (data[0] === 1) return new TextDecoder('utf-16').decode(rest)
    if (data[0] === 2) return new TextDecoder('utf-16be').decode(rest)
    return new TextDecoder(data[0] === 0 ? 'latin1' : 'utf-8').decode(rest)
  } catch {
    return ''
  }
}

function writeId3LyricsFrame(file, lyrics) {
  let frames = []
  try {
    frames = (file.getId3v2Frames('TXXX') || [])
      .filter(frame => readTxxxDescription(frame.data).toUpperCase() !== 'LYRICS')
      .map(frame => frame.data)
  } catch {
    frames = []
  }
  frames.push(buildTxxxFrame('LYRICS', lyrics))
  file.setId3v2Frames('TXXX', frames)
}
`
