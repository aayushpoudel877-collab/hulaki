import * as THREE from 'three'
import { SunLight } from 'three/addons/lights/SunLight.js'
import { Atmosphere } from '../gfx/atmosphere'
import { Post } from '../gfx/post'
import { U } from '../gfx/shared'

export type Quality = 'low' | 'medium' | 'high'
export const QUALITY = {
  low: { scale: 0.60, min: 0.45, shadow: 768, reach: 70, land: 1.7, quads: 24, ground: 1024, trees: 0.45, grass: 0, mirror: 0.25, pixels: 1.5e6 },
  medium: { scale: 0.82, min: 0.57, shadow: 2048, reach: 130, land: 2.5, quads: 32, ground: 2048, trees: 0.8, grass: 0.6, mirror: 0.4, pixels: 2.1e6 },
  high: { scale: 1, min: 0.70, shadow: 3072, reach: 180, land: 3.2, quads: 32, ground: 2048, trees: 1, grass: 1, mirror: 0.5, pixels: 3.7e6 },
}

export class Engine {
  r: THREE.WebGLRenderer
  scene = new THREE.Scene()
  cam = new THREE.PerspectiveCamera(60, 1, 0.12, 200000)
  sun = new SunLight(0xffffff, 1)
  sky: Atmosphere
  post: Post
  q: (typeof QUALITY)[Quality]
  /** The clock of the world, in UTC milliseconds. */
  now = Date.UTC(2026, 9, 29, 0, 20)
  lat = 28.2; lon = 84
  time = 0
  /** Smoothed milliseconds per frame. */
  ms = 16
  scale: number
  steady = false
  /** Things to draw before the main picture, such as the lake's mirror. */
  before: (() => void)[] = []
  private slow = 0

  constructor(public canvas: HTMLCanvasElement, public quality: Quality) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance', reversedDepthBuffer: true })
    this.r.shadowMap.enabled = true
    this.r.shadowMap.type = THREE.PCFShadowMap
    this.r.info.autoReset = false
    if (!this.r.capabilities.reversedDepthBuffer) this.cam.near = 0.4
    this.q = QUALITY[quality]
    this.scale = this.q.scale
    this.sky = new Atmosphere(this.r)
    this.scene.add(this.sky.dome, this.sky.stars, this.sun)
    this.sun.castShadow = true
    const s = this.sun.shadow
    s.camera.far = this.q.reach; s.camera.near = 0.5
    s.mapSize.set(this.q.shadow, this.q.shadow)
    // Three applies the reversed-depth sign internally. Negative bias works in both modes.
    s.normalBias = 0.075; s.bias = -0.00085; s.radius = 2.2
    this.post = new Post(this.r)
    this.resize()
    window.addEventListener('resize', () => this.resize())
  }

  resize() {
    const W = innerWidth, H = innerHeight, k = Math.min(devicePixelRatio, Math.sqrt(this.q.pixels / (W * H)))
    this.r.setPixelRatio(1)
    this.r.setSize(Math.round(W * k), Math.round(H * k), false)
    this.cam.aspect = W / H
    this.cam.updateProjectionMatrix()
    this.post.resize(Math.round(W * k), Math.round(H * k), this.scale)
  }

  /** Trade sharpness for speed when frames run long. */
  private pace(dt: number) {
    this.ms += (Math.min(dt, 0.2) * 1000 - this.ms) * 0.06
    if (this.steady || document.hidden) return
    this.slow += dt
    if (this.slow < 1.6) return
    let s = this.scale
    if (this.ms > 30) s = Math.max(this.q.min, s - 0.08)
    else if (this.ms < 19 && s < this.q.scale) s = Math.min(this.q.scale, s + 0.05)
    this.slow = 0
    if (s !== this.scale) { this.scale = s; this.resize() }
  }

  draw(dt: number, to: THREE.WebGLRenderTarget | null = null) {
    const { r, cam, post } = this
    r.info.reset()
    this.time += dt
    this.pace(dt)
    U.uTime.value = this.time
    U.uCam.value.copy(cam.position)
    cam.updateMatrixWorld()
    this.sky.update(this.now, this.lat, this.lon, this.sun, cam.position.y)
    this.scene.environment = this.sky.env
    for (const f of this.before) f()
    post.jitter(cam)
    r.setRenderTarget(post.hdr)
    r.setClearColor(0, 1)
    r.clear(true, true)
    r.autoClear = false
    r.render(this.scene, cam)
    r.setRenderTarget(null)
    post.render(cam, dt, to)
  }
}
