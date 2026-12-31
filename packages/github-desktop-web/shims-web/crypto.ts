function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

// Pure-JS SHA-1 / fallback digest for browser runtime
function sha1Bytes(input: Uint8Array): Uint8Array {
  const msg = new Uint8Array(input.length + 9 + ((55 - (input.length % 64) + 64) % 64))
  msg.set(input)
  msg[input.length] = 0x80
  const bitLen = input.length * 8
  const dv = new DataView(msg.buffer)
  dv.setUint32(msg.length - 4, bitLen >>> 0, false)
  dv.setUint32(msg.length - 8, Math.floor(bitLen / 0x100000000), false)

  let h0 = 0x67452301
  let h1 = 0xefcdab89
  let h2 = 0x98badcfe
  let h3 = 0x10325476
  let h4 = 0xc3d2e1f0
  const w = new Uint32Array(80)

  for (let i = 0; i < msg.length; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = dv.getUint32(i + j * 4, false)
    for (let j = 16; j < 80; j++) {
      const n = w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16]
      w[j] = (n << 1) | (n >>> 31)
    }
    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    for (let j = 0; j < 80; j++) {
      let f = 0
      let k = 0
      if (j < 20) {
        f = (b & c) | (~b & d)
        k = 0x5a827999
      } else if (j < 40) {
        f = b ^ c ^ d
        k = 0x6ed9eba1
      } else if (j < 60) {
        f = (b & c) | (b & d) | (c & d)
        k = 0x8f1bbcdc
      } else {
        f = b ^ c ^ d
        k = 0xca62c1d6
      }
      const temp = (((a << 5) | (a >>> 27)) + f + e + k + w[j]) >>> 0
      e = d
      d = c
      c = ((b << 30) | (b >>> 2)) >>> 0
      b = a
      a = temp
    }
    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
  }

  const out = new Uint8Array(20)
  const outDv = new DataView(out.buffer)
  outDv.setUint32(0, h0, false)
  outDv.setUint32(4, h1, false)
  outDv.setUint32(8, h2, false)
  outDv.setUint32(12, h3, false)
  outDv.setUint32(16, h4, false)
  return out
}

export function randomBytes(size: number): Buffer {
  const arr = new Uint8Array(size)
  globalThis.crypto.getRandomValues(arr)
  return Buffer.from(arr)
}

export function randomUUID(): string {
  return globalThis.crypto.randomUUID()
}

export function createHash(_algorithm: string) {
  const chunks: Uint8Array[] = []
  return {
    update(data: string | Uint8Array | Buffer) {
      chunks.push(typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data))
      return this
    },
    digest(encoding?: 'hex' | 'base64') {
      const total = chunks.reduce((n, c) => n + c.length, 0)
      const merged = new Uint8Array(total)
      let off = 0
      for (const c of chunks) {
        merged.set(c, off)
        off += c.length
      }
      const hashed = sha1Bytes(merged)
      if (encoding === 'hex') return bytesToHex(hashed)
      if (encoding === 'base64') {
        return btoa(String.fromCharCode(...hashed))
      }
      return Buffer.from(hashed)
    }
  }
}

export default {
  randomBytes,
  randomUUID,
  createHash
}
