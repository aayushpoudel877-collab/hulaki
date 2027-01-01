import * as THREE from 'three'
import { Pass, U, target, BASE_GLSL } from './shared'

/** Sunlight above the atmosphere, in the game's light units. */
export const SUN = 10

const AIR = /* glsl */ `
const float RG = 6360., RT = 6460., PI = 3.14159265;
const vec3 bR = vec3(5.802e-3, 13.558e-3, 33.1e-3);
const float bM = 3.996e-3, bMe = 4.44e-3;
const vec3 bO = vec3(.65e-3, 1.881e-3, .085e-3);
vec3 dens(float h) { return vec3(exp(-h / 8.), exp(-h / 1.2) * 1.3, max(0., 1. - abs(h - 25.) / 15.)); }
vec3 ext(vec3 d) { return bR * d.x + bMe * d.y + bO * d.z; }
float hit(vec3 o, vec3 d, float R) {
  float b = dot(o, d), c = dot(o, o) - R * R, q = b * b - c;
  if (q < 0.) return -1.;
  q = sqrt(q);
  return -b - q > 0. ? -b - q : -b + q;
}
vec3 fromTable(sampler2D t, float r, float mu) { return texture(t, vec2((mu + .2) / 1.2, sqrt(max(r - RG, 0.) / 100.))).rgb; }
float overHorizon(float r, float mu) { float h = -sqrt(max(1. - (RG / r) * (RG / r), 0.)); return smoothstep(-.006, .006, mu - h); }
`

const TRANSMIT = /* glsl */ `${AIR}
void main() {
  float mu = vUv.x * 1.2 - .2, r = RG + vUv.y * vUv.y * 100. + .001;
  vec3 o = vec3(0., r, 0.), d = vec3(sqrt(max(1. - mu * mu, 0.)), mu, 0.);
  float L = hit(o, d, RT), dt = L / 48.; vec3 od = vec3(0.);
  for (int i = 0; i < 48; i++) od += ext(dens(max(length(o + d * (float(i) + .5) * dt) - RG, 0.))) * dt;
  gl_FragColor = vec4(exp(-od), 1.);
}`

// Light that has bounced more than once, after Hillaire 2020.
const MULTI = /* glsl */ `${AIR}
uniform sampler2D uT;
void main() {
  float mus = vUv.x * 1.2 - .2, r = RG + vUv.y * vUv.y * 100. + .001;
  vec3 s = vec3(sqrt(max(1. - mus * mus, 0.)), mus, 0.), o = vec3(0., r, 0.), L2 = vec3(0.), F = vec3(0.);
  for (int a = 0; a < 8; a++) for (int b = 0; b < 8; b++) {
    float th = 2. * PI * (float(a) + .5) / 8., c = 1. - 2. * (float(b) + .5) / 8., q = sqrt(1. - c * c);
    vec3 d = vec3(cos(th) * q, c, sin(th) * q);
    float g = hit(o, d, RG), L = g > 0. ? g : hit(o, d, RT), dt = L / 20.;
    vec3 T = vec3(1.);
    for (int i = 0; i < 20; i++) {
      vec3 p = o + d * (float(i) + .5) * dt; float pr = length(p), m = dot(p, s) / pr;
      vec3 de = dens(max(pr - RG, 0.)), e = ext(de), sc = bR * de.x + bM * de.y, st = exp(-e * dt);
      vec3 f = (1. - st) / max(e, vec3(1e-7));
      L2 += T * sc * f * fromTable(uT, pr, m) * overHorizon(pr, m) / (4. * PI);
      F += T * sc * f; T *= st;
    }
    if (g > 0.) { vec3 n = normalize(o + d * g); float m = dot(n, s); L2 += T * fromTable(uT, RG, m) * max(m, 0.) * .3 / PI; }
  }
  L2 /= 64.; F /= 64.;
  gl_FragColor = vec4(L2 / (1. - F), 1.);
}`

