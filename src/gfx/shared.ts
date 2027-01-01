import * as THREE from 'three'

/** Uniforms every material reads. One object, updated once a frame. */
const tex = (r: number, g: number, b: number, a = 255) => {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1)
  t.needsUpdate = true
  return t
}
const u = <T>(value: T) => ({ value })

export const U = {
  uTime: u(0),
  uCam: u(new THREE.Vector3()),
  uSunDir: u(new THREE.Vector3(0, 1, 0)),
  /** Sunlight (or moonlight) at the camera after crossing the atmosphere. */
  uSunE: u(new THREE.Color(1, 1, 1)),
  uAmbient: u(new THREE.Color(0, 0, 0)),
  uSkyLut: u<THREE.Texture>(tex(0, 0, 0)),
  uNoise: u<THREE.Texture>(tex(128, 128, 128)),
  /** Local haze: density per metre at the base, scale height, base height, forward scattering. */
  uHaze: u(new THREE.Vector4(0, 500, 0, 0.55)),
  uHazeCol: u(new THREE.Color(1, 1, 1)),
  /** Side lengths of the near, mid and far squares. */
  uMap: u(new THREE.Vector3(6144, 46080, 163840)),
  /** Mountain shadows: the near square in the left half, the middle square in the right half. */
  uSunMap: u<THREE.Texture>(tex(255, 255, 255)),
  /** Light from lamps, gathered into one top-down picture. xy centre, z size, w strength. */
  uLamp: u<THREE.Texture>(tex(0, 0, 0, 0)),
  uLampRect: u(new THREE.Vector4(0, 0, 1, 0)),
  /** The bell: where it rang and how far the wave has travelled. */
  uBell: u(new THREE.Vector4(0, 0, 0, -1)),
  uBellCol: u(new THREE.Color(1, 0.85, 0.55)),
  /** xy direction, z strength, w gust. */
  uWind: u(new THREE.Vector4(1, 0, 0.3, 0)),
  uSnow: u(0),
  uWetness: u(0),
}

export const BASE_GLSL = /* glsl */ `
uniform float uTime, uSnow, uWetness;
uniform vec3 uCam, uSunDir, uSunE, uAmbient, uHazeCol, uMap, uBellCol;
uniform vec4 uHaze, uLampRect, uBell, uWind;
uniform sampler2D uSkyLut, uNoise, uSunMap, uLamp;

vec3 skyLut(vec3 v) {
  float l = asin(clamp(v.y, -1., 1.));
  vec2 a = normalize(v.xz + vec2(1e-6, 0.)), s = normalize(uSunDir.xz + vec2(1e-6, 0.));
  float az = acos(clamp(dot(a, s), -1., 1.)) / 3.14159265;
  return texture(uSkyLut, vec2(sqrt(az) * .992 + .004, .5 + .5 * sign(l) * sqrt(abs(l) / 1.5707963))).rgb;
}
float meanExp(float a, float b, float H) {
  float d = (b - a) / H, e = exp(-max(a, -2. * H) / H);
  return abs(d) < 1e-3 ? e : e * (1. - exp(-clamp(d, -8., 40.))) / d;
}
float hg(float mu, float g) { float g2 = g * g; return (1. - g2) / (12.566 * pow(max(1. + g2 - 2. * g * mu, 1e-4), 1.5)); }

/** Aerial perspective: distance turns things the colour of the sky behind them. */
vec3 airOver(vec3 col, vec3 p) {
  vec3 d = p - uCam; float L = length(d); vec3 v = d / max(L, 1e-3);
  float r = meanExp(uCam.y, p.y, 8000.), m = meanExp(uCam.y, p.y, 1200.);
  vec3 tauR = L * (vec3(5.8e-6, 13.6e-6, 33.1e-6) * r + 4.4e-6 * m);
  float tauH = L * uHaze.x * meanExp(uCam.y - uHaze.z, p.y - uHaze.z, uHaze.y);
  vec3 T = exp(-tauR - tauH);
  vec3 sky = skyLut(normalize(vec3(v.x, max(v.y, .03), v.z)));
  float mu = dot(v, uSunDir);
  vec3 haze = uHazeCol * (uSunE * (.6 * hg(mu, uHaze.w) + .02) + sky * .55 + uAmbient * .3);
  vec3 src = (sky * tauR + haze * tauH) / max(tauR + tauH, vec3(1e-6));
  return col * T + src * (1. - T);
}

/** Is this point in the shadow of a mountain? */
float terrainSun(vec3 p) {
  float m = max(abs(p.x), abs(p.z));
  vec2 a = clamp(p.xz / uMap.x + .5, .002, .998), b = clamp(p.xz / uMap.y + .5, .002, .998);
  float near = textureLod(uSunMap, vec2(a.x * .5, a.y), 0.).r, mid = textureLod(uSunMap, vec2(b.x * .5 + .5, b.y), 0.).r;
  float s = mix(near, mid, smoothstep(uMap.x * .44, uMap.x * .49, m));
  return mix(s, 1., smoothstep(uMap.y * .45, uMap.y * .5, m));
}

/** Hundreds of small flames, stored as one blurred picture. Its slope says where the light comes from. */
vec3 lampLight(vec3 p, vec3 n) {
  if (uLampRect.w <= 0.) return vec3(0.);
  vec2 q = (p.xz - uLampRect.xy) / uLampRect.z + .5;
  if (q.x <= 0. || q.y <= 0. || q.x >= 1. || q.y >= 1.) return vec3(0.);
  vec4 c = texture(uLamp, q);
  float lum = dot(c.rgb, vec3(.3333));
  if (lum < 1e-4) return vec3(0.);
  float e = 1.6 / uLampRect.z;
  float gx = dot(texture(uLamp, q + vec2(e, 0.)).rgb - texture(uLamp, q - vec2(e, 0.)).rgb, vec3(.3333));
  float gz = dot(texture(uLamp, q + vec2(0., e)).rgb - texture(uLamp, q - vec2(0., e)).rgb, vec3(.3333));
  float hy = c.a / lum;                       // mean height of the lamps that light this spot
  vec3 dir = vec3(gx, 0., gz) / lum;
  dir = normalize(vec3(dir.x, clamp((hy - p.y) * .35, -.8, .8) + .25, dir.z) + n * .15);
  float up = exp(-pow((p.y - hy) / 5.5, 2.));
  return c.rgb * uLampRect.w * up * (max(dot(n, dir), 0.) * .8 + .2);
}

/** The bell wave: a thin bright front with a fading wake. */
float bellWave(vec3 p) {
  if (uBell.w < 0.) return 0.;
  float d = distance(p, uBell.xyz) + (texture(uNoise, p.xz * .02).r - .5) * 6.;
  float front = exp(-pow((d - uBell.w) / (1.2 + uBell.w * .015), 2.));
  float wake = smoothstep(uBell.w - 26., uBell.w, d) * step(d, uBell.w) * .16;
  return (front + wake) * exp(-uBell.w / 110.);
}
`

