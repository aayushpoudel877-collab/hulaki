import * as THREE from 'three'
import { Ground, STEP } from '../core/ground'
import { Pass, U, patch, target } from '../gfx/shared'
import type { TextureSet } from '../gfx/textures'
import { PLACES, type RegionId } from './places'
import type { Synth } from './synth.worker'

/** Height lookups that match core/ground.ts to the millimetre. */
export const LAND_GLSL = /* glsl */ `
uniform highp sampler2D uHNear, uHMid, uHFar; uniform highp sampler2DArray uSplat; uniform vec3 uHN; uniform float uTerraces;
float bil(highp sampler2D t, vec2 p, float size, float n) {
  vec2 f = clamp((p / size + .5) * n - .5, 0., n - 1.001); ivec2 i = ivec2(f); vec2 w = f - vec2(i);
  float a = texelFetch(t, i, 0).r, b = texelFetch(t, i + ivec2(1, 0), 0).r, c = texelFetch(t, i + ivec2(0, 1), 0).r, d = texelFetch(t, i + ivec2(1, 1), 0).r;
  return a + (b - a) * w.x + (c - a) * w.y + (a - b - c + d) * w.x * w.y;
}
float stepped(float h, float m) { float t = h / ${STEP.toFixed(1)}, i = floor(t); return mix(h, (i + smoothstep(.72, 1., t - i)) * ${STEP.toFixed(1)}, m); }
/** x: height, y: height before terraces are cut. */
vec2 land(vec2 p) {
  float m = max(abs(p.x), abs(p.y)); vec2 o = vec2(0.);
  if (m < uMap.x * .5 - uMap.x / uHN.x) {
    o = vec2(bil(uHNear, p, uMap.x, uHN.x));
    if (uTerraces > 0.) o.x = stepped(o.y, textureLod(uSplat, vec3(p / uMap.x + .5, 2.), 0.).r);
  } else {
    float e = smoothstep(.46, .495, m / uMap.y), a = 0.;
    if (e < 1.) a = bil(uHMid, p, uMap.y, uHN.y);
    if (e > 0.) a = mix(a, bil(uHFar, p, uMap.z, uHN.z), e);
    o = vec2(a);
  }
  return o;
}
/** Beyond 4 km the ground falls away with the curve of the Earth, less what the air bends back. */
float curve(float d) { d = max(d - 4000., 0.); return d * d * ${(0.87 / (2 * 6371000)).toExponential(6)}; }
`
export const curveDrop = (d: number) => { d = Math.max(d - 4000, 0); return (d * d * 0.87) / (2 * 6371000) }

const LEAF = 20, LEVELS = 13

export class Terrain {
  mesh: THREE.Mesh
  ground: Ground
  uniforms: Record<string, THREE.IUniform>
  /** Splits a patch when the camera is closer than this many patch sizes. */
  detail = 2.6
  private geo: THREE.InstancedBufferGeometry
  private patches: THREE.InstancedBufferAttribute
  private range = new Map<number, [number, number]>()
  private shadow: { pass: Pass; map: THREE.WebGLRenderTarget; row: number; sun: THREE.Vector3; next: THREE.Vector3 }
  private frustum = new THREE.Frustum()
  private m4 = new THREE.Matrix4()
  private bb = new THREE.Box3()
  private count = 0
  private textures: THREE.Texture[] = []

