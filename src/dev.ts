import * as THREE from 'three'
import { Engine, type Quality } from './core/engine'
import { loadTextures } from './gfx/textures'
import type { RegionId } from './world/places'
import { World } from './world/world'

/** Free camera for looking at the land: ?fly=phewa&at=x,z,up,yaw,pitch&t=2026-10-29T06:20 (Nepal time). */
export async function fly(q: URLSearchParams) {
  const e = new Engine(document.getElementById('view') as HTMLCanvasElement, (q.get('q') as Quality) ?? 'medium')
  e.steady = q.has('steady')
  if (q.get('t')) e.now = Date.parse(q.get('t') + ':00+05:45')
  const base = import.meta.env.BASE_URL
  const t0 = performance.now()
  const [tex] = await Promise.all([loadTextures(base, 4), e.sky.loadStars(base + 'data/stars/stars.bin')])
  const w = await World.load(e, q.get('fly') as RegionId, tex, (s, k) => console.log(s, k))
  const load = performance.now() - t0
  const [x, z, up, yaw, pitch] = (q.get('at') ?? '0,0,60,0,-10').split(',').map(Number)
  const keys = new Set<string>()
  let a = (yaw * Math.PI) / 180, b = (pitch * Math.PI) / 180
  const cam = e.cam
  cam.fov = +(q.get('fov') ?? 60)
  e.resize()
  cam.position.set(x, w.ground.height(x, z) + up, z)
  window.addEventListener('keydown', (k) => keys.add(k.code)); window.addEventListener('keyup', (k) => keys.delete(k.code))
  e.canvas.onclick = () => e.canvas.requestPointerLock()
  window.addEventListener('mousemove', (m) => { if (document.pointerLockElement) { a -= m.movementX * 0.0022; b -= m.movementY * 0.0022 } })
  let last = performance.now()
  const dir = new THREE.Vector3()
  const one = (dt: number) => {
    // yaw 0 looks north, 90 looks east
    dir.set(Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b))
    const v = (keys.has('ShiftLeft') ? 220 : 30) * dt
    if (keys.has('KeyW')) cam.position.addScaledVector(dir, v)
    if (keys.has('KeyS')) cam.position.addScaledVector(dir, -v)
    cam.lookAt(dir.add(cam.position))
    w.update(dt, cam)
    e.draw(dt)
  }
  w.terrain.settleShadows()
  Object.assign(window, { e, w, THREE, load, look(nx: number, nz: number, nup: number, ny: number, np: number, t?: string) {
    cam.position.set(nx, w.ground.height(nx, nz) + nup, nz); a = (ny * Math.PI) / 180; b = (np * Math.PI) / 180
    if (t) e.now = Date.parse(t + ':00+05:45')
    e.post.cut(); e.post.settle = true
    one(0.016); w.terrain.settleShadows()
    for (let i = 0; i < 24; i++) one(0.016)
  } })
  const loop = () => { const n = performance.now(), dt = Math.min((n - last) / 1000, 0.1); last = n; one(dt); requestAnimationFrame(loop) }
  loop()
}
