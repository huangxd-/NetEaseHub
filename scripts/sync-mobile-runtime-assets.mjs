import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const mobile = resolve(root, 'apps/mobile')
const assets = resolve(mobile, 'assets')

const files = [
  [
    resolve(mobile, 'node_modules/taglib-wasm/dist/index.browser.js'),
    resolve(assets, 'taglib-browser.js.txt')
  ],
  [
    resolve(mobile, 'node_modules/taglib-wasm/dist/taglib-wrapper.js'),
    resolve(assets, 'taglib-wrapper.js.txt')
  ],
  [
    resolve(mobile, 'node_modules/taglib-wasm/dist/taglib-web.wasm'),
    resolve(assets, 'taglib-web.wasm')
  ],
  [
    resolve(mobile, 'node_modules/node-forge/dist/forge.min.js'),
    resolve(assets, 'runtime-forge.js.txt')
  ],
  [
    resolve(mobile, 'node_modules/pako/dist/pako.min.js'),
    resolve(assets, 'runtime-pako.js.txt')
  ]
]

await mkdir(assets, { recursive: true })
for (const [from, to] of files) await copyFile(from, to)
console.log(`Synced ${files.length} mobile runtime assets.`)