let patchId = 0
export interface PatchOptions {
  /** GLSL placed before main() in the vertex and fragment stage. */
  vertexHead?: string
  fragmentHead?: string
  /** Runs after `transformed` is set, before instancing. */
  vertexMain?: string
  /** Runs after the normal is known. May change diffuseColor, normal, roughnessFactor, metalnessFactor. */
  surface?: string
  /** Runs last on the lit colour `c`. */
  finish?: string
  uniforms?: Record<string, THREE.IUniform>
  defines?: Record<string, string | number>
}

/** Give a standard material the game's air, mountain shadows, lamp light and bell wave. */
export function patch<T extends THREE.Material>(mat: T, o: PatchOptions = {}): T {
  const id = `p${patchId++}`
  if (o.defines) mat.defines = { ...mat.defines, ...o.defines }
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, o.uniforms)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW;\n${BASE_GLSL}\n${o.vertexHead ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vertexMain ?? ''}`)
      .replace('#include <fog_vertex>', /* glsl */ `
        vec4 wp_ = vec4(transformed, 1.);
        #ifdef USE_BATCHING
          wp_ = batchingMatrix * wp_;
        #endif
        #ifdef USE_INSTANCING
          wp_ = instanceMatrix * wp_;
        #endif
        vW = (modelMatrix * wp_).xyz;`)
    const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
      'getSunLightInfo( sunLight, directLight );',
      'getSunLightInfo( sunLight, directLight );\n directLight.color *= terrainSun(vW);')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW;\n${BASE_GLSL}\n${o.fragmentHead ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.surface ?? ''}`)
      .replace('#include <lights_fragment_begin>', lights)
      .replace('#include <opaque_fragment>', /* glsl */ `
        vec3 wn_ = transformNormalByInverseViewMatrix(normal, viewMatrix);
        outgoingLight += diffuseColor.rgb * (lampLight(vW, wn_) + uAmbient * (.6 + .4 * wn_.y));
        outgoingLight += uBellCol * bellWave(vW) * (.25 + diffuseColor.rgb);
        #include <opaque_fragment>`)
      .replace('#include <fog_fragment>', /* glsl */ `
        { vec3 c = gl_FragColor.rgb; ${o.finish ?? ''} gl_FragColor.rgb = airOver(c, vW); }`)
  }
  mat.customProgramCacheKey = () => id
  return mat
}

/** Standard physically based material with the game's shared lighting. */
export function pbr(p: THREE.MeshStandardMaterialParameters, o: PatchOptions = {}) {
  return patch(new THREE.MeshStandardMaterial(p), o)
}

const tri = new THREE.BufferGeometry()
tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

/** One full-screen shader. */
export class Pass {
  mat: THREE.ShaderMaterial
  private scene = new THREE.Scene()
  constructor(frag: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, string | number> = {}) {
    this.mat = new THREE.ShaderMaterial({
      uniforms, defines, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 vUv;\n${frag}`,
    })
    const m = new THREE.Mesh(tri, this.mat)
    m.frustumCulled = false
    this.scene.add(m)
  }
  get u() { return this.mat.uniforms }
  render(r: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget | null, layer = 0) {
    const old = r.getRenderTarget(), auto = r.autoClear
    r.autoClear = false
    r.setRenderTarget(to, layer)
    r.render(this.scene, flat)
    r.setRenderTarget(old)
    r.autoClear = auto
  }
}

export function target(w: number, h: number, o: THREE.RenderTargetOptions = {}) {
  return new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o,
  })
}