  constructor(private r: THREE.WebGLRenderer, public data: Synth, sat: THREE.Texture, tex: TextureSet, quads: number) {
    const { meta, n } = data, P = PLACES[meta.id as RegionId]
    this.ground = new Ground(meta.near, n, data.hNear, data.aux, meta.mid, meta.hMid.n, data.hMid, meta.far, meta.hFar.n, data.hFar)
    U.uMap.value.set(meta.near, meta.mid, meta.far)
    const linear = r.extensions.has('OES_texture_float_linear')
    const height = (a: Float32Array, k: number) => {
      const t = new THREE.DataTexture(a as Float32Array<ArrayBuffer>, k, k, THREE.RedFormat, THREE.FloatType)
      t.internalFormat = 'R32F'
      t.minFilter = t.magFilter = linear ? THREE.LinearFilter : THREE.NearestFilter
      t.needsUpdate = true
      return this.keep(t)
    }
    const splat = this.keep(new THREE.DataArrayTexture(data.splat as Uint8Array<ArrayBuffer>, n, n, 3))
    splat.format = THREE.RGBAFormat; splat.generateMipmaps = true; splat.anisotropy = 4
    splat.minFilter = THREE.LinearMipmapLinearFilter; splat.magFilter = THREE.LinearFilter; splat.needsUpdate = true
    const hn = height(data.hNear, n), hm = height(data.hMid, meta.hMid.n), hf = height(data.hFar, meta.hFar.n)
    this.uniforms = {
      uHNear: { value: hn }, uHMid: { value: hm }, uHFar: { value: hf }, uSplat: { value: splat }, uHN: { value: new THREE.Vector3(n, meta.hMid.n, meta.hFar.n) },
      uTerraces: { value: P.terraces ? 1 : 0 },
      uSat: { value: sat },
      uGround: { value: tex.ground }, uGroundN: { value: tex.groundN },
      uLayer: { value: P.layers.map((l) => tex.index(l)) }, uMean: { value: P.layers.map((l) => tex.mean(l)) },
      uTile: { value: P.layers.map((l) => ({ cliff: 7, rocky: 3.6, scree: 3, snow: 5, forest: 2.6, brick: 1.7, flagstone: 2.4, pebbles: 2 } as Record<string, number>)[l] ?? 2.2) },
      uOwn: { value: P.layers.map((l) => ({ brick: 0.9, flagstone: 0.75, trail: 0.45, snow: 0.8, sand: 0.35, pebbles: 0.5, scree: 0.35, cliff: 0.12 } as Record<string, number>)[l] ?? 0.22) },
      uSnowK: { value: P.layers.map((l) => (l === 'snow' ? 4.2 : 1)) },
      uRice: { value: new THREE.Color('#b98a35') }, uWet: { value: 0 }, uDetail: { value: this.detail },
    }
    this.normals([[hn, n, meta.near], [hm, meta.hMid.n, meta.mid], [hf, meta.hFar.n, meta.far]])

    // ---- one square patch, drawn many times
    const g = new THREE.InstancedBufferGeometry(), v = quads + 1, pos = new Float32Array(v * v * 3), ix: number[] = []
    for (let j = 0; j < v; j++) for (let i = 0; i < v; i++) pos.set([i / quads, 0, j / quads], (j * v + i) * 3)
    for (let j = 0; j < quads; j++) for (let i = 0; i < quads; i++) {
      const a = j * v + i, b = a + 1, c = a + v, d = c + 1
      if ((i + j) & 1) ix.push(a, c, b, b, c, d)
      else ix.push(a, c, d, a, d, b)
    }
    g.setIndex(ix)
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(v * v * 3).map((_, i) => +(i % 3 === 1)), 3))
    this.patches = new THREE.InstancedBufferAttribute(new Float32Array(1400 * 3), 3)
    this.patches.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('tile', this.patches)
    this.geo = g

    const mat = patch(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), {
      uniforms: this.uniforms,
      vertexHead: /* glsl */ `${LAND_GLSL} attribute vec3 tile; uniform float uDetail; varying float vBase;`,
      vertexMain: /* glsl */ `
        vec2 g_ = position.xz, w_ = tile.xy + g_ * tile.z;
        float d_ = distance(vec3(w_.x, land(w_).x, w_.y), uCam);
        float k_ = clamp((d_ / (uDetail * 2. * tile.z) - .74) / .22, 0., 1.);
        vec2 o_ = fract(g_ * ${(quads / 2).toFixed(1)} + 1e-4) * 2.; o_ = step(.5, o_);
        w_ -= o_ * k_ * tile.z / ${quads.toFixed(1)};
        vec2 h_ = land(w_);
        // Real DEM displacement remains the collision surface. Add centimetre-scale
        // rock relief only beyond the immediate player/road zone.
        vec4 mask_=textureLod(uSplat,vec3(w_/uMap.x+.5,2.),0.);
        float nearMask_=(1.-smoothstep(30.,240.,d_))*smoothstep(12.,28.,d_)*(1.-smoothstep(.015,.15,mask_.g+mask_.a));
        float relief_=(textureLod(uNoise,w_*.29,0.).g-.5)*.10*nearMask_*step(tile.z,40.);
        transformed = vec3(w_.x, h_.x + relief_ - curve(distance(w_, uCam.xz)), w_.y); vBase = h_.y;`,
      fragmentHead: SURFACE_HEAD,
      surface: SURFACE,
    })
    this.mesh = new THREE.Mesh(g, mat)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
    this.mesh.renderOrder = 500 // after things that hide it

    const R8 = { type: THREE.UnsignedByteType, format: THREE.RedFormat }
    this.shadow = {
      pass: new Pass(SHADOW, { ...this.uniforms, uMap: U.uMap, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSize: { value: 1 } }),
      map: target(1536, 768, R8), row: 0, sun: new THREE.Vector3(), next: new THREE.Vector3(0, 1, 0),
    }
    U.uSunMap.value = this.shadow.map.texture
  }
  private keep<T extends THREE.Texture>(t: T) { this.textures.push(t); return t }
  private targets: THREE.WebGLRenderTarget[] = []

  /** Slopes and how much sky each spot can see, worked out once on the graphics card. */
  private normals(maps: [THREE.Texture, number, number][]) {
    const N = maps[0][1]
    const rt = new THREE.WebGLArrayRenderTarget(N, N, 3, { type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 })
    const p = new Pass(/* glsl */ `uniform highp sampler2D uH; uniform float uN, uS;
      float at(ivec2 p) { return texelFetch(uH, clamp(p, ivec2(0), ivec2(int(uN) - 1)), 0).r; }
      float soft(vec2 p) { p -= .5; ivec2 i = ivec2(floor(p)); vec2 f = p - vec2(i); return mix(mix(at(i), at(i + ivec2(1, 0)), f.x), mix(at(i + ivec2(0, 1)), at(i + ivec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 q = vUv * uN; ivec2 p = ivec2(q); float c = uS / uN, h = soft(q);
        vec2 g = vec2(soft(q + vec2(1., 0.)) - soft(q - vec2(1., 0.)), soft(q + vec2(0., 1.)) - soft(q - vec2(0., 1.))) / (2. * c);
        vec3 n = normalize(vec3(-g.x, 1., -g.y)); float open = 0.;
        for (int a = 0; a < 12; a++) {
          float t = (float(a) + .5) * .5235988; vec2 d = vec2(cos(t), sin(t)); float s = 0.;
          for (int k = 1; k <= 14; k++) { float r = 1.5 * pow(1.42, float(k)); s = max(s, (at(p + ivec2(d * r)) - h) / (r * c)); }
          open += 1. - s / sqrt(1. + s * s);
        }
        gl_FragColor = vec4(n.x * .5 + .5, n.z * .5 + .5, pow(open / 12., 1.2), 1.);
      }`, { uH: { value: null }, uN: { value: 1 }, uS: { value: 1 } })
    maps.forEach(([t, n, size], i) => { p.u.uH.value = t; p.u.uN.value = n; p.u.uS.value = size; p.render(this.r, rt, i) })
    this.uniforms.uSlopes = { value: rt.texture }
    this.targets.push(rt)
  }

  private span(l: number, x: number, z: number, s: number): [number, number] {
    const key = l * 1e9 + Math.round(x / LEAF + 5000) * 20000 + Math.round(z / LEAF + 5000)
    let r = this.range.get(key)
    if (!r) {
      let a = 1e9, b = -1e9
      const k = s > 600 ? 8 : 3
      for (let j = 0; j <= k; j++) for (let i = 0; i <= k; i++) { const h = this.ground.height(x + (s * i) / k, z + (s * j) / k); a = Math.min(a, h); b = Math.max(b, h) }
      const m = (b - a) * 0.12 + Math.min(s * 0.05, 60) + 1
      r = [a - m, b + m]
      if (this.range.size > 60000) this.range.clear()
      this.range.set(key, r)
    }
    return r
  }

  private visit(l: number, x: number, z: number, s: number, cam: THREE.Vector3) {
    const [lo, hi] = this.span(l, x, z, s)
    const dx = Math.max(x - cam.x, 0, cam.x - x - s), dz = Math.max(z - cam.z, 0, cam.z - z - s), far = Math.hypot(dx, dz)
    this.bb.min.set(x, lo - curveDrop(far + s * 1.5), z); this.bb.max.set(x + s, hi, z + s)
    if (!this.frustum.intersectsBox(this.bb)) return
    const d = Math.hypot(dx, Math.max(lo - cam.y, 0, cam.y - hi), dz)
    if (l > 0 && d < this.detail * s) {
      const h = s / 2
      this.visit(l - 1, x, z, h, cam); this.visit(l - 1, x + h, z, h, cam); this.visit(l - 1, x, z + h, h, cam); this.visit(l - 1, x + h, z + h, h, cam)
    } else if (this.count < 1400) this.patches.setXYZ(this.count++, x, z, s)
  }

  update(cam: THREE.PerspectiveCamera) {
    this.uniforms.uDetail.value = this.detail
    this.count = 0
    this.frustum.setFromProjectionMatrix(this.m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), THREE.WebGLCoordinateSystem, (cam as { reversedDepth?: boolean }).reversedDepth)
    const s = LEAF * 2 ** LEVELS
    this.visit(LEVELS, -s / 2, -s / 2, s, cam.position)
    this.geo.instanceCount = this.count
    this.patches.needsUpdate = true
    this.sunshine()
  }

  /** Recut the mountains' shadows a strip at a time as the sun moves. */
  private sunshine(all = false) {
    const q = this.shadow, H = q.map.height, rows = all ? H : 64
    if (q.row >= H) {
      if (q.sun.distanceTo(U.uSunDir.value) < 0.0025 && !all) return
      q.row = 0
    }
    if (q.row === 0) q.sun.copy(U.uSunDir.value)
    q.pass.u.uSun.value.copy(q.sun)
    const r = this.r
    for (const i of [0, 1]) {
      q.pass.u.uSize.value = i ? U.uMap.value.y : U.uMap.value.x
      q.map.scissorTest = true
      q.map.viewport.set(i * H, 0, H, H)
      q.map.scissor.set(i * H, q.row, H, rows)
      q.pass.render(r, q.map)
    }
    q.row += rows
  }
  settleShadows() { this.shadow.row = 0; this.sunshine(true) }
  get patchCount() { return this.count }

  dispose() {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose()
    for (const t of this.textures) t.dispose()
    for (const t of [...this.targets, this.shadow.map]) t.dispose()
  }
}

