import type { Ground } from '../core/ground'
import { area, centroid, hash2, lerp, rng, type Pt } from '../core/math'
import type { Place } from './places'
import type { Osm } from './synth.worker'

/** One tile of merged houses. */
export interface Chunk { pos: Float32Array; nor: Int8Array; uv: Float32Array; data: Uint8Array; tint: Uint8Array; size: Uint8Array; idx: Uint32Array }
/** kits: eight numbers per instance: x, y, z, turn, scale x, scale y, scale z, seed. */
export interface Town { chunks: Chunk[]; kits: Record<string, Float32Array> }

/** Window proportions, shared by the wall shader and the modelled frames. Fractions of a bay and a storey. */
export const STYLES = {
  concrete: { id: 0, bay: 2.7, floor: 3, w: 0.52, h: 0.46, sill: 0.3, wall: 'plaster' },
  newar: { id: 1, bay: 1.9, floor: 2.35, w: 0.5, h: 0.5, sill: 0.27, wall: 'brick' },
  infill: { id: 2, bay: 2.5, floor: 2.9, w: 0.5, h: 0.46, sill: 0.3, wall: 'brick' },
  mud: { id: 3, bay: 3.1, floor: 2.5, w: 0.26, h: 0.34, sill: 0.4, wall: 'clay' },
  stone: { id: 4, bay: 2.3, floor: 2.6, w: 0.46, h: 0.44, sill: 0.32, wall: 'stacked' },
  farm: { id: 5, bay: 2.4, floor: 2.3, w: 0.36, h: 0.36, sill: 0.36, wall: 'clay' },
} as const
export type Style = keyof typeof STYLES
export const WALLS = ['brick', 'plaster', 'clay', 'concrete', 'stone', 'stacked', 'wood', 'tile', 'tin', 'planks']
const layer = (n: string) => WALLS.indexOf(n)
/** What a face is: 0 wall with windows, 1 flat roof, 2 tiled or tin roof, 3 plain wall, 4 timber. */
const FACE = { wall: 0, flat: 1, pitched: 2, plain: 3, timber: 4 }

const PAINT = ['#dbd4bf','#bcb3a0','#c5a18d','#a8b3a7','#a0adb1','#c8b885','#c6c2b8','#b78570','#829379','#d0c9b6','#a98c8e','#7b929b','#96918a','#898477','#beaf98']
const BRICK = ['#a65a42', '#97503c', '#b0654b', '#8d4a38', '#a96a50']
const MUD = ['#cbb394', '#d9cbb2', '#b99e7c', '#e4dccb', '#c7ab86', '#a98d6d']
const STONE = ['#a39a8c', '#8e867b', '#b1a797', '#97907f']
const TIN = ['#3f6f8f', '#4a7f97', '#3f7a5d', '#56866a', '#8c4a3c', '#6f7d84', '#4d86a8']
const FARM = ['#b06a3f', '#c9a27a', '#e0d6c4', '#a95f3a']
const rgb = (h: string, k = 1): [number, number, number] => [1, 3, 5].map((i) => Math.min(255, parseInt(h.slice(i, i + 2), 16) * k)) as [number, number, number]

