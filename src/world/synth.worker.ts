/// <reference lib="webworker" />
import { bilinear, decode, Ground } from '../core/ground'
import { area, centroid, clamp, fbm, hash2, inside, lerp, noise2, resample, rng, smooth, type Pt } from '../core/math'
import { PLACES, type Mix, type RegionId } from './places'
import { buildTown, type Town } from './town'

export interface Way { p: Pt; c: number; t: Record<string, string> }
export interface Osm { ways: Way[]; nodes: { p: [number, number]; t: Record<string, string> }[]; before?: { date: string; ways: { p: Pt }[] }[] }
export interface Meta {
  id: RegionId; lat: number; lon: number; near: number; mid: number; far: number
  hMid: { n: number; min: number; step: number }; hFar: { n: number; min: number; step: number }
  cover: [number, number]; peaks: { n: string; ne?: string; e: number; p: [number, number] }[]
}
export interface River { p: Pt; y: Float32Array; w: number; big: boolean }
export interface Pond { p: Pt; y: number; lake: boolean }
export interface Synth {
  meta: Meta; n: number; hNear: Float32Array; hMid: Float32Array; hFar: Float32Array; aux: Uint8Array
  /** Three RGBA pictures in one: ground materials 0 to 3, 4 to 7, then `aux`. */
  splat: Uint8Array
  cover: Uint8Array
  /** x, y, z, size, turn, kind + tint for each plant, sorted by 128 m cell. */
  plants: Float32Array; plantCells: Uint32Array; plantGrid: number
  rivers: River[]; ponds: Pond[]; roads: { p: Pt; k: string; w: number; n?: string }[]; town: Town; footprints:number[][]; before?: Osm['before']
}

const WIDTH: Record<string, number> = {
  trunk: 12, primary: 10, secondary: 8, tertiary: 7, unclassified: 5, residential: 4.4, living_street: 5, pedestrian: 5,
  service: 3.4, track: 3, footway: 2, cycleway: 2.6, steps: 2.2, path: 1.5,
}
const say = (step: string, k: number) => postMessage({ step, k })
const gunzip = async (url: string) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  return new Uint8Array(await new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
}

/** Exact distance, in cells, to the nearest seed. Felzenszwalb and Huttenlocher, one axis at a time. */
function distance(seed: Uint8Array, w: number, h: number) {
  const f = new Float32Array(w * h), L = Math.max(w, h), v = new Int32Array(L), z = new Float32Array(L + 1), g = new Float32Array(L)
  for (let i = 0; i < f.length; i++) f[i] = seed[i] ? 0 : 1e8
  const pass = (n: number, at: (q: number) => number) => {
    for (let q = 0; q < n; q++) g[q] = f[at(q)]
    let k = 0; v[0] = 0; z[0] = -1e9; z[1] = 1e9
    for (let q = 1; q < n; q++) {
      let s = 0
      do { const r = v[k]; s = (g[q] + q * q - g[r] - r * r) / (2 * q - 2 * r) } while (s <= z[k] && --k > -1)
      v[++k] = q; z[k] = s; z[k + 1] = 1e9
    }
    k = 0
    for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; f[at(q)] = (q - v[k]) ** 2 + g[v[k]] }
  }
  for (let y = 0; y < h; y++) pass(w, (q) => y * w + q)
  for (let x = 0; x < w; x++) pass(h, (q) => q * w + x)
  for (let i = 0; i < f.length; i++) f[i] = Math.sqrt(f[i])
  return f
}