const SHADOW = /* glsl */ `${LAND_GLSL.replace('uniform vec3 uHN;', 'uniform vec3 uHN, uMap;')}
uniform vec3 uSun; uniform float uSize;
float ground(vec2 p) { float m = max(abs(p.x), abs(p.y)); return m < uMap.y * .48 ? bil(uHMid, p, uMap.y, uHN.y) : bil(uHFar, p, uMap.z, uHN.z); }
void main() {
  if (uSun.y < -.03) { gl_FragColor = vec4(1.); return; }
  vec2 p = (vUv - .5) * uSize; float h = land(p).x + 1.5, s = 1., run = length(uSun.xz), t = uSize / 768. * 1.5;
  vec2 d = uSun.xz / max(run, 1e-4); float up = uSun.y / max(run, 1e-4);
  for (int i = 0; i < 56; i++) {
    vec2 q = p + d * t; if (max(abs(q.x), abs(q.y)) > uMap.z * .5) break;
    float over = h + up * t - ground(q) + curveOver(t);
    s = min(s, over / (t * .0095 + 2.) + .5); if (s < 0.) break;
    t *= 1.115; t += 6.;
  }
  gl_FragColor = vec4(smoothstep(0., 1., s));
}`.replace('uniform vec3 uSun;', 'float curveOver(float t) { return t * t * 6.8e-8; }\nuniform vec3 uSun;')