class Geo {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; data: number[] = []; tint: number[] = []; size: number[] = []; idx: number[] = []
  face = [0, 0, 0, 0]; colour = [255, 255, 255, 0]; bay = [0, 0, 0, 0]
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number) {
    this.pos.push(x, y, z); this.nor.push(nx * 127, ny * 127, nz * 127, 0); this.uv.push(u, w)
    this.data.push(...this.face); this.tint.push(...this.colour); this.size.push(...this.bay)
    return this.pos.length / 3 - 1
  }
  /** A wall from a to b, seen from its outside. */
  wall(ax: number, az: number, bx: number, bz: number, y0: number, y1: number, u: number, v0: number, v1: number) {
    const L = Math.hypot(bx - ax, bz - az) || 1, nx = (bz - az) / L, nz = -(bx - ax) / L
    const a = this.v(ax, y0, az, nx, 0, nz, u, v0), b = this.v(bx, y0, bz, nx, 0, nz, 0, v0), c = this.v(bx, y1, bz, nx, 0, nz, 0, v1), d = this.v(ax, y1, az, nx, 0, nz, u, v1)
    this.idx.push(a, c, b, a, d, c)
  }
  /** A flat four-sided face, any direction. */
  quad(p: number[][]) {
    const [a, b, c] = p, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const L = Math.hypot(nx, ny, nz) || 1
    nx /= L; ny /= L; nz /= L
    const i = p.map((q) => this.v(q[0], q[1], q[2], nx, ny, nz, q[0], q[2]))
    for (let k = 2; k < i.length; k++) this.idx.push(i[0], i[k - 1], i[k])
  }
  done(): Chunk {
    return { pos: new Float32Array(this.pos), nor: new Int8Array(this.nor), uv: new Float32Array(this.uv), data: new Uint8Array(this.data), tint: new Uint8Array(this.tint), size: new Uint8Array(this.size), idx: new Uint32Array(this.idx) }
  }
}

/** Ear clipping, for roofs. Counter-clockwise input. */
function triangulate(p: Pt) {
  const n = p.length / 2, v = Array.from({ length: n }, (_, i) => i), out: number[] = []
  const cross = (a: number, b: number, c: number) => (p[b * 2] - p[a * 2]) * (p[c * 2 + 1] - p[a * 2 + 1]) - (p[b * 2 + 1] - p[a * 2 + 1]) * (p[c * 2] - p[a * 2])
  for (let guard = 0; v.length > 3 && guard < 4000; guard++) {
    let cut = false
    for (let i = 0; i < v.length; i++) {
      const a = v[(i + v.length - 1) % v.length], b = v[i], c = v[(i + 1) % v.length]
      if (cross(a, b, c) <= 0 || v.some((q) => q !== a && q !== b && q !== c && cross(a, b, q) >= 0 && cross(b, c, q) >= 0 && cross(c, a, q) >= 0)) continue
      out.push(a, b, c); v.splice(i, 1); cut = true
      break
    }
    if (!cut) break
  }
  if (v.length === 3) out.push(...v)
  return out
}

/** Smallest box around a footprint: centre, half sizes and direction of the long side. */
export function box(p: Pt) {
  let best = { a: 1e12, cx: 0, cz: 0, l: 0, w: 0, dx: 1, dz: 0 }
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length, L = Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1])
    if (L < 0.8) continue
    const dx = (p[j] - p[i]) / L, dz = (p[j + 1] - p[i + 1]) / L
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9
    for (let k = 0; k < p.length; k += 2) { const a = p[k] * dx + p[k + 1] * dz, b = -p[k] * dz + p[k + 1] * dx; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b) }
    const A = (a1 - a0) * (b1 - b0)
    if (A < best.a - 0.01) {
      const m = (a0 + a1) / 2, q = (b0 + b1) / 2, along = a1 - a0 >= b1 - b0
      best = { a: A, cx: m * dx - q * dz, cz: m * dz + q * dx, l: Math.max(a1 - a0, b1 - b0) / 2, w: Math.min(a1 - a0, b1 - b0) / 2, dx: along ? dx : -dz, dz: along ? dz : dx }
    }
  }
  return best
}

