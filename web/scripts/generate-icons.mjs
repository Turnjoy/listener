// Generates NotifyBridge PWA PNG icons without external dependencies.
// Design: dark charcoal background, green rounded square, white "N" glyph.
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
mkdirSync(OUT, { recursive: true })

// --- minimal PNG encoder (RGBA, 8-bit) -------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}
function encodePNG(size, px) {
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0 // filter: none
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// --- icon drawing ----------------------------------------------------------
const CHARCOAL = [18, 18, 18, 255]
const GREEN = [37, 211, 102, 255]
const WHITE = [255, 255, 255, 255]

function drawIcon(size, maskable) {
  const px = Buffer.alloc(size * size * 4)
  const inset = maskable ? size * 0.18 : size * 0.06 // maskable safe zone
  const r = size * (maskable ? 0.3 : 0.22) // corner radius of green tile
  const tile = size - inset * 2

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      // rounded-rect green tile
      const lx = x - inset
      const ly = y - inset
      const inX = lx >= 0 && lx <= tile
      const inY = ly >= 0 && ly <= tile
      let inside = false
      if (inX && inY) {
        const cx = Math.min(Math.max(lx, r), tile - r)
        const cy = Math.min(Math.max(ly, r), tile - r)
        inside = (lx - cx) ** 2 + (ly - cy) ** 2 <= r * r ||
          (lx >= r && lx <= tile - r) || (ly >= r && ly <= tile - r)
      }
      if (inside) {
        px.set(GREEN, i)
      } else {
        px.set(CHARCOAL, i)
      }
    }
  }

  // White "N" glyph: three thick strokes inside the tile
  const gx0 = inset + tile * 0.3
  const gx1 = inset + tile * 0.7
  const gy0 = inset + tile * 0.32
  const gy1 = inset + tile * 0.68
  const thick = tile * 0.09

  const inGlyph = (x, y) => {
    // left stroke
    if (x >= gx0 && x <= gx0 + thick && y >= gy0 && y <= gy1) return true
    // right stroke
    if (x >= gx1 - thick && x <= gx1 && y >= gy0 && y <= gy1) return true
    // diagonal: |x - lerp| <= thick/2
    const t = (y - gy0) / (gy1 - gy0)
    const diagX = gx0 + thick / 2 + t * (gx1 - gx0 - thick)
    if (Math.abs(x - diagX) <= thick / 2 && y >= gy0 && y <= gy1) return true
    return false
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (inGlyph(x + 0.5, y + 0.5)) {
        const i = (y * size + x) * 4
        px.set(WHITE, i)
      }
    }
  }
  return px
}

for (const [name, size, maskable] of [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
]) {
  const png = encodePNG(size, drawIcon(size, maskable))
  writeFileSync(join(OUT, name), png)
  console.log(`wrote public/${name} (${png.length} bytes)`)
}