const SKY = /* glsl */ `${AIR}
uniform sampler2D uT, uM; uniform vec3 uSun; uniform float uAlt;
void main() {
  float az = pow((vUv.x - .004) / .992, 2.) * PI, y = vUv.y * 2. - 1., l = sign(y) * y * y * PI * .5;
  vec3 d = vec3(cos(az) * cos(l), sin(l), sin(az) * cos(l));
  vec3 s = vec3(sqrt(max(1. - uSun.y * uSun.y, 0.)), uSun.y, 0.), o = vec3(0., RG + max(uAlt, .01), 0.);
  float g = hit(o, d, RG), L = g > 0. ? g : hit(o, d, RT), mu = dot(d, s);
  float pr_ = 3. / (16. * PI) * (1. + mu * mu), gM = .8;
  float pm = 3. / (8. * PI) * (1. - gM * gM) * (1. + mu * mu) / ((2. + gM * gM) * pow(1. + gM * gM - 2. * gM * mu, 1.5));
  vec3 T = vec3(1.), acc = vec3(0.); float t0 = 0.;
  for (int i = 0; i < 40; i++) {
    float t1 = L * pow((float(i) + 1.) / 40., 1.8), dt = t1 - t0; vec3 p = o + d * (t0 + t1) * .5; t0 = t1;
    float r = length(p), m = dot(p, s) / r; vec3 de = dens(max(r - RG, 0.)), e = ext(de), st = exp(-e * dt);
    vec3 direct = fromTable(uT, r, m) * overHorizon(r, m) * (bR * de.x * pr_ + bM * de.y * pm);
    vec3 S = direct + fromTable(uM, r, m) * (bR * de.x + bM * de.y);
    acc += T * S * (1. - st) / max(e, vec3(1e-7)); T *= st;
  }
  gl_FragColor = vec4(acc * ${SUN.toFixed(1)}, 1.);
}`

// Tiling noise: r smooth fbm, g cellular fbm, b fine fbm, a a second smooth field.
const NOISE = /* glsl */ `
vec2 h2(vec2 p, float n) { p = mod(p, n); return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float gn(vec2 p, float n) { vec2 i = floor(p), f = fract(p), w = f * f * f * (f * (f * 6. - 15.) + 10.);
  #define G(o) dot(h2(i + o, n) * 2. - 1., f - o)
  return mix(mix(G(vec2(0, 0)), G(vec2(1, 0)), w.x), mix(G(vec2(0, 1)), G(vec2(1, 1)), w.x), w.y); }
float wn(vec2 p, float n) { vec2 i = floor(p), f = fract(p); float d = 1.; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
  vec2 o = vec2(x, y); d = min(d, length(o + h2(i + o, n) - f)); } return d; }
void main() {
  float a = 0., b = 0., c = 0., e = 0., w = .5, n = 4.;
  for (int i = 0; i < 6; i++) { a += w * gn(vUv * n, n); e += w * gn(vUv * n + 17.3, n); if (i < 4) b += w * (1. - wn(vUv * n * 1.5, n * 1.5)); w *= .5; n *= 2.; }
  w = .5; n = 32.; for (int i = 0; i < 4; i++) { c += w * gn(vUv * n, n); w *= .5; n *= 2.; }
  gl_FragColor = vec4(a * .8 + .5, b, c * .8 + .5, e * .8 + .5);
}`