export function buildTown(P: Place, osm: Osm, ground: Ground): Town {
  const S = ground.near, K = 12, geos = Array.from({ length: K * K }, () => new Geo()), kits: Record<string, number[]> = {}
  const kit = (name: string, ...v: number[]) => (kits[name] ??= []).push(...v)
  const taken = (x: number, z: number) => ground.at(x, z, 3) > 0.5

  for (const w of osm.ways) {
    if (!w.t.building || !w.c || w.p.length < 6) continue
    let p = w.p.slice()
    if (Math.hypot(p[0] - p[p.length - 2], p[1] - p[p.length - 1]) < 0.05) p.length -= 2
    let A = area(p)
    if (Math.abs(A) < 5) continue
    if (A < 0) { const q: Pt = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); p = q; A = -A }
    const [cx, cz] = centroid(p)
    if (Math.max(Math.abs(cx), Math.abs(cz)) > S / 2 - 40 || P.skip.some((s) => (cx - s[0]) ** 2 + (cz - s[1]) ** 2 < s[2] ** 2)) continue
    const seed = Math.floor(hash2(cx * 10, cz * 10) * 1e6), r = rng(seed)
    const fine = P.detail.some((s) => (cx - s[0]) ** 2 + (cz - s[1]) ** 2 < s[2] ** 2)
    let lo = 1e9, hi = -1e9
    for (let i = 0; i < p.length; i += 2) { const y = ground.height(p[i], p[i + 1]); lo = Math.min(lo, y); hi = Math.max(hi, y) }
    const b = box(p), square = A / b.a > 0.8, tag = w.t['building:levels'], levels = tag ? Math.max(1, Math.min(8, Math.round(+tag) || 1)) : 0

    // ---- what kind of house stands here
    let style: Style, floors: number, tint: string, roof: 'flat' | 'tile' | 'tin' = 'flat', over = 0.5, pitch = 0.5
    const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)]
    if (P.town === 'pokhara') {
      const rural = (cz < -900 || cx < -250) && A < 110
      if (rural && r() < 0.72) { style = 'farm'; floors = levels || (r() < 0.75 ? 2 : 1); tint = pick(FARM); roof = 'tin'; pitch = 0.46 } else { style = 'concrete'; floors = levels || (A < 35 ? 1 : [1, 2, 2, 2, 3, 3, 3, 4][Math.floor(r() * 8)]); tint = pick(PAINT) }
      if (style === 'concrete' && A > 160 && !levels) floors += r() < 0.4 ? 1 : 0
    } else if (P.town === 'newar') {
      const old = Math.hypot(cx * 0.62 - 120, cz + 10) < 420
      if (r() < (old ? 0.72 : 0.12) && square && A < 190) { style = 'newar'; floors = levels || (A < 18 ? 2 : r() < 0.55 ? 3 : 4); tint = pick(BRICK); roof = 'tile'; over = 0.75; pitch = 0.52 } else { style = r() < 0.62 ? 'infill' : 'concrete'; floors = levels || (A < 25 ? 2 : [2, 3, 3, 4, 4, 5][Math.floor(r() * 6)]); tint = style === 'infill' ? pick(BRICK) : pick(PAINT) }
    } else if (P.town === 'mustang') { style = 'mud'; floors = levels || (A < 40 ? 1 : r() < 0.75 ? 2 : 3); tint = pick(MUD) } else if (P.town === 'langtang') { style = 'stone'; floors = levels || 1; tint = pick(STONE); if (square) { roof = 'tin'; pitch = 0.36; over = 0.5 } } else { style = 'stone'; floors = levels || (A > 150 ? 2 : 1); tint = pick(STONE); if (square) { roof = 'tin'; pitch = 0.3; over = 0.35 } }

    // The actual mapped attributes override procedural style when available.
    const material=w.t['building:material'],mappedColor=w.t['building:colour']
    if(P.town==='pokhara'&&style==='concrete'&&(material==='brick'||material==='stone')){style=material==='brick'?'infill':'stone';tint=pick(material==='brick'?BRICK:STONE)}
    if(mappedColor&&/^#[0-9a-f]{6}$/i.test(mappedColor))tint=mappedColor
    const shape=w.t['roof:shape'],roofMaterial=w.t['roof:material']
    if(shape==='flat')roof='flat';else if(square&&['gabled','hipped','pyramidal','skillion'].includes(shape??'')){roof=roofMaterial==='tiles'?'tile':'tin';pitch=.32}
    // Prefer measured OSM height/level tags over inferred storeys.
    const measured=parseFloat(w.t.height??'');if(Number.isFinite(measured)&&measured>=2&&measured<85&&!levels)floors=Math.max(1,Math.round(measured/STYLES[style].floor))
    const st = STYLES[style], F = Number.isFinite(measured)&&measured>=2&&measured<85?measured/floors:st.floor, y0 = lerp(lo, hi, 0.55), top = y0 + floors * F
    const g = geos[Math.min(K - 1, Math.floor((cz / S + 0.5) * K)) * K + Math.min(K - 1, Math.floor((cx / S + 0.5) * K))]
    const lit = Math.floor(r() * 255), wallLayer = layer(style === 'newar' || style === 'infill' ? 'brick' : style === 'stone' ? (P.town === 'khumbu' ? 'stone' : 'stacked') : st.wall)
    const col = rgb(tint, 0.92 + r() * 0.12)
    const parapet = roof === 'flat' ? (style === 'mud' ? 0.35 : 0.85) : 0
    const commercial=!!w.t.shop||['hotel','guest_house','hostel'].includes(w.t.tourism)||['restaurant','cafe','bank','pharmacy','fast_food','marketplace'].includes(w.t.amenity)||['commercial','retail','hotel'].includes(w.t.building)
    const shop = (style === 'concrete' || style === 'infill') && (commercial||r() < (P.town === 'pokhara' ? (cx > 500 ? 0.50 : 0.08) : 0.3))

    // ---- walls
    let longest = 0, front = -1
    const n = p.length / 2
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], L = Math.hypot(bx - ax, bz - az)
      if (L < 0.05) continue
      const nx = (bz - az) / L, nz = -(bx - ax) / L, mx = (ax + bx) / 2, mz = (az + bz) / 2
      const bays = L < 1.5 ? 0 : Math.max(1, Math.round(L / st.bay)), open = !taken(mx + nx * 1.3, mz + nz * 1.3)
      g.face = [st.id, seed & 255, wallLayer, bays ? FACE.wall : FACE.plain]
      g.colour = [...col, lit]
      g.bay = [Math.min(255, Math.round((bays ? L / bays : 2) * 40)), Math.round(F * 50), shop && open ? 1 : 0, floors]
      g.wall(ax, az, bx, bz, y0, top, bays || L / 2, 0, floors)
      if (y0 - lo > 0.05) { g.face = [st.id, seed & 255, layer('stone'), FACE.plain]; g.colour = [...rgb('#9a938a'), 0]; g.bay = [80, 100, 0, floors]; g.wall(ax, az, bx, bz, lo - 0.8, y0, L / 2, 0, (y0 - lo + 0.8) / 2) }
      if (parapet) { g.face = [st.id, seed & 255, wallLayer, FACE.plain]; g.colour = [...col, 0]; g.bay = [80, 100, 0, floors]; g.wall(ax, az, bx, bz, top, top + parapet, L / 2, 0, parapet / 2); g.wall(bx, bz, ax, az, top, top + parapet, L / 2, 0, parapet / 2) }
      if (open && L > longest) { longest = L; front = i }
      if (fine && open && bays) {
        if(P.town==='pokhara'&&(style==='concrete'||style==='infill')&&floors>1&&L>3&&hash2(seed,i)<.62){
          const r0=hash2(seed+23,i),span=Math.min(L*.76,6.2),px=mx,pz=mz,turn=Math.atan2(nx,nz)
          for(let f=1;f<floors;f++)if(hash2(seed+f*13,i)<.78)kit('balcony',px,y0+f*F,pz,turn,span,1,.7+r0*.5,hash2(seed+f,i))
        }
        const turn = Math.atan2(nx, nz), bw = L / bays, name = style === 'newar' ? 'winNewar' : style === 'mud' ? 'winMud' : style === 'stone' ? 'winStone' : 'winPlain'
        for (let f = shop ? 1 : 0; f < floors; f++) for (let c = 0; c < bays; c++) {
          if (f === 0 && c === Math.floor(bays / 2)) continue
          if (style === 'mud' && (hash2(seed + c, f) < 0.35 || f === 0)) continue
          const t = 1 - (c + 0.5) / bays
          kit(name, lerp(ax, bx, t), y0 + (f + st.sill) * F, lerp(az, bz, t), turn, bw * st.w, F * st.h, 1, hash2(seed + c * 7, f * 3 + i))
        }
      }
    }
    // ---- a door on the longest free side, and shutters for shops
    if (front >= 0) {
      const i = front, j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], L = Math.hypot(bx - ax, bz - az), nx = (bz - az) / L, nz = -(bx - ax) / L, bays = Math.max(1, Math.round(L / st.bay)), turn = Math.atan2(nx, nz)
      if(shop&&fine&&L>2.8&&P.town==='pokhara')kit('awning',(ax+bx)/2,y0+2.6,(az+bz)/2,turn,Math.min(L*.85,8),1,.8+r()*.4,r())
      if (shop) for (let c = 0; c < bays; c++) { const t = 1 - (c + 0.5) / bays; kit('shutter', lerp(ax, bx, t), y0, lerp(az, bz, t), turn, (L / bays) * 0.86, 2.35, 1, r()) } else { const t = 1 - (Math.floor(bays / 2) + 0.5) / bays; kit(style === 'newar' ? 'doorNewar' : 'door', lerp(ax, bx, t), y0, lerp(az, bz, t), turn, Math.min(1.05, (L / bays) * 0.7), Math.min(2, F * 0.84), 1, r()) }
    }

    // ---- roofs
    if (roof === 'flat') {
      const t = triangulate(p), at = top + (parapet ? 0.02 : 0)
      g.face = [st.id, seed & 255, layer(style === 'mud' ? 'clay' : 'concrete'), FACE.flat]
      g.colour = [...(style === 'mud' ? col : rgb(r() < 0.2 ? '#a5604a' : '#b9b4aa', 0.85 + r() * 0.2)), 0]
      const base = g.pos.length / 3
      for (let i = 0; i < n; i++) g.v(p[i * 2], at, p[i * 2 + 1], 0, 1, 0, p[i * 2], p[i * 2 + 1])
      for (let i = 0; i < t.length; i += 3) g.idx.push(base + t[i], base + t[i + 2], base + t[i + 1])
      if (style === 'mud') { // firewood stacked round the roof edge
        for (let i = 0; i < n; i++) { const j = (i + 1) % n, L = Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]); for (let s = 0.5; s < L - 0.4; s += 1) if (hash2(seed + s * 9, i) < 0.86) kit('firewood', lerp(p[i * 2], p[j * 2], s / L), top + parapet, lerp(p[i * 2 + 1], p[j * 2 + 1], s / L), Math.atan2(p[j * 2 + 1] - p[i * 2 + 1], -(p[j * 2] - p[i * 2])) + Math.PI / 2, 1, 0.75 + r() * 0.7, 1, r()) }
        if (r() < 0.5) kit('pole', cx + b.dx * b.l * 0.8, top, cz + b.dz * b.l * 0.8, r() * 6, 1, 1, 1, r())
      } else if (A > 24) {
        const u = (r() - 0.5) * b.l, q = (r() - 0.5) * b.w, tx = b.cx + b.dx * u - b.dz * q, tz = b.cz + b.dz * u + b.dx * q
        if (r() < 0.85) kit('tank', tx, top + (r() < 0.3 ? 2.1 : 0), tz, r() * 6, 0.85 + r() * 0.4, 0.85 + r() * 0.4, 0.85 + r() * 0.4, r())
        if (r() < 0.3) for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) kit('rebar', b.cx + b.dx * b.l * 0.92 * a - b.dz * b.w * 0.92 * c, top + parapet, b.cz + b.dz * b.l * 0.92 * a + b.dx * b.w * 0.92 * c, r(), 1, 0.7 + r() * 0.6, 1, r())
        if (A > 60 && floors > 1 && b.w > 3) { // stair head
          const s = 1.6, hx = b.cx - b.dx * b.l * 0.5, hz = b.cz - b.dz * b.l * 0.5, c = [[-s, -s], [s, -s], [s, s], [-s, s]].map(([a, d]) => [hx + b.dx * a - b.dz * d, hz + b.dz * a + b.dx * d])
          g.face = [st.id, seed & 255, wallLayer, FACE.plain]; g.colour = [...col, 0]; g.bay = [80, 100, 0, 1]
          for (let i = 0; i < 4; i++) { const a = c[i], d = c[(i + 1) % 4]; g.wall(a[0], a[1], d[0], d[1], top, top + 2.2, 1.6, 0, 1.1) }
          g.face[3] = FACE.flat; g.colour = [...rgb('#aaa59b'), 0]
          g.quad([c[0], c[3], c[2], c[1]].map(([x, z]) => [x, top + 2.2, z]))
        }
        if (r() < 0.22) kit('pole', cx, top, cz, r() * 6, 1, 1, 1, r())
        if (r() < 0.35) kit('laundry', tx + b.dx * 2, top, tz + b.dz * 2, Math.atan2(b.dx, b.dz), 1, 1, 1, r())
      }
    } else {
      const { l, w: hw, dx, dz } = b, e = over, rise = hw * pitch * 2, at = (a: number, c: number, y: number) => [b.cx + dx * a - dz * c, y, b.cz + dz * a + dx * c]
      const drop = e * pitch * 2, th = roof === 'tile' ? 0.16 : 0.06, name = roof === 'tile' ? 'tile' : 'tin'
      const rc = roof === 'tile' ? rgb('#9b5f45', 0.8 + r() * 0.35) : rgb(P.town === 'pokhara' ? pick(['#7f8a8f', '#8a4e3e', '#6f7f86', '#58788a']) : pick(TIN), 0.85 + r() * 0.25)
      for (const s of [1, -1]) {
        g.face = [st.id, seed & 255, layer(name), FACE.pitched]; g.colour = [...rc, 0]
        const eave = (a: number, d = 0) => at(a, (hw + e) * s, top - drop - d), ridge = (a: number, d = 0) => at(a, 0, top + rise - d), A1 = l + e * 0.6
        g.quad(s > 0 ? [ridge(-A1), eave(-A1), eave(A1), ridge(A1)] : [ridge(A1), eave(A1), eave(-A1), ridge(-A1)])
        g.face = [st.id, seed & 255, layer('planks'), FACE.timber]; g.colour = [...rgb('#6b5138'), 0]
        g.quad(s > 0 ? [ridge(A1, th), eave(A1, th), eave(-A1, th), ridge(-A1, th)] : [ridge(-A1, th), eave(-A1, th), eave(A1, th), ridge(A1, th)])
        g.quad(s > 0 ? [eave(-A1), eave(-A1, th), eave(A1, th), eave(A1)] : [eave(A1), eave(A1, th), eave(-A1, th), eave(-A1)])
        for (const k of [1, -1]) g.quad(s * k > 0 ? [ridge(A1 * k), eave(A1 * k), eave(A1 * k, th), ridge(A1 * k, th)] : [ridge(A1 * k), ridge(A1 * k, th), eave(A1 * k, th), eave(A1 * k)])
        // gable end
        g.face = [st.id, seed & 255, wallLayer, FACE.plain]; g.colour = [...col, 0]; g.bay = [80, 100, 0, 1]
        const k = s
        g.quad(k > 0 ? [at(l, -hw, top - 0.02), at(l, hw, top - 0.02), at(l, 0, top + rise)].reverse() : [at(-l, hw, top - 0.02), at(-l, -hw, top - 0.02), at(-l, 0, top + rise)].reverse())
        if (style === 'newar' && fine) for (let a = -l + 0.5; a <= l - 0.4; a += 1.15) { const q = at(a, hw * s, top - 1.15); kit('strut', q[0], q[1], q[2], Math.atan2(-dz * s, dx * s), 1, 1, 1, r()) }
      }
      if (P.town !== 'newar' && r() < 0.3) kit('pole', b.cx + dx * l * 1.1, y0, b.cz + dz * l * 1.1, r() * 6, 1, 1.6, 1, r())
      if ((P.town === 'langtang' || P.town === 'khumbu') && r() < 0.7) { const q = at((r() - 0.5) * l, hw * 0.5, top + rise * 0.5); kit('solar', q[0], q[1], q[2], Math.atan2(-dz, dx), 1, 1, 1, r()) }
    }
  }
  return { chunks: geos.filter((g) => g.idx.length).map((g) => g.done()), kits: Object.fromEntries(Object.entries(kits).map(([k, v]) => [k, new Float32Array(v)])) }
}