const SURFACE_HEAD = /* glsl */ `
varying float vBase;
uniform highp sampler2DArray uGround, uGroundN, uSplat, uSat, uSlopes;
uniform float uLayer[8], uTile[8], uOwn[8], uSnowK[8], uTerraces, uWet; uniform vec3 uMean[8], uRice;
vec4 nrm(vec2 uv, float l) { vec4 q = texture(uSlopes, vec3(uv, l)); vec2 n = q.xy * 2. - 1.; return vec4(n.x, sqrt(max(1. - dot(n, n), .02)), n.y, q.z); }
`
const SURFACE = /* glsl */ `
{
  vec2 P = vW.xz; float M = max(abs(P.x), abs(P.y)), D = distance(vW, uCam);
  float eN = smoothstep(uMap.x * .455, uMap.x * .495, M), eM = smoothstep(uMap.y * .455, uMap.y * .495, M);
  vec2 un = P / uMap.x + .5, um = P / uMap.y + .5, uf = P / uMap.z + .5;
  vec4 nn = vec4(0., 1., 0., 1.); vec3 sat = vec3(.2);
  if (eN < 1.) { nn = nrm(un, 0.); sat = texture(uSat, vec3(un, 0.)).rgb; vec3 s2 = texture(uSat, vec3(um, 1.)).rgb; sat = mix(sat, s2, .25); }
  if (eN > 0. && eM < 1.) { nn = mix(nn, nrm(um, 1.), eN); sat = mix(sat, texture(uSat, vec3(um, 1.)).rgb, eN); }
  if (eM > 0.) { nn = mix(nn, nrm(uf, 2.), eM); sat = mix(sat, texture(uSat, vec3(uf, 2.)).rgb, eM); }
  vec3 N = normalize(nn.xyz); float sky = nn.w, rough = .95;
  vec3 col = sat; float slope = 1. - N.y;
  float snowy = smoothstep(.34, .5, min(sat.r, sat.b));
  col = mix(col, col * vec3(1.02, 1.03, 1.06) * 1.45, snowy);
  rough = mix(rough, .55, snowy);
  if (eN < 1.) {
    vec4 aux = texture(uSplat, vec3(un, 2.));
    // farm terraces, exact at any distance
    if (uTerraces > 0. && aux.r > .02) {
      float t = vBase / ${STEP.toFixed(1)}, w = fwidth(t) + .001, f = fract(t);
      float riser = smoothstep(.72 - w, .74 + w, f) * (1. - smoothstep(1. - w * .5, 1. + w, f));
      float k = (1. - smoothstep(.07,.40,w)) * (1. - smoothstep(150.,650.,D)) * aux.r;
      float sl = length(N.xz) / max(N.y, .05);
      vec2 dn = N.xz / max(length(N.xz), 1e-3);
      float ns = mix(sl, mix(sl * .12, min(sl * 3.4, 2.6), riser), k);
      N = normalize(vec3(dn * ns, 1.).xzy);
      vec3 rice = uRice * (.62 + .5 * texture(uNoise, P * .031).r + .25 * texture(uNoise, P * .4).b);
      float field = texture(uNoise, P * .0043 + floor(t) * .137).r;
      rice = mix(rice, vec3(.13, .17, .045), smoothstep(.5, .62, field)); rice = mix(rice, vec3(.17, .12, .07), smoothstep(.62, .7, field));
      col = mix(col, mix(rice, vec3(.10, .115, .04), riser), aux.r * .8 * mix(.6, 1., k));
    }
    float near = 1. - smoothstep(90., 240., D);
    if (near > 0.) {
      vec4 A = texture(uSplat, vec3(un, 0.)), B = texture(uSplat, vec3(un, 1.));
      float w[8]; w[0] = A.x; w[1] = A.y; w[2] = A.z; w[3] = A.w; w[4] = B.x; w[5] = B.y; w[6] = B.z; w[7] = B.w;
      int a = 0, b = 1; float wa = -1., wb = -1.;
      for (int i = 0; i < 8; i++) { if (w[i] > wa) { b = a; wb = wa; a = i; wa = w[i]; } else if (w[i] > wb) { b = i; wb = w[i]; } }
      vec2 q = P; float side = smoothstep(.18, .56, slope);
      vec2 dx = dFdx(P), dy = dFdy(P);
      vec3 ca = textureGrad(uGround, vec3(q / uTile[a], uLayer[a]), dx / uTile[a], dy / uTile[a]).rgb, na = textureGrad(uGroundN, vec3(q / uTile[a], uLayer[a]), dx / uTile[a], dy / uTile[a]).rgb;
      // Continuous triplanar slope mask, not frame-varying dither. Rock faces
      // retain detail vertically instead of smearing a top-down texture.
      if(side>.001){vec3 wgt=pow(abs(N),vec3(4.));wgt/=max(dot(wgt,vec3(1.)),.001);float total=max(.001,wgt.x+wgt.z);vec2 vx=vW.zy/uTile[a],vz=vW.xy/uTile[a];vec3 xcol=texture(uGround,vec3(vx,uLayer[a])).rgb,zcol=texture(uGround,vec3(vz,uLayer[a])).rgb;ca=mix(ca,(xcol*wgt.x+zcol*wgt.z)/total,side);}
      vec3 det = ca / uMean[a], own = ca * uSnowK[a]; vec2 dn = na.xy * 2. - 1.; float ro = na.z, ow = uOwn[a];
      if (wb > .06) {
        vec3 cb = textureGrad(uGround, vec3(q / uTile[b], uLayer[b]), dx / uTile[b], dy / uTile[b]).rgb, nb = textureGrad(uGroundN, vec3(q / uTile[b], uLayer[b]), dx / uTile[b], dy / uTile[b]).rgb;
        float ha = dot(det, vec3(.25)) + wa * 2., hb = dot(cb / uMean[b], vec3(.25)) + wb * 2., k = clamp((hb - ha) / .35 + .5, 0., 1.);
        det = mix(det, cb / uMean[b], k); own = mix(own, cb * uSnowK[b], k); dn = mix(dn, nb.xy * 2. - 1., k); ro = mix(ro, nb.z, k); ow = mix(ow, uOwn[b], k);
      }
      vec2 q2 = q * .137; float big = texture(uNoise, q2 * .35).r + texture(uNoise, q2 * 1.7).b * .6;
      vec3 c = mix(sat * mix(vec3(1.), det, .85), own, ow) * (.62 + .48 * big);
      if (aux.r > .02) c = mix(c, col * mix(vec3(1.), det, .6), aux.r);
      if (aux.g > .02) { float t = texture(uNoise, P * .9).b; c = mix(c, vec3(.052, .051, .05) * (.7 + .9 * t) + .02 * smoothstep(.62, .7, texture(uNoise, P * .03).r), aux.g); ro = mix(ro, .82, aux.g); dn *= 1. - aux.g * .8; }
      col = mix(col, c, near); rough = mix(rough, ro, near);
      vec3 T = normalize(vec3(N.y, -N.x, 0.)), Bn = cross(T, N);
      N = normalize(N + (T * dn.x - Bn * dn.y) * near * .9);
    } else if (aux.g > .02) col = mix(col, vec3(.06), aux.g * .8);
  }
  if (D > 60.) { // rock and canopy too fine for the elevation data
    float k = smoothstep(60., 500., D) * (1. - smoothstep(9000., 26000., D)) * (1. - snowy * .5);
    vec2 g = vec2(texture(uNoise, P * .0052).b - texture(uNoise, P * .0052 + .004).b, texture(uNoise, P * .0052 + .31).b - texture(uNoise, P * .0052 + .314).b);
    N = normalize(N + vec3(g.x, 0., g.y) * k * (1.2 + 5. * slope));
    col *= 1. + (texture(uNoise, P * .0021).r - .5) * .35 * k;
    float grain = texture(uNoise,P*.031).g;
    float canopy = smoothstep(.015,.12,sat.g-max(sat.r,sat.b));
    col *= 1. + (grain-.5)*k*(.24+.35*canopy);
    rough = mix(rough,.79,k*.3);
  }
  if (uWet > 0.) {
    float pooling = texture(uNoise,P*.056).r;
    float damp = uWet * mix(.4,1.,smoothstep(.26,.66,pooling)) * mix(.45,1.,smoothstep(.68,.95,N.y));
    col *= 1. - .42 * damp; rough = mix(rough,.24,damp);
  }
  float snowmask=smoothstep(.64,.94,N.y)*smoothstep(.20,.65,texture(uNoise,P*.037).r);col=mix(col,vec3(.62,.66,.72),uSnow*snowmask*.85);
  diffuseColor.rgb = col * mix(.45 + .55 * sky, 1., .25);
  roughnessFactor = clamp(rough, .3, 1.);
  normal = normalize((viewMatrix * vec4(N, 0.)).xyz);
}
`
