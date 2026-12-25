/** Small seeded generator, so the same place always grows the same trees. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export const hash2 = (x: number, y: number) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** Frame-rate independent easing toward a goal. */
export const ease = (a: number, b: number, rate: number, dt: number) => b + (a - b) * Math.exp(-rate * dt)
export const angleDiff = (a: number, b: number) => {
  const d = (b - a) % (Math.PI * 2)
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d
}

/** Smooth noise in [-1, 1]. */
export function noise2(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g)
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1)
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1
}
export function fbm(x: number, y: number, n: number) {
  let s = 0, a = 0.5
  for (let i = 0; i < n; i++) { s += a * noise2(x, y); x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; a *= 0.5 }
  return s
}

export type Pt = number[]
/** x,z pairs in one flat list. */
export function inside(p: Pt, x: number, z: number) {
  let r = false
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if (p[i + 1] > z !== p[j + 1] > z && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) r = !r
  return r
}
export function area(p: Pt) {
  let s = 0
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) s += p[j] * p[i + 1] - p[i] * p[j + 1]
  return s / 2
}
export function centroid(p: Pt): [number, number] {
  let x = 0, z = 0
  for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1] }
  return [(x * 2) / p.length, (z * 2) / p.length]
}
/** Evenly spaced points along a line. */
export function resample(p: Pt, step: number): Pt {
  const out = [p[0], p[1]]
  let left = step
  for (let i = 2; i < p.length; i += 2) {
    let x = p[i - 2], z = p[i - 1]
    const dx = p[i] - x, dz = p[i + 1] - z, L = Math.hypot(dx, dz)
    let t = left
    while (t < L) { out.push(x + (dx * t) / L, z + (dz * t) / L); t += step }
    left = t - L
  }
  const n = out.length
  if (Math.hypot(out[n - 2] - p[p.length - 2], out[n - 1] - p[p.length - 1]) > step * 0.3) out.push(p[p.length - 2], p[p.length - 1])
  return out
}
/** Nearest point on a line: distance, position along it, side. */
export function nearest(p: Pt, x: number, z: number) {
  let best = 1e9, bx = 0, bz = 0, at = 0, run = 0, tx = 0, tz = 1
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, L2 = dx * dx + dz * dz || 1e-9
    const t = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz), L = Math.sqrt(L2)
    if (d < best) { best = d; bx = px; bz = pz; at = run + t * L; tx = dx / L; tz = dz / L }
    run += L
  }
  return { d: best, x: bx, z: bz, at, tx, tz }
}