const DOME = /* glsl */ `${BASE_GLSL}
varying vec3 vDir;
uniform vec3 uMoonDir, uDisc; uniform float uStars, uCloud, uCloudH, uMoon, uCirrus; uniform mat3 uSidereal;
float cloudAt(vec2 p, float cover) {
  float n = texture(uNoise, p).r * .75 + texture(uNoise, p * 2.7 + .31).g * .35 + texture(uNoise, p * 9.1).b * .12;
  return smoothstep(1. - cover, 1.28 - cover * .6, n);
}
void main() {
  vec3 v = normalize(vDir), c = skyLut(v) + uAmbient * .35 * (1. - .5 * max(v.y, 0.));
  // the galaxy, in its true place
  if (uStars > 0.) {
    vec3 q = uSidereal * v;
    const vec3 gp = vec3(-.8677, -.1981, .4560), gc = vec3(-.0549, -.8734, -.4838);
    float b = asin(dot(q, gp)), l = dot(q, gc);
    vec2 w = vec2(atan(dot(q, cross(gp, gc)), l) * .5, b);
    float dust = texture(uNoise, w * .9).r * .6 + texture(uNoise, w * 3.1).g * .5;
    float band = exp(-pow(b / (.16 + .1 * max(l, 0.)), 2.)) * (.45 + .9 * max(l, 0.)) * smoothstep(.25, .95, dust + .25);
    band *= 1. - .75 * exp(-pow((b - .02) / .045, 2.)) * smoothstep(.35, .7, dust);
    c += vec3(.72, .78, 1.) * band * .0062 * uStars * smoothstep(-.02, .25, v.y);
  }
  float mu = dot(v, uSunDir);
  c += uDisc * smoothstep(.99996, .99998, mu);
  float mm = dot(v, uMoonDir);
  if (uMoon > 0. && mm > .9999) {
    vec3 x = normalize(cross(uMoonDir, vec3(0., 1., 0.))), y = cross(x, uMoonDir);
    vec2 m = vec2(dot(v, x), dot(v, y)) / .0075; float r2 = dot(m, m);
    if (r2 < 1.) { vec3 n = x * m.x + y * m.y - uMoonDir * sqrt(1. - r2);
      float seas = .65 + .5 * texture(uNoise, m * .12 + .2).r; c += vec3(1., .96, .88) * uMoon * max(dot(n, uSunDir), 0.) * seas; }
  }
  if (v.y > .012) {
    if (uCirrus > 0.) {
      vec2 p = (uCam.xz + v.xz * (12500. - uCam.y) / v.y) * vec2(1. / 52000., 1. / 21000.) + uTime * 1.5e-4;
      float d = smoothstep(.45, .95, texture(uNoise, p).r * .7 + texture(uNoise, p * vec2(2.3, 5.)).a * .5) * uCirrus;
      c = mix(c, uSunE * (.10 + .5 * hg(mu, .7)) + skyLut(vec3(v.x, .5, v.z)) * .8 + uAmbient, d * .55 * smoothstep(.02, .2, v.y));
    }
    if (uCloud > 0. && uCloudH > uCam.y) {
      vec2 p = (uCam.xz + v.xz * (uCloudH - uCam.y) / v.y) / 24000. + uTime * uWind.xy * 2.5e-4;
      float d = cloudAt(p, uCloud);
      if (d > .003) {
        vec2 s = uSunDir.xz / max(uSunDir.y, .18) * .012;
        float od = cloudAt(p + s, uCloud) + cloudAt(p + s * 2.4, uCloud) * .7;
        vec3 lit = uSunE * (exp(-od * 1.9) * (.16 + .9 * hg(mu, .6)) + .035) + skyLut(vec3(v.x, .6, v.z)) * .55 + uAmbient * 1.2;
        float far = (uCloudH - uCam.y) / v.y;
        c = mix(c, mix(lit, skyLut(v), 1. - exp(-far / 60000.)), d * .93 * smoothstep(.012, .07, v.y));
      }
    }
  }
  gl_FragColor = vec4(c, 1.);
}`

