import { deflateSync, crc32 } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(body) >>> 0)
  return Buffer.concat([length, body, checksum])
}

function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1)
    raw[row] = 0
    for (let x = 0; x < size; x += 1) {
      const dx = x - size / 2
      const dy = y - size / 2
      const distance = Math.sqrt(dx * dx + dy * dy)
      const ring = Math.abs(distance - size * 0.34) < size * 0.012 || Math.abs(distance - size * 0.22) < size * 0.008
      const cross = Math.abs(dx) < size * 0.008 || Math.abs(dy) < size * 0.008
      const core = distance < size * 0.045
      let r = 9
      let g = 13
      let b = 18
      if (ring || cross) {
        r = 39
        g = 217
        b = 231
      }
      if (core || (distance > size * 0.3 && distance < size * 0.38 && Math.atan2(dy, dx) > -0.7 && Math.atan2(dy, dx) < 0.15)) {
        r = 255
        g = 101
        b = 52
      }
      const index = row + 1 + x * 4
      raw[index] = r
      raw[index + 1] = g
      raw[index + 2] = b
      raw[index + 3] = 255
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

mkdirSync('assets', { recursive: true })
writeFileSync('assets/icon.png', png(1024))
writeFileSync('assets/adaptive-icon.png', png(1024))
writeFileSync('assets/splash-icon.png', png(512))
writeFileSync('assets/favicon.png', png(64))