async function run({ id, base, n }: { id: RegionId; base: string; n: number }) {
  const P = PLACES[id], url = `${base}data/${id}/`
  say('Reading the map', 0.05)
  const [meta, osm, bMid, bFar, cov] = await Promise.all([
    fetch(url + 'meta.json').then((r) => r.json() as Promise<Meta>), fetch(url + 'osm.json').then((r) => r.json() as Promise<Osm>),
    gunzip(url + 'mid.bin'), gunzip(url + 'far.bin'), gunzip(url + 'cover.bin'),
  ])
  say('Raising the hills', 0.25)
  const hMid = decode(bMid, meta.hMid.n, meta.hMid.min, meta.hMid.step), hFar = decode(bFar, meta.hFar.n, meta.hFar.min, meta.hFar.step)
  const S = meta.near, cell = S / n, nm = meta.hMid.n, cm = meta.mid / nm, half = S / 2, NN = n * n
  const [cn, cmn] = meta.cover, covN = cov.subarray(0, cn * cn), covM = cov.subarray(cn * cn)
  const X = (i: number) => -half + (i + 0.5) * cell
  const idx = (x: number) => Math.floor((x + half) / cell)
  const coverAt = (x: number, z: number) => {
    if (Math.abs(x) < half && Math.abs(z) < half) return covN[clamp(Math.floor((z / S + 0.5) * cn), 0, cn - 1) * cn + clamp(Math.floor((x / S + 0.5) * cn), 0, cn - 1)]
    return covM[clamp(Math.floor((z / meta.mid + 0.5) * cmn), 0, cmn - 1) * cmn + clamp(Math.floor((x / meta.mid + 0.5) * cmn), 0, cmn - 1)]
  }

  // ---- the elevation model sees rooftops, so in towns keep the low residuals only
  const a0 = Math.floor((meta.mid - S) / 2 / cm) - 8, wn = Math.ceil(S / cm) + 17
  let crop = new Float32Array(wn * wn)
  for (let j = 0; j < wn; j++) for (let i = 0; i < wn; i++) crop[j * wn + i] = hMid[(j + a0) * nm + i + a0]
  const blur = (a: Float32Array, times: number) => {
    for (let k = 0; k < times; k++) for (const s of [1, wn]) {
      const b = a.slice()
      for (let j = 0; j < wn; j++) for (let i = 0; i < wn; i++) {
        const q = j * wn + i, e = s === 1 ? i : j
        a[q] = (b[e > 0 ? q - s : q] + 2 * b[q] + b[e < wn - 1 ? q + s : q]) / 4
      }
    }
    return a
  }
  {
    const plane = blur(crop.slice(), 10), low = new Float32Array(wn * wn), built = new Float32Array(wn * wn), v: number[] = []
    for (let j = 0; j < wn; j++) for (let i = 0; i < wn; i++) {
      v.length = 0
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const q = clamp(j + b, 0, wn - 1) * wn + clamp(i + a, 0, wn - 1); v.push(crop[q] - plane[q]) }
      v.sort((a, b) => a - b)
      low[j * wn + i] = v[5]
      let c = 0
      for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) c += +(coverAt((i + a0 + (a + 0.5) / 3) * cm - meta.mid / 2, (j + a0 + (b + 0.5) / 3) * cm - meta.mid / 2) === 5)
      built[j * wn + i] = c / 9
    }
    blur(low, 4); blur(built, 2)
    for (let q = 0; q < crop.length; q++) crop[q] = lerp(crop[q], plane[q] + low[q], P.clean * smooth(0.12, 0.5, built[q]))
  }

  // ---- smooth up to the fine grid
  const soft = P.town === 'newar' ? 0.9 : 0.4
  const kernel = new Float32Array(n * 4), start = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    const f = (X(i) + meta.mid / 2) / cm - 0.5 - a0, k = Math.floor(f), t = f - k, t2 = t * t, t3 = t2 * t
    start[i] = k - 1
    const cr = [(-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2]
    const bs = [(1 - t) ** 3 / 6, (3 * t3 - 6 * t2 + 4) / 6, (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, t3 / 6]
    for (let q = 0; q < 4; q++) kernel[i * 4 + q] = lerp(cr[q], bs[q], soft)
  }
  const tmp = new Float32Array(wn * n), h = new Float32Array(NN)
  for (let j = 0; j < wn; j++) for (let i = 0; i < n; i++) {
    const s = j * wn + start[i], k = i * 4
    tmp[j * n + i] = crop[s] * kernel[k] + crop[s + 1] * kernel[k + 1] + crop[s + 2] * kernel[k + 2] + crop[s + 3] * kernel[k + 3]
  }
  for (let j = 0; j < n; j++) {
    const s = start[j] * n, a = kernel[j * 4], b = kernel[j * 4 + 1], c = kernel[j * 4 + 2], d = kernel[j * 4 + 3]
    for (let i = 0; i < n; i++) h[j * n + i] = tmp[s + i] * a + tmp[s + n + i] * b + tmp[s + 2 * n + i] * c + tmp[s + 3 * n + i] * d
  }
  const rim = (i: number, j: number) => smooth(0.45, 0.496, Math.max(Math.abs(X(i)), Math.abs(X(j))) / S)
  const H = (x: number, z: number) => bilinear(h, n, S, x, z)

  // ---- land cover with ragged edges, and rock relief that grows with the slope
  say('Roughing the rock', 0.35)
  const cls = new Uint8Array(NN), slope = new Float32Array(NN)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q = j * n + i, x = X(i), z = X(j)
    slope[q] = Math.hypot(h[i < n - 1 ? q + 1 : q] - h[i ? q - 1 : q], h[j < n - 1 ? q + n : q] - h[j ? q - n : q]) / (2 * cell)
    const w = noise2(x / 26, z / 26) * 7, w2 = noise2(x / 7 + 40, z / 7) * 3
    cls[q] = coverAt(x + w + w2, z + w * 0.7 - w2)
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q = j * n + i, x = X(i), z = X(j), c = cls[q], s = slope[q], calm = c === 5 || c === 4 || c === 8 ? 0.2 : 1
    const a = P.rough * calm * (0.16 + 2.1 * smooth(0.35, 1.3, s))
    let v = fbm(x / 34, z / 34, 4) * 1.4
    if (s > 0.6) v += (0.5 - Math.abs(noise2(x / 17 + 9, z / 17))) * 1.6 * smooth(0.6, 1.2, s)
    h[q] += v * a
    const e = rim(i, j)
    if (e > 0) h[q] = lerp(h[q], bilinear(hMid, nm, meta.mid, x, z), e)
  }

  const splat = new Uint8Array(NN * 12), aux = splat.subarray(NN * 8)
  const bed = new Float32Array(NN), core = new Float32Array(NN), plaza = new Float32Array(NN)

  // ---- level ground for the landmarks
  for (const [px, pz, r, b, up = 0] of P.pads) {
    let s = 0, k = 0
    for (let a = 0; a < 24; a++) for (const f of [0.2, 0.5, 0.8]) { s += H(px + Math.cos(a) * r * f, pz + Math.sin(a) * r * f); k++ }
    const y = s / k + up, R = r + b
    for (let j = Math.max(idx(pz - R), 0); j <= Math.min(idx(pz + R), n - 1); j++) for (let i = Math.max(idx(px - R), 0); i <= Math.min(idx(px + R), n - 1); i++) {
      const d = Math.hypot(X(i) - px, X(j) - pz), q = j * n + i
      if (d < R) h[q] = lerp(y, h[q], smooth(r, R, d))
    }
  }

  // ---- fill a polygon, row by row
  const fill = (p: Pt, set: (q: number, i: number, j: number) => void) => {
    let z0 = 1e9, z1 = -1e9
    for (let k = 1; k < p.length; k += 2) { z0 = Math.min(z0, p[k]); z1 = Math.max(z1, p[k]) }
    for (let j = Math.max(idx(z0), 0); j <= Math.min(idx(z1), n - 1); j++) {
      const z = X(j), xs: number[] = []
      for (let a = 0, b = p.length - 2; a < p.length; b = a, a += 2)
        if (p[a + 1] > z !== p[b + 1] > z) xs.push(((p[b] - p[a]) * (z - p[a + 1])) / (p[b + 1] - p[a + 1]) + p[a])
      xs.sort((a, b) => a - b)
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (let i = Math.max(Math.ceil((xs[k] + half) / cell - 0.5), 0); i <= Math.min(Math.floor((xs[k + 1] + half) / cell - 0.5), n - 1); i++) set(j * n + i, i, j)
    }
  }
  /** Visit cells within R of a line, nearest segment first is not needed because callers keep the strongest. */
  const along = (p: Pt, R: number, f: (q: number, d: number, s: number) => void) => {
    for (let k = 2; k < p.length; k += 2) {
      const ax = p[k - 2], az = p[k - 1], dx = p[k] - ax, dz = p[k + 1] - az, L2 = dx * dx + dz * dz || 1e-6
      const i0 = Math.max(idx(Math.min(ax, p[k]) - R), 0), i1 = Math.min(idx(Math.max(ax, p[k]) + R), n - 1), j0 = Math.max(idx(Math.min(az, p[k + 1]) - R), 0), j1 = Math.min(idx(Math.max(az, p[k + 1]) + R), n - 1)
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = X(i) - ax, z = X(j) - az, t = clamp((x * dx + z * dz) / L2, 0, 1), d = Math.hypot(x - dx * t, z - dz * t)
        if (d < R) f(j * n + i, d, k / 2 - 1 + t)
      }
    }
  }
  const profile = (p: Pt, times: number, f = H) => {
    let y = new Float32Array(p.length / 2)
    for (let i = 0; i < y.length; i++) y[i] = f(p[i * 2], p[i * 2 + 1])
    for (let k = 0; k < times; k++) { const b = y.slice(); for (let i = 1; i < y.length - 1; i++) y[i] = (b[i - 1] + 2 * b[i] + b[i + 1]) / 4 }
    return y
  }
  const near = (p: Pt) => { for (let i = 0; i < p.length; i += 2) if (Math.abs(p[i]) < half && Math.abs(p[i + 1]) < half) return true; return false }

  // ---- lakes and ponds
  say('Filling the lake', 0.5)
  const ponds: Pond[] = [], gravel: Pt[] = []
  for (const w of osm.ways) {
    if (w.t.natural !== 'water' || !w.c || !near(w.p)) continue
    const A = Math.abs(area(w.p))
    if (A < 60) continue
    if (w.t.water === 'river' || (id === 'kagbeni' && A > 30000)) { gravel.push(w.p); fill(w.p, (q) => { bed[q] = Math.max(bed[q], 0.9) }); continue }
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9
    for (let i = 0; i < w.p.length; i += 2) { x0 = Math.min(x0, w.p[i]); x1 = Math.max(x1, w.p[i]); z0 = Math.min(z0, w.p[i + 1]); z1 = Math.max(z1, w.p[i + 1]) }
    const lake = A > 2e5, R = lake ? 60 : 8
    const i0 = clamp(idx(x0 - R), 0, n - 1), i1 = clamp(idx(x1 + R), 0, n - 1), j0 = clamp(idx(z0 - R), 0, n - 1), j1 = clamp(idx(z1 + R), 0, n - 1)
    const ww = i1 - i0 + 1, hh = j1 - j0 + 1, inn = new Uint8Array(ww * hh), ys: number[] = []
    fill(w.p, (q, i, j) => { if (i >= i0 && i <= i1 && j >= j0 && j <= j1) { inn[(j - j0) * ww + i - i0] = 1; if (hash2(i, j) < (lake ? 0.02 : 1)) ys.push(h[q]) } })
    if (ys.length < 3) continue
    ys.sort((a, b) => a - b)
    const y = ys[Math.floor(ys.length * (lake ? 0.5 : 0.15))], out = new Uint8Array(inn.length)
    for (let k = 0; k < inn.length; k++) out[k] = 1 - inn[k]
    const dIn = distance(out, ww, hh), dOut = distance(inn, ww, hh)
    for (let j = 0; j < hh; j++) for (let i = 0; i < ww; i++) {
      const k = j * ww + i, q = (j + j0) * n + i + i0
      if (inn[k]) {
        const d = dIn[k] * cell
        h[q] = y - (lake ? 0.15 + Math.min(d * 0.09, 9) + noise2(i / 9, j / 9) * Math.min(d * 0.01, 0.5) : Math.min(0.1 + d * 0.25, 1.6))
        bed[q] = 1
      } else {
        const d = dOut[k] * cell
        if (d < R) {
          const e = smooth(R * 0.35, R, d)
          h[q] = lerp(Math.min(Math.max(h[q], y + 0.12 + d * 0.05), y + 0.3 + d * 0.35), h[q], e)
          if (d < 5) bed[q] = Math.max(bed[q], 1 - d / 5)
        }
      }
    }
    ponds.push({ p: w.p, y, lake })
  }

  // ---- rivers and streams, cut to fall all the way down
  const rivers: River[] = []
  const carve = (p: Pt, w: number, depth: number, big: boolean) => {
    const y = profile(p, 8, (x, z) => { let m = 1e9; for (const a of [-1, -0.5, 0, 0.5, 1]) m = Math.min(m, H(x + a * w, z), H(x, z + a * w)); return m })
    for (let i = 1; i < y.length; i++) y[i] = Math.min(y[i], y[i - 1] - 0.004)
    const bank = Math.max(2.5, w * 0.7), top = new Float32Array(1)
    along(p, w / 2 + bank, (q, d, s) => {
      const i = Math.floor(s), l = lerp(y[i], y[Math.min(i + 1, y.length - 1)], s - i)
      if (d < w / 2) { h[q] = Math.min(h[q], l - 0.12 - depth * (1 - ((2 * d) / w) ** 2)); bed[q] = 1 } else {
        const k = smooth(w / 2, w / 2 + bank, d)
        h[q] = Math.min(h[q], lerp(l + 0.25, Math.max(h[q], l + 0.25), k))
        if (k < 0.5) { h[q] = Math.max(h[q], l + 0.1); bed[q] = Math.max(bed[q], 1 - k * 1.6) }
      }
      top[0] = l
    })
    rivers.push({ p, y, w, big })
  }
  for (const w of osm.ways) {
    const k = w.t.waterway
    if (!k || !near(w.p) || w.t.tunnel || w.t.intermittent === 'yes') continue
    const big = k === 'river', p = resample(w.p, big ? 6 : 4)
    if (p.length < 8) continue
    carve(p, big ? P.river.width : k === 'stream' ? P.stream : 1.6, big ? P.river.depth : 0.35, big)
    if (big) for (let b = 1; b < P.river.braids; b++) { // a wide gravel bed carries several channels
      const o: Pt = []
      for (let i = 0; i < p.length; i += 2) {
        const a = Math.max(i - 2, 0), c = Math.min(i + 2, p.length - 2), dx = p[c] - p[a], dz = p[c + 1] - p[a + 1], L = Math.hypot(dx, dz) || 1
        let off = Math.sin(i / 2 / (17 + b * 9) + b * 2.1) * (46 + b * 22) + noise2(i / 24, b * 7) * 18
        for (let t = 0; t < 6 && !gravel.some((g) => inside(g, p[i] - (dz / L) * off * 1.15, p[i + 1] + (dx / L) * off * 1.15)); t++) off *= 0.6
        o.push(p[i] - (dz / L) * off, p[i + 1] + (dx / L) * off)
      }
      carve(o, 5 + b * 2, 0.4, true)
    }
  }

  // ---- roads and paths, cut into the slope
  say('Cutting the paths', 0.62)
  const roads: Synth['roads'] = [], weight = new Float32Array(NN), goal = new Float32Array(NN)
  const ways = osm.ways.filter((w) => w.t.highway && WIDTH[w.t.highway] && near(w.p) && w.t.tunnel !== 'yes').sort((a, b) => WIDTH[a.t.highway] - WIDTH[b.t.highway])
  for (const w of ways) {
    const kind = w.t.highway
    if (w.c && (w.t.area === 'yes' || kind === 'pedestrian')) { fill(w.p, (q) => { plaza[q] = 1 }); continue }
    const p = resample(w.p, 3), wide = WIDTH[kind], y = profile(p, wide > 4 ? 16 : 5), sh = wide > 4 ? 5 : 2.2
    const paved = wide >= 3.4 && !/dirt|unpaved|gravel|ground|compacted|earth/.test(w.t.surface ?? '') && P.town !== 'mustang' && P.town !== 'langtang' && P.town !== 'khumbu'
    const tar = paved && (P.town === 'pokhara' ? wide > 4 : wide >= 8 && !/paving|brick|sett/.test(w.t.surface ?? '') && kind !== 'secondary')
    if (w.t.bridge !== 'yes')
      along(p, wide / 2 + sh, (q, d, s) => {
        const i = Math.floor(s), k = 1 - smooth(wide / 2, wide / 2 + sh, d)
        if (k > weight[q]) { weight[q] = k; goal[q] = lerp(y[i], y[Math.min(i + 1, y.length - 1)], s - i) }
        const c = 1 - smooth(wide / 2 - cell * 0.2, wide / 2 + cell * 0.6 + 0.3, d)
        if (paved && !tar && P.town === 'newar') plaza[q] = Math.max(plaza[q], c)
        else core[q] = Math.max(core[q], c)
        if (tar) aux[q * 4 + 1] = Math.max(aux[q * 4 + 1], c * 255)
        aux[q * 4 + 2] = Math.max(aux[q * 4 + 2], (1 - smooth(wide / 2, wide / 2 + 1.2, d)) * 255)
      })
    roads.push({ p, k: kind, w: wide, n: w.t['name:en'] ?? w.t.name })
  }
  for (let q = 0; q < NN; q++) if (weight[q] > 0 && bed[q] < 0.5) h[q] = lerp(h[q], goal[q], weight[q])

  // ---- houses and yards
  for (const w of osm.ways) if (w.t.building && near(w.p)) fill(w.p, (q) => { aux[q * 4 + 3] = 255 })

  // ---- farm terraces: only on tilled or grassy hillsides, away from paths and houses
  if (P.terraces) {
    const m = new Float32Array(NN)
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const q = j * n + i, c = cls[q], farm = c === 4 ? 1 : c === 3 ? 0.9 : c === 5 ? 0.35 : 0
      if (farm && bed[q] === 0 && aux[q * 4 + 3] === 0) m[q] = farm * smooth(0.07, 0.14, slope[q]) * (1 - smooth(0.62, 0.85, slope[q])) * (1 - weight[q]) * (1 - rim(i, j)) * smooth(-0.55, -0.1, fbm(X(i) / 300, X(j) / 300, 2))
    }
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const q = j * n + i
      aux[q * 4] = clamp(((m[q] * 4 + m[q - 1] + m[q + 1] + m[q - n] + m[q + n]) / 8) * 255, 0, 255)
    }
  }

  // ---- what the ground is made of
  say('Laying the ground', 0.72)
  const splatA = splat.subarray(0, NN * 4), splatB = splat.subarray(NN * 4, NN * 8)
  const mix = (m: Mix) => P.layers.map((l) => m[l] ?? 0)
  const M = Array.from({ length: 11 }, (_, c) => mix(P.cover[c] ?? P.cover[6]))
  const mPath = mix(P.path), mSquare = mix(P.square), mBed = mix(P.river.bed), steep = P.layers.indexOf(P.steep), snow = P.layers.indexOf('snow'), scree = P.layers.indexOf('scree'), w = new Float32Array(8)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q = j * n + i, m = M[cls[q]], x = X(i), z = X(j), v = noise2(x / 13, z / 13) * 0.5 + noise2(x / 4.1, z / 4.1) * 0.3
    for (let k = 0; k < 8; k++) w[k] = m[k] ? Math.max(m[k] + v * (k % 2 ? 0.55 : -0.55) * Math.min(1, 2 - 2 * m[k]), 0) : 0
    const s = slope[q], st = smooth(0.72, 1.1, s + v * 0.2)
    if (scree >= 0 && s > 0.5 && P.rough > 0.7 && cls[q] !== 7) { const k = smooth(0.5, 0.75, s + v * 0.25) * 0.6; for (let a = 0; a < 8; a++) w[a] *= 1 - k; w[scree] += k }
    if (st > 0) { for (let a = 0; a < 8; a++) w[a] *= 1 - st; w[steep] += st }
    if (snow >= 0 && st < 0.6 && id === 'khumbu') { // wind leaves snow in the hollows
      const k = smooth(0.12, 0.34, fbm(x / 90 + 5, z / 60, 3) + v * 0.12 - s * 0.12) * 0.9
      for (let a = 0; a < 8; a++) w[a] *= 1 - k
      w[snow] += k
    }
    if (bed[q] > 0) for (let a = 0; a < 8; a++) w[a] = lerp(w[a], mBed[a], bed[q])
    const c = clamp(core[q] + (core[q] > 0 && core[q] < 1 ? v * 0.4 : 0), 0, 1)
    if (c > 0) for (let a = 0; a < 8; a++) w[a] = lerp(w[a], mPath[a], c)
    if (plaza[q] > 0) { const g = noise2(x / 37, z / 37) > 0.1 ? 1 : 0; for (let a = 0; a < 8; a++) w[a] = lerp(w[a], P.town === 'newar' ? +(P.layers[a] === (g ? 'flagstone' : 'brick')) : mSquare[a], plaza[q]) }
    let sum = 0
    for (let a = 0; a < 8; a++) sum += w[a]
    sum = 255 / (sum || 1)
    for (let a = 0; a < 4; a++) { splatA[q * 4 + a] = w[a] * sum; splatB[q * 4 + a] = w[a + 4] * sum }
  }

  // ---- plants
  say('Planting the slopes', 0.82)
  const ground = new Ground(S, n, h, aux, meta.mid, nm, hMid, meta.far, meta.hFar.n, hFar)
  const G = Math.ceil(S / 128), count = new Uint32Array(G * G + 1), list: number[] = [], kinds = ['broad', 'pine', 'fir', 'bamboo', 'banana', 'poplar', 'willow', 'juniper', 'shrub']
  const r = rng(7)
  for (const f of P.flora) {
    const step = 100 / Math.sqrt(f.perHa), k = kinds.indexOf(f.kind)
    for (let z = -half + step / 2; z < half; z += step) for (let x = -half + step / 2; x < half; x += step) {
      const px = x + (r() - 0.5) * step, pz = z + (r() - 0.5) * step, i = idx(px), j = idx(pz)
      if (i < 1 || j < 1 || i >= n - 1 || j >= n - 1) continue
      const q = j * n + i
      if (!f.cover.includes(cls[q]) || aux[q * 4 + 2] > 20 || aux[q * 4 + 3] || bed[q] > 0.05 || plaza[q] > 0 || slope[q] > 1.05 || (f.slope && slope[q] < f.slope)) continue
      if (P.skip.some((s) => (px - s[0]) ** 2 + (pz - s[1]) ** 2 < s[2] ** 2) || P.pads.some((s) => (px - s[0]) ** 2 + (pz - s[1]) ** 2 < (s[2] + 3) ** 2)) continue
      const y = ground.height(px, pz)
      if (f.below && y > f.below + 150 * noise2(px / 120, pz / 120)) continue
      const dense = f.kind === 'broad' || f.kind === 'fir' ? smooth(-0.9, 0.1, fbm(px / 140, pz / 140, 2)) : 1
      if (r() > dense) continue
      list.push(px, y - 0.15, pz, lerp(f.size[0], f.size[1], r() ** 1.4), r() * 6.283, k + r() * 0.99)
      count[Math.floor((pz + half) / 128) * G + Math.floor((px + half) / 128) + 1]++
    }
  }
  for (let i = 0; i < G * G; i++) count[i + 1] += count[i]
  const at = count.slice(), plants = new Float32Array(list.length)
  for (let i = 0; i < list.length; i += 6) {
    const c = Math.floor((list[i + 2] + half) / 128) * G + Math.floor((list[i] + half) / 128), o = at[c]++ * 6
    for (let k = 0; k < 6; k++) plants[o + k] = list[i + k]
  }

  say('Building the houses', 0.9)
  const town = buildTown(P, osm, ground)
  const out: Synth = { meta, n, hNear: h, hMid, hFar, aux, splat, cover: cls, plants, plantCells: count, plantGrid: G, rivers, ponds, roads, town, footprints:osm.ways.filter(w=>w.t.building&&near(w.p)).map(w=>w.p), before: osm.before }
  const move: ArrayBufferLike[] = [h.buffer, hMid.buffer, hFar.buffer, splat.buffer, cls.buffer, plants.buffer, ...town.chunks.flatMap((c) => [c.pos.buffer, c.nor.buffer, c.uv.buffer, c.data.buffer, c.tint.buffer, c.size.buffer, c.idx.buffer]), ...Object.values(town.kits).map((k) => k.buffer)]
  postMessage({ done: out }, move as ArrayBuffer[])
}

onmessage = (e) => { run(e.data).catch((err) => postMessage({ error: String(err?.stack ?? err) })) }
void centroid