/** Sun and moon from the date, after the low-precision almanac formulas. Time is UTC in ms. */
export function ephemeris(ms: number, lat: number, lon: number) {
  const D = Math.PI / 180, n = ms / 86400000 + 2440587.5 - 2451545
  const gmst = (280.46061837 + 360.98564736629 * n) % 360
  const lst = (gmst + lon) * D, phi = lat * D, eps = (23.439 - 4e-7 * n) * D
  const toWorld = (ra: number, de: number, out: THREE.Vector3) => {
    const H = lst - ra
    const alt = Math.asin(Math.sin(phi) * Math.sin(de) + Math.cos(phi) * Math.cos(de) * Math.cos(H))
    const az = Math.atan2(-Math.cos(de) * Math.sin(H), Math.sin(de) * Math.cos(phi) - Math.cos(de) * Math.cos(H) * Math.sin(phi))
    return out.set(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt)) // +x east, -z north
  }
  const g = (357.528 + 0.9856003 * n) * D, q = 280.46 + 0.9856474 * n
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D
  const sun = toWorld(Math.atan2(Math.cos(eps) * Math.sin(L), Math.cos(L)), Math.asin(Math.sin(eps) * Math.sin(L)), new THREE.Vector3())
  const l0 = 218.316 + 13.176396 * n, mm = (134.963 + 13.064993 * n) * D, f = (93.272 + 13.22935 * n) * D
  const ml = (l0 + 6.289 * Math.sin(mm)) * D, mb = 5.128 * Math.sin(f) * D
  const md = Math.asin(Math.sin(mb) * Math.cos(eps) + Math.cos(mb) * Math.sin(eps) * Math.sin(ml))
  const mr = Math.atan2(Math.sin(ml) * Math.cos(eps) - Math.tan(mb) * Math.sin(eps), Math.cos(ml))
  const moon = toWorld(mr, md, new THREE.Vector3())
  // rotation from the world to equatorial coordinates, for the stars
  const ex = new THREE.Vector3(-Math.sin(lst), Math.cos(lst), 0)
  const up = new THREE.Vector3(Math.cos(phi) * Math.cos(lst), Math.cos(phi) * Math.sin(lst), Math.sin(phi))
  const north = new THREE.Vector3().crossVectors(up, ex)
  const m = new THREE.Matrix3().set(ex.x, up.x, -north.x, ex.y, up.y, -north.y, ex.z, up.z, -north.z)
  return { sun, moon, toEquatorial: m, phase: (1 - sun.dot(moon)) / 2 }
}

export interface SkyLook { cloud: number; cloudHeight: number; cirrus: number; night: THREE.ColorRepresentation; nightLevel: number }

export class Atmosphere {
  dome: THREE.Mesh
  stars: THREE.Points
  env!: THREE.Texture
  look: SkyLook = { cloud: 0.35, cloudHeight: 7600, cirrus: 0.4, night: '#1b2740', nightLevel: 0.03 }
  sunLevel = 1
  private transmit = target(256, 64)
  private multi = target(32, 32)
  private lut = target(128, 192)
  private sky: Pass
  private pmrem: THREE.PMREMGenerator
  private envRT: THREE.WebGLRenderTarget | null = null
  private envScene = new THREE.Scene()
  private last = new THREE.Vector4(9, 9, 9, 9)
  private envLast = new THREE.Vector3(9, 9, 9)
  private envCloud=-1
  private uD = {
    uMoonDir: { value: new THREE.Vector3(0, -1, 0) }, uDisc: { value: new THREE.Color() }, uStars: { value: 0 },
    uCloud: { value: 0 }, uCloudH: { value: 7000 }, uMoon: { value: 0 }, uCirrus: { value: 0 },
    uSidereal: { value: new THREE.Matrix3() },
  }

