import { nearest, type Pt } from './math'

/** Mapped paths as a walkable network. Points closer than `JOIN` metres count as one crossing. */
const JOIN = 3.2
export class Paths {
  private pts: number[] = []
  private links: [number, number][][] = []
  private grid = new Map<string, number[]>()

  constructor(roads: { p: Pt }[]) {
    const last = (x: number, z: number) => {
      const i = Math.floor(x / JOIN), j = Math.floor(z / JOIN)
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++)
        for (const k of this.grid.get(`${i + a},${j + b}`) ?? []) if (Math.hypot(this.pts[k * 2] - x, this.pts[k * 2 + 1] - z) < JOIN * 0.72) return k
      const k = this.links.push([]) - 1, key = `${i},${j}`
      this.pts.push(x, z)
      this.grid.set(key, [...(this.grid.get(key) ?? []), k])
      return k
    }
    for (const { p } of roads) {
      let a = -1
      for (let i = 0; i < p.length; i += 2) {
        const b = last(p[i], p[i + 1])
        if (a >= 0 && a !== b) {
          const d = Math.hypot(this.pts[a * 2] - this.pts[b * 2], this.pts[a * 2 + 1] - this.pts[b * 2 + 1])
          this.links[a].push([b, d]); this.links[b].push([a, d])
        }
        a = b
      }
    }
  }

  /** Shortest walk from one spot to another. Starts and ends off the path if it must; a bare straight line if nothing is mapped nearby. */
  route(ax: number, az: number, bx: number, bz: number, reach = 60): Pt {
    const straight = Math.hypot(bx - ax, bz - az), n = this.links.length, line = [ax, az, bx, bz]
    if (straight < 8 || !n) return line
    const cost = new Float64Array(n).fill(Infinity), from = new Int32Array(n).fill(-1), done = new Uint8Array(n)
    const heap: [number, number][] = []
    const push = (c: number, k: number) => {
      let i = heap.push([c, k]) - 1
      while (i) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j }
    }
    const pop = () => {
      const top = heap[0], end = heap.pop()!
      if (heap.length) {
        heap[0] = end
        for (let i = 0; ;) { let m = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m }
      }
      return top
    }
    // leaving the path costs more than following it
    const off = (k: number, x: number, z: number) => Math.hypot(this.pts[k * 2] - x, this.pts[k * 2 + 1] - z) * 2.2
    for (let k = 0; k < n; k++) { const d = off(k, ax, az); if (d < reach * 2.2) { cost[k] = d; push(d, k) } }
    let best = straight * 2.2, end = -1
    while (heap.length) {
      const [c, k] = pop()
      if (c >= best) break
      if (done[k]) continue
      done[k] = 1
      const o = off(k, bx, bz)
      if (c + o < best) { best = c + o; end = k }
      for (const [m, d] of this.links[k]) if (c + d < cost[m]) { cost[m] = c + d; from[m] = k; push(c + d, m) }
    }
    if (end < 0) return line
    const back = [bx, bz]
    for (let k = end; k >= 0; k = from[k]) back.unshift(this.pts[k * 2], this.pts[k * 2 + 1])
    return [ax, az, ...back]
  }
}

export const length = (p: Pt) => { let s = 0; for (let i = 2; i < p.length; i += 2) s += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return s }

/** The point `d` metres along a line, and its heading (0 north, clockwise). */
export function along(p: Pt, d: number): [number, number, number] {
  for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], L = Math.hypot(dx, dz)
    if (d <= L || i === p.length - 2) { const t = L ? Math.min(Math.max(d / L, 0), 1) : 0; return [p[i - 2] + dx * t, p[i - 1] + dz * t, Math.atan2(dx, -dz)] }
    d -= L
  }
  return [p[0], p[1], 0]
}
export const progress = (p: Pt, x: number, z: number) => nearest(p, x, z)
