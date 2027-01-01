import * as THREE from 'three'
import type { Engine } from '../core/engine'
import type { Ground } from '../core/ground'
import { layers, type TextureSet } from '../gfx/textures'
import { houseMaterial, houses } from './houses'
import type { RegionId } from './places'
import type { Synth } from './synth.worker'
import { Terrain } from './terrain'
import { water } from './water'
import { vegetation } from './vegetation'
import { architecture } from './architecture'
import { landmarks } from './landmarks'
import { groundDetail } from './ground-detail'

const BASE = import.meta.env.BASE_URL

function synth(id: RegionId, n: number, step: (s: string, k: number) => void) {
  return new Promise<Synth>((ok, no) => {
    const w = new Worker(new URL('./synth.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = ({ data }) => {
      if (data.step) return step(data.step, data.k)
      w.terminate()
      if (data.error) no(new Error(data.error))
      else ok(data.done)
    }
    w.onerror = (e) => no(new Error(e.message))
    w.postMessage({ id, n, base: new URL(BASE, location.href).href })
  })
}

/** One region of Nepal, ready to walk in. */
export class World {
  group = new THREE.Group()
  terrain: Terrain
  ground: Ground
  updates: ((dt: number, cam: THREE.PerspectiveCamera) => void)[] = []
  private trash: { dispose(): void }[] = []

  static async load(e: Engine, id: RegionId, tex: TextureSet, step: (s: string, k: number) => void) {
    const u = `${BASE}data/${id}/`
    const [data, sat] = await Promise.all([synth(id, e.q.ground, step), layers(['near', 'mid', 'far'].map((f) => `${u}${f}.webp`), e.q.ground)])
    step('Opening the sky', 0.95)
    return new World(e, id, data, sat, tex)
  }

  constructor(public e: Engine, public id: RegionId, public data: Synth, sat: THREE.Texture, public tex: TextureSet) {
    this.terrain = new Terrain(e.r, data, sat, tex, e.q.quads)
    this.terrain.detail = e.q.land
    this.ground = this.terrain.ground
    this.group.add(this.terrain.mesh)
    e.lat = data.meta.lat; e.lon = data.meta.lon
    const hm = houseMaterial(tex)
    this.group.add(houses(data.town, hm))
    const waters = water(data,e)
    this.group.add(waters.group)
    const plants=vegetation(data,e.quality)
    this.group.add(plants.group)
    this.updates.push(plants.update)
    const details=architecture(this), scenery=landmarks(this), groundCover=groundDetail(this)
    this.group.add(details.group,scenery.group,groundCover.group)
    this.updates.push(details.update,groundCover.update)
    this.trash.push(this.terrain, hm, sat, waters,plants,details,scenery,groundCover)
    e.scene.add(this.group)
  }
  update(dt: number, cam: THREE.PerspectiveCamera) {
    this.terrain.update(cam)
    for (const f of this.updates) f(dt, cam)
  }
  dispose() {
    this.e.scene.remove(this.group)
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
    for (const t of this.trash) t.dispose()
  }
}
