// Regenerate the macOS bundle resource after changing Clay.svg.
import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'

const svg = await readFile(new URL('Clay.svg', import.meta.url), 'utf8')
// Thicken both marks at Finder list sizes so the prompt survives downsampling.
const small = svg.replace('</svg>', `
  <style>
    #prompt { stroke-width: 55 }
    #spark { stroke: #fff3d9; stroke-width: 15; stroke-linejoin: round }
  </style></svg>`)

// Each ICNS record has a four-character type and a big-endian length including the header.
function record(type, data) {
  const header = Buffer.alloc(8)
  header.write(type, 'ascii')
  header.writeUInt32BE(data.length + 8, 4)
  return Buffer.concat([header, data])
}

// Finder expects planar ARGB for the two smallest non-Retina records.
// Both sizes divide into whole 128-byte literal runs in the ICNS RLE format.
function argb(rgba) {
  const parts = [Buffer.from('ARGB')]
  for (const channel of [3, 0, 1, 2]) {
    for (let start = channel; start < rgba.length; start += 128 * 4) {
      const run = Buffer.alloc(129)
      run[0] = 127
      for (let i = 0; i < 128; i++) run[i + 1] = rgba[start + 4 * i]
      parts.push(run)
    }
  }
  return Buffer.concat(parts)
}

// Point size, standard and Retina icon codes.
const layers = [
  [16, 'ic04', 'ic11'],
  [32, 'ic05', 'ic12'],
  [128, 'ic07', 'ic13'],
  [256, 'ic08', 'ic14'],
  [512, 'ic09', 'ic10'],
]
const chunks = []
for (const [size, standard, retina] of layers) {
  for (const [pixels, code] of [[size, standard], [size * 2, retina]]) {
    const image = sharp(Buffer.from(pixels <= 32 ? small : svg), { density: pixels > 512 ? 216 : 72 })
      .resize(pixels)
    const data = code === 'ic04' || code === 'ic05'
      ? argb(await image.ensureAlpha().raw().toBuffer())
      : await image.png().toBuffer()
    chunks.push(record(code, data))
  }
}
await writeFile(new URL('Clay.icns', import.meta.url), record('icns', Buffer.concat(chunks)))
