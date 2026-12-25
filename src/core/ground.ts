import { clamp, lerp, smooth } from './math'

/** Undo the packing in tools/bake.py: low bytes, then high bytes, of zigzag residuals of a planar predictor. */
export function decode(b: Uint8Array, n: number, min: number, step: number) {
  const N = n * n, q = new Int32Array(N), out = new Float32Array(N)
  for (let y = 0, i = 0; y < n; y++)
    for (let x = 0; x < n; x++, i++) {
      const z = b[i] | (b[N + i] << 8), d = (z >> 1) ^ -(z & 1)
      q[i] = d + (x && y ? q[i - 1] + q[i - n] - q[i - n - 1] : x ? q[i - 1] : y ? q[i - n] : 0)
      out[i] = min + q[i] * step
    }
  return out
}

/** Bilinear lookup in a square map centred on the origin. Row 0 is north. */
export function bilinear(a: ArrayLike<number>, n: number, size: number, x: number, z: number, stride = 1, off = 0) {
  const fx = clamp((x / size + 0.5) * n - 0.5, 0, n - 1.001), fz = clamp((z / size + 0.5) * n - 0.5, 0, n - 1.001)
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = (j * n + i) * stride + off, r = n * stride
  const p = a[k], q = a[k + stride], s = a[k + r], t = a[k + r + stride]
  return p + (q - p) * u + (s - p) * v + (p - q - s + t) * u * v
}

/** Height of one farm terrace. The same steps are cut in the vertex shader (see terrain.ts). */
export const STEP = 2.4
export function terrace(h: number, mask: number) {
  if (mask <= 0) return h
  const t = h / STEP, i = Math.floor(t)
  return lerp(h, (i + smooth(0.72, 1, t - i)) * STEP, mask)
}

/** The land of one region: a fine square in the middle, a medium one around it, a coarse one to the horizon. */
export class Ground {
  constructor(
    public near: number, public n: number, public hNear: Float32Array, public aux: Uint8Array,
    public mid: number, public nm: number, public hMid: Float32Array,
    public far: number, public nf: number, public hFar: Float32Array,
  ) {}
  height(x: number, z: number) {
    const m = Math.max(Math.abs(x), Math.abs(z))
    if (m < this.near / 2 - this.near / this.n)
      return terrace(bilinear(this.hNear, this.n, this.near, x, z), bilinear(this.aux, this.n, this.near, x, z, 4) / 255)
    const e = smooth(0.46, 0.495, m / this.mid)
    const a = e < 1 ? bilinear(this.hMid, this.nm, this.mid, x, z) : 0
    return e > 0 ? lerp(a, bilinear(this.hFar, this.nf, this.far, x, z), e) : a
  }
  /** Aux channels: 0 terraces, 1 asphalt, 2 path, 3 built on. */
  at(x: number, z: number, channel: number) {
    return Math.max(Math.abs(x), Math.abs(z)) < this.near / 2 ? bilinear(this.aux, this.n, this.near, x, z, 4, channel) / 255 : 0
  }
  slope(x: number, z: number, r = 1.5): [number, number] {
    return [(this.height(x + r, z) - this.height(x - r, z)) / (2 * r), (this.height(x, z + r) - this.height(x, z - r)) / (2 * r)]
  }
}