  constructor(private r: THREE.WebGLRenderer) {
    new Pass(TRANSMIT, {}).render(r, this.transmit)
    new Pass(MULTI, { uT: { value: this.transmit.texture } }).render(r, this.multi)
    this.sky = new Pass(SKY, { uT: { value: this.transmit.texture }, uM: { value: this.multi.texture }, uSun: U.uSunDir, uAlt: { value: 1 } })
    U.uSkyLut.value = this.lut.texture
    const noise = target(512, 512, { type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping })
    new Pass(NOISE, {}).render(r, noise)
    U.uNoise.value = noise.texture

    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...U, ...this.uD }, depthWrite: false,
      vertexShader: /* glsl */ `varying vec3 vDir;
        void main() {
          vec3 d = vec3((position.x + projectionMatrix[2][0]) / projectionMatrix[0][0], (position.y + projectionMatrix[2][1]) / projectionMatrix[1][1], -1.);
          vDir = transpose(mat3(viewMatrix)) * d;
          #ifdef USE_REVERSED_DEPTH_BUFFER
            gl_Position = vec4(position.xy, 0., 1.);
          #else
            gl_Position = vec4(position.xy, 1., 1.);
          #endif
        }`,
      fragmentShader: DOME,
    })
    this.dome = new THREE.Mesh(g, mat)
    this.dome.frustumCulled = false
    this.dome.renderOrder = 900

    this.pmrem = new THREE.PMREMGenerator(r)
    // the ground half of the environment, a rough bounce colour
    const ball = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, uniforms: { ...U, uGround: { value: new THREE.Color(0.1, 0.1, 0.08) },uCloudAmount:{value:0} },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */ `${BASE_GLSL} varying vec3 vP; uniform vec3 uGround;uniform float uCloudAmount;
        void main() { vec3 v = normalize(vP); vec3 s = skyLut(vec3(v.x, max(v.y, .02), v.z)) + uAmbient * .4;
          float clouds=texture(uNoise,v.xz/max(v.y,.12)*.39).r*.72+texture(uNoise,v.xz/max(v.y,.12)*1.21).g*.28;float cover=smoothstep(1.-uCloudAmount*.9,1.1-uCloudAmount*.7,clouds)*smoothstep(.01,.13,v.y);vec3 overcast=skyLut(vec3(0.,1.,0.))*.80+uSunE*.12+uAmbient;s=mix(s,overcast,cover*.80);
          vec3 g = uGround * (uSunE * max(uSunDir.y, 0.) / 3.14159 + skyLut(vec3(0., 1., 0.)) + uAmbient * .5);
          gl_FragColor = vec4(mix(g, s, smoothstep(-.08, .06, v.y)), 1.); }`,
    }))
    this.envScene.add(ball)
    this.stars = new THREE.Points(new THREE.BufferGeometry(), starMaterial(this.uD))
    this.stars.frustumCulled = false
    this.stars.renderOrder = 901
  }

  set ground(c: THREE.Color) { ((this.envScene.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uGround.value.copy(c); this.envLast.set(9, 9, 9) }

  async loadStars(url: string) {
    const a = new Float32Array(await (await fetch(url)).arrayBuffer())
    const n = a.length / 5, pos = new Float32Array(n * 3), inf = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) { pos.set(a.subarray(i * 5, i * 5 + 3), i * 3); inf[i * 2] = a[i * 5 + 3]; inf[i * 2 + 1] = a[i * 5 + 4] }
    this.stars.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    this.stars.geometry.setAttribute('info', new THREE.BufferAttribute(inf, 2))
  }

  /** Colour of sunlight that has crossed the air to height h (metres). */
  sunlight(sinAlt: number, h: number, out: THREE.Color) {
    const RG = 6360, r0 = RG + Math.max(h, 10) / 1000, dx = Math.sqrt(1 - sinAlt * sinAlt)
    const b = r0 * sinAlt, L = -b + Math.sqrt(Math.max(b * b - r0 * r0 + 6460 * 6460, 0)), n = 60
    let R = 0, M = 0, O = 0
    for (let i = 0; i < n; i++) {
      const t = L * ((i + 0.5) / n) ** 2, dt = L * (2 * i + 1) / (n * n), y = r0 + sinAlt * t, x = dx * t
      const a = Math.max(Math.hypot(x, y) - RG, 0)
      R += Math.exp(-a / 8) * dt; M += Math.exp(-a / 1.2) * 1.3 * dt; O += Math.max(0, 1 - Math.abs(a - 25) / 15) * dt
    }
    const horizon = -Math.sqrt(1 - (RG / r0) ** 2), up = THREE.MathUtils.smoothstep(sinAlt, horizon - 0.006, horizon + 0.006)
    const e = (br: number, bo: number) => Math.exp(-(br * R + 4.44e-3 * M + bo * O)) * up * SUN
    return out.setRGB(e(5.802e-3, 0.65e-3), e(13.558e-3, 1.881e-3), e(33.1e-3, 0.085e-3))
  }

  /** Point the sky at a real date and place. Returns true when the light changed. */
  update(ms: number, lat: number, lon: number, light: THREE.Light, alt: number) {
    const e = ephemeris(ms, lat, lon), d = this.uD
    d.uMoonDir.value.copy(e.moon)
    d.uSidereal.value.copy(e.toEquatorial)
    const night = THREE.MathUtils.smoothstep(-e.sun.y, 0.02, 0.2)
    d.uStars.value = night
    d.uCloud.value = this.look.cloud; d.uCloudH.value = this.look.cloudHeight; d.uCirrus.value = this.look.cirrus
    d.uMoon.value = 0.9 * (0.25 + 0.75 * night)
    U.uSunDir.value.copy(e.sun)
    this.sunlight(e.sun.y, alt, U.uSunE.value).multiplyScalar(this.sunLevel)
    d.uDisc.value.copy(U.uSunE.value).multiplyScalar(90)
    U.uAmbient.value.set(this.look.night).multiplyScalar(this.look.nightLevel * night)
    this.sky.u.uAlt.value = alt / 1000
    const moved = Math.abs(this.last.x - e.sun.x) + Math.abs(this.last.y - e.sun.y) + Math.abs(this.last.w - alt / 40000) > 0.0012
    if (moved) {
      this.last.set(e.sun.x, e.sun.y, e.sun.z, alt / 40000)
      this.sky.render(this.r, this.lut)
    }
    // the moon takes over the shadow-casting light when the sun is well down
    const sunUp = e.sun.y > -0.03
    if (!sunUp) {
      const k = Math.max(e.moon.y, 0) > 0.02 ? 0.06 * e.phase * e.phase : 0
      U.uSunE.value.setRGB(0.62 * k, 0.75 * k, k)
      U.uSunDir.value.copy(e.moon)
    }
    light.position.copy(U.uSunDir.value)
    light.color.copy(U.uSunE.value)
    light.intensity = 1
    if (this.envLast.distanceToSquared(e.sun) > 0.00016||Math.abs(this.envCloud-this.look.cloud)>.12) {
      this.envCloud=this.look.cloud;((this.envScene.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uCloudAmount.value=this.look.cloud
      this.envLast.copy(e.sun)
      const old = this.envRT
      const keep = U.uSunDir.value.clone()
      U.uSunDir.value.copy(e.sun)
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 1, 100)
      U.uSunDir.value.copy(keep)
      this.env = this.envRT.texture
      old?.dispose()
    }
    // the sky picture is always laid out around the real sun
    if (!sunUp) U.uSunDir.value.copy(e.sun)
    return moved
  }
}

function starMaterial(d: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    uniforms: { uSidereal: d.uSidereal, uStars: d.uStars, uTime: U.uTime, uPx: { value: 1 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `attribute vec2 info; uniform mat3 uSidereal; uniform float uStars, uTime, uPx; varying vec3 vC;
      void main() {
        vec3 w = transpose(uSidereal) * position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * w, 1.);
        #ifdef USE_REVERSED_DEPTH_BUFFER
          gl_Position = vec4(p.xy, 0., p.w);
        #else
          gl_Position = vec4(p.xy, p.w, p.w);
        #endif
        if (w.y < -.02 || uStars <= 0.) gl_Position = vec4(2., 2., 2., 1.);
        float f = pow(10., -.4 * (info.x - 1.5));
        float tw = 1. + .35 * sin(uTime * (3. + fract(info.y * 91.7 + position.x * 53.) * 5.) + position.y * 900.) * (1. - smoothstep(.0, .6, w.y));
        gl_PointSize = uPx * clamp(1.5 + 1.1 * sqrt(f), 1.5, 5.);
        float b = clamp(info.y, -.3, 1.8);
        vec3 tint = b < .4 ? mix(vec3(.66, .77, 1.), vec3(1.), (b + .3) / .7) : mix(vec3(1.), vec3(1., .72, .46), (b - .4) / 1.4);
        vC = tint * min(f, 9.) * tw * uStars * .22 * smoothstep(-.02, .12, w.y);
      }`,
    fragmentShader: 'varying vec3 vC; void main(){ vec2 q = gl_PointCoord * 2. - 1.; float a = max(1. - dot(q, q), 0.); gl_FragColor = vec4(vC * a * a, 1.); }',
  })
}
