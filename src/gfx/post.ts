import * as THREE from 'three'
import { BASE_GLSL, Pass, U, target } from './shared'

/** How a chapter is graded. Slope, power and offset act on the film curve, per channel. */
export interface Grade {
  exposure: number
  slope: [number, number, number]
  power: [number, number, number]
  offset: [number, number, number]
  sat: number
  bloom: number
  vignette: number
  /** Limits for the eye's adjustment to dark and light. */
  adapt: [number, number]
}
export const GRADE: Grade = { exposure: 1.08, slope: [1.03, 1.02, 1.01], power: [1.16, 1.16, 1.16], offset: [0, 0, 0], sat: 1.04, bloom: 0.025, vignette: 0.12, adapt: [0.16, 4.5] }

const VIEW = /* glsl */ `
uniform highp sampler2D uDepth; uniform vec4 uP; uniform vec2 uZ;
float dist(float d) {
#ifdef REV
  return uZ.y / (d + uZ.x);
#else
  return uZ.y / (d * 2. - 1. + uZ.x);
#endif
}
vec3 viewAt(vec2 uv, float z) { return vec3((uv * 2. - 1. + uP.zw) / uP.xy * z, -z); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
`

/** Contact shadows in creases and corners, half size. Second channel keeps the distance for upscaling. */
const AO = /* glsl */ `${VIEW}
uniform vec2 uPx; uniform float uFrame;
void main() {
  float z = dist(texture(uDepth, vUv).r);
  if (z > 90.) { gl_FragColor = vec4(1., z, 0., 1.); return; }
  vec3 P = viewAt(vUv, z);
  vec2 ex = vec2(uPx.x, 0.), ey = vec2(0., uPx.y);
  vec3 r = viewAt(vUv + ex, dist(texture(uDepth, vUv + ex).r)), l = viewAt(vUv - ex, dist(texture(uDepth, vUv - ex).r));
  vec3 t = viewAt(vUv + ey, dist(texture(uDepth, vUv + ey).r)), b = viewAt(vUv - ey, dist(texture(uDepth, vUv - ey).r));
  vec3 N = normalize(cross(abs(r.z - P.z) < abs(P.z - l.z) ? r - P : P - l, abs(t.z - P.z) < abs(P.z - b.z) ? t - P : P - b));
  float R = .9 + z * .02, a = 0., turn = 6.2831853 * ign(gl_FragCoord.xy + 5.588238 * mod(uFrame, 32.));
  float px = min(R * uP.y / z * .5, .16);
  for (int i = 0; i < 9; i++) {
    float k = (float(i) + .5) / 9.; float w = turn + float(i) * 2.39996;
    vec2 q = vUv + vec2(cos(w) * uP.x / uP.y, sin(w)) * px * k;
    vec3 v = viewAt(q, dist(textureLod(uDepth, q, 0.).r)) - P; float vv = dot(v, v), vn = dot(v, N), f = max(1. - vv / (R * R), 0.);
    a += f * f * max(vn - .012 * z * .2 - .015, 0.) / sqrt(vv + 1e-4);
  }
  a = clamp(1. - a / 9. * 3.4, 0., 1.);
  gl_FragColor = vec4(mix(a, 1., smoothstep(50., 90., z)), z, 0., 1.);
}`

/** Drifting mist, dust and blown snow: light gathered along the view ray, half size. */
const FOG = /* glsl */ `${BASE_GLSL}${VIEW}
uniform mat4 uCamW; uniform vec4 uMist, uMist2; uniform vec3 uMistCol; uniform float uFrame;
void main() {
  float z = dist(texture(uDepth, vUv).r); vec3 vv = viewAt(vUv, 1.); float L = length(vv);
  vec3 v = mat3(uCamW) * vv / L; float far = min(z * L, uMist2.x), mu = dot(v, uSunDir);
  vec3 sum = vec3(0.), sky = skyLut(vec3(0., 1., 0.)) * .5 + uAmbient; float T = 1.;
  float j = ign(gl_FragCoord.xy + 5.588238 * mod(uFrame, 32.)), ph = hg(mu, uMist2.w) * .8 + .03, prev = 0.;
  vec2 wind = uWind.xy * uTime * uMist2.y;
  const int N = 18;
  for (int i = 0; i < N; i++) {
    float k = (float(i) + j) / float(N), t = far * k * k; vec3 p = uCam + v * t; float dt = t - prev; prev = t;
    float h = (p.y - uMist.z) / uMist.y;
    if (h > 5. || h < -5.) continue;
    float n = textureLod(uNoise, p.xz * uMist.w - wind * uMist.w + p.y * uMist.w * .7, 0.).r * .65 + textureLod(uNoise, p.xz * uMist.w * 3.7 - wind * uMist.w * 4.6 + p.y * uMist.w * 2., 0.).r * .35;
    float d = uMist.x * exp(-max(h, 0.)) * smoothstep(uMist2.z, uMist2.z + .3, n);
    vec3 li = uMistCol * (uSunE * ph * terrainSun(p) + sky * .32) + uBellCol * bellWave(p) * .5;
    if (uLampRect.w > 0.) { vec2 q = (p.xz - uLampRect.xy) / uLampRect.z + .5; vec4 c = textureLod(uLamp, q, 0.); float lum = dot(c.rgb, vec3(.333)); if (lum > 1e-4) li += c.rgb * uLampRect.w * exp(-pow((p.y - c.a / lum) / 5., 2.)) * .12; }
    float s = exp(-d * dt); sum += T * (1. - s) * li; T *= s;
  }
  gl_FragColor = vec4(sum, T);
}`

const COMBINE = /* glsl */ `${VIEW}
uniform sampler2D uHdr, uAo, uFog; uniform vec2 uHalf; uniform float uFogOn, uAoK;
void main() {
  vec4 c = texture(uHdr, vUv); float z = dist(texture(uDepth, vUv).r);
  vec2 f = vUv * uHalf - .5, i = floor(f); f -= i;
  float ao = 0., W = 1e-5; vec4 fog = vec4(0.);
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1), q = clamp(ivec2(i) + o, ivec2(0), ivec2(uHalf) - 1); vec2 b = mix(1. - f, f, vec2(o));
    vec2 a = texelFetch(uAo, q, 0).rg; float w = (b.x * b.y + .02) / (abs(a.g - z) / z * 12. + .04);
    ao += a.r * w; if (uFogOn > 0.) fog += texelFetch(uFog, q, 0) * w; W += w;
  }
  c.rgb *= mix(1., ao / W, uAoK);
  if (uFogOn > 0.) { fog /= W; c.rgb = c.rgb * fog.a + fog.rgb; }
  gl_FragColor = vec4(min(c.rgb, vec3(600.)), c.a);
}`

/** Joins jittered frames into one steady, sharper picture. */
const TAA = /* glsl */ `${VIEW}
uniform sampler2D uCur, uHist; uniform vec2 uRes, uOut, uJ; uniform mat3 uRot; uniform mat4 uPrev; uniform vec3 uCamD, uBody; uniform float uReset;
vec3 enc(vec3 c) { c /= 1. + max(c.r, max(c.g, c.b)); return vec3(dot(c, vec3(.25, .5, .25)), c.r - c.b, c.g - (c.r + c.b) * .5); }
vec3 dec(vec3 y) { float t = y.x - y.z * .5; vec3 c = vec3(t + (y.y - 0.) * .5, y.z + t, 0.); c.b = c.r - y.y; c = max(c, 0.); return c / max(1. - max(c.r, max(c.g, c.b)), 2e-3); }
vec3 hist(vec2 uv) {
  vec2 s = uv * uOut, t = floor(s - .5) + .5, f = s - t;
  vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w12 = w1 + w2;
  vec2 a = (t - 1.) / uOut, b = (t + w2 / w12) / uOut, c = (t + 2.) / uOut;
  vec4 r = vec4(texture(uHist, vec2(b.x, a.y)).rgb, 1.) * w12.x * w0.y + vec4(texture(uHist, vec2(a.x, b.y)).rgb, 1.) * w0.x * w12.y
    + vec4(texture(uHist, b).rgb, 1.) * w12.x * w12.y + vec4(texture(uHist, vec2(c.x, b.y)).rgb, 1.) * w3.x * w12.y + vec4(texture(uHist, vec2(b.x, c.y)).rgb, 1.) * w12.x * w3.y;
  return max(r.rgb / r.a, 0.);
}
void main() {
  vec2 s = vUv * uRes + uJ; ivec2 c = ivec2(floor(s)), top = ivec2(uRes) - 1;
  vec3 m1 = vec3(0.), m2 = vec3(0.), sum = vec3(0.), lo = vec3(9.), hi = vec3(-9.); float W = 0., best = 0., mask = 1.; float dz = -1.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(c + ivec2(x, y), ivec2(0), top); vec4 t = texelFetch(uCur, q, 0); vec3 k = enc(t.rgb);
    vec2 d = vec2(c + ivec2(x, y)) + .5 - s; float w = exp(-dot(d, d) * 2.6);
    sum += k * w; W += w; best = max(best, w); m1 += k; m2 += k * k;
    if ((x == 0) == (y == 0)) {
      float e = texelFetch(uDepth, q, 0).r;
#ifndef REV
      e = 1. - e;
#endif
      if (e > dz) { dz = e; mask = t.a; }
    }
  }
  vec3 now = sum / W;
#ifndef REV
  dz = 1. - dz;
#endif
  float z = dist(dz); vec3 p = uRot * (vec3((vUv * 2. - 1.) / uP.xy, -1.) * z);
  vec3 q = p; if (z < 190000.) q += uCamD - uBody * smoothstep(.75, .55, mask);
  vec4 pc = uPrev * vec4(q, 1.); vec2 pu = pc.xy / pc.w * .5 + .5;
  if (uReset > .5 || pu.x < 0. || pu.y < 0. || pu.x > 1. || pu.y > 1. || pc.w <= 0.) { gl_FragColor = vec4(dec(now), 1.); return; }
  vec3 mu = m1 / 9., sd = sqrt(max(m2 / 9. - mu * mu, 0.)); float speed = length((pu - vUv) * uOut);
  vec3 h = enc(hist(pu)), box = sd * mix(1.5, .9, smoothstep(0., 12., speed)) + 2e-4, d = h - mu, u3 = abs(d / box); float m = max(u3.x, max(u3.y, u3.z));
  if (m > 1.) h = mu + d / m;
  float a = mix(.025, .11, best * best); a = mix(a, max(a, .14), smoothstep(1., 24., speed)); a = mix(a, .3, smoothstep(.75, .55, mask) * .4);
  gl_FragColor = vec4(dec(mix(h, now, a)), 1.);
}`

const DOWN = /* glsl */ `uniform sampler2D uT; uniform vec2 uPx; uniform float uFirst;
vec3 s(float x, float y) { return min(texture(uT, vUv + vec2(x, y) * uPx).rgb, vec3(400.)); }
float k(vec3 c) { return uFirst > 0. ? 1. / (1. + dot(c, vec3(.2, .7, .1)) * .25) : 1.; }
void main() {
  vec3 a = (s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.)) * .25, e = s(0., 0.);
  vec3 b = (s(-2., -2.) + s(0., -2.) + s(-2., 0.) + e) * .25, c = (s(2., -2.) + s(0., -2.) + s(2., 0.) + e) * .25, d = (s(-2., 2.) + s(0., 2.) + s(-2., 0.) + e) * .25, f = (s(2., 2.) + s(0., 2.) + s(2., 0.) + e) * .25;
  float ka = k(a) * .5, kb = k(b) * .125, kc = k(c) * .125, kd = k(d) * .125, kf = k(f) * .125;
  gl_FragColor = vec4((a * ka + b * kb + c * kc + d * kd + f * kf) / (ka + kb + kc + kd + kf), 1.);
}`
const UP = /* glsl */ `uniform sampler2D uT, uBase; uniform vec2 uPx; uniform float uMix;
void main() {
  vec3 c = vec3(0.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(uT, vUv + vec2(x, y) * uPx).rgb * (2. - abs(float(x))) * (2. - abs(float(y)));
  gl_FragColor = vec4(mix(texture(uBase, vUv).rgb, c / 16., uMix), 1.);
}`
const EYE = /* glsl */ `uniform sampler2D uT, uOld; uniform vec2 uLim; uniform float uRate;
void main() {
  float s = 0., w = 0.;
  for (int y = 0; y < 5; y++) for (int x = 0; x < 7; x++) { vec2 q = (vec2(x, y) + .5) / vec2(7., 5.), d = q - vec2(.5, .45); float k = exp(-dot(d, d) * 5.); s += k * log2(max(dot(texture(uT, q).rgb, vec3(.2126, .7152, .0722)), 1e-5)); w += k; }
  float e = clamp(.16 / exp2(s / w), uLim.x, uLim.y), o = texture(uOld, vec2(.5)).r;
  gl_FragColor = vec4(o <= 0. || uRate >= 1. ? e : exp2(mix(log2(o), log2(e), uRate)));
}`

const FINAL = /* glsl */ `
uniform sampler2D uT, uBloom, uEye, uFocus; uniform vec3 uSlope, uPower, uOffset, uFade; uniform vec2 uPx; uniform float uExp, uSat, uB, uVig, uTime, uFadeK, uSharp, uAsp, uWarp, uCine, uFocusK, uGrey, uGrain, uACES, uMotion, uOptics;
vec3 agx(vec3 v) {
  v = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104) * v;
  v = clamp((log2(max(v, 1e-10)) + 12.47393) / 16.5, 0., 1.);
  vec3 x2 = v * v, x4 = x2 * x2;
  v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + .4298 * x2 + .1191 * v - .00232;
  v = pow(max(v * uSlope + uOffset, 0.), uPower);
  v = mix(vec3(dot(v, vec3(.2126, .7152, .0722))), v, uSat);
  v = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116) * v;
  return clamp(v, 0., 1.);
}
vec3 acesFitted(vec3 c) {
  c=max(c,vec3(0.));
  c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);
  c=pow(max(c*uSlope+uOffset,vec3(0.)),uPower);
  c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,uSat);
  return clamp(pow(max(c,vec3(0.)),vec3(1./2.2)),0.,1.);
}
void main() {
  vec2 uv = vUv, q = uv - .5;
  if (uWarp > 0.) uv = .5 + q * (1. - uWarp * .02 * dot(q, q));
  vec3 c = texture(uT, uv).rgb;
  // An opt-in lens model. Edge-only colour fringing and very short radial
  // exposure; deliberately leave the centre sharp for actual gameplay.
  if(uMotion>0.){vec2 d=q*uMotion*(.3+dot(q,q));c=c*.6+(texture(uT,uv-d).rgb+texture(uT,uv+d).rgb)*.2;}
  if(uOptics>0.){vec2 d=q*dot(q,q)*.0018*uOptics; c.r=mix(c.r,texture(uT,uv+d).r,.65);c.b=mix(c.b,texture(uT,uv-d).b,.65);}
  if (uFocusK > 0.) { vec4 f = texture(uFocus, uv); c = mix(c, f.rgb, f.a * uFocusK); }
  vec3 n = texture(uT, uv + vec2(0., uPx.y)).rgb, s = texture(uT, uv - vec2(0., uPx.y)).rgb, e = texture(uT, uv + vec2(uPx.x, 0.)).rgb, w = texture(uT, uv - vec2(uPx.x, 0.)).rgb;
  vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
  c = clamp(c + (c * 4. - n - s - e - w) * uSharp * lo / max(hi, 1e-4), lo * .7, hi * 1.3);
  c = mix(c, texture(uBloom, uv).rgb, uB);
  c *= uExp * texture(uEye, vec2(.5)).r;
  float r = dot(q * vec2(mix(1., uAsp, .5), 1.), q * vec2(mix(1., uAsp, .5), 1.));
  c *= 1. - uVig * smoothstep(.12, .85, r * 1.6);
  c = uACES > .5 ? acesFitted(c) : agx(c);
  c = mix(c, vec3(dot(c, vec3(.3, .6, .1))), uGrey);
  float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 91.7, vec2(12.9898, 78.233))) * 43758.5453) - .5;
  c += g * uGrain * (.55 + .65 * (1. - dot(c, vec3(.333))));
  if(uOptics>0.){float spot=exp(-dot(q-vec2(.37,.29),q-vec2(.37,.29))*1600.)+exp(-dot(q+vec2(.38,.32),q+vec2(.38,.32))*2400.);c=mix(c,c*.87,spot*.14*uOptics);}
  c = mix(c, uFade, uFadeK);
  if (uCine > 0. && abs(q.y) > .5 - uCine) c = vec3(0.);
  gl_FragColor = vec4(c, 1.);
}`

/** Soft background while someone speaks. */
const FOCUS = /* glsl */ `${VIEW} uniform sampler2D uT; uniform vec2 uPx; uniform vec4 uLens;
float coc(float z) {
  float f=uLens.x, N=max(.1,uLens.y), s=max(f+.01,uLens.z*1000.), d=max(f+.01,z*1000.);
  return clamp(f*f*abs(d-s)/(N*d*(s-f))*uLens.w,0.,13.);
}
void main() {
  float z0=dist(texture(uDepth,vUv).r), c0=coc(z0);
  vec4 s=vec4(texture(uT,vUv).rgb,1.)*.5;
  for(int i=0;i<24;i++) {
    float theta=float(i)*2.399963, r=sqrt((float(i)+.5)/24.);
    float apertureShape=cos(3.14159265/6.)/cos(mod(theta+3.14159265/6.,3.14159265/3.)-3.14159265/6.);
    vec2 q=clamp(vUv+vec2(cos(theta),sin(theta))*r*apertureShape*uPx*max(c0,1.),vec2(0.),vec2(1.));
    float z=dist(texture(uDepth,q).r), c=coc(z);
    float w=smoothstep(0.,1.,c)*smoothstep(.84,1.,z/max(z0,.01))+.015;
    s+=vec4(min(texture(uT,q).rgb,vec3(80.)),1.)*w;
  }
  gl_FragColor=vec4(s.rgb/s.a,smoothstep(.25,2.,c0));
}`

const halton = (i: number, b: number) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b) } return r }

export class Post {
  hdr!: THREE.WebGLRenderTarget
  private ao!: THREE.WebGLRenderTarget
  private fog!: THREE.WebGLRenderTarget
  private lit!: THREE.WebGLRenderTarget
  private hist!: THREE.WebGLRenderTarget[]
  private bloom: THREE.WebGLRenderTarget[] = []
  private up: THREE.WebGLRenderTarget[] = []
  private soft!: THREE.WebGLRenderTarget
  private eye = [0, 1].map(() => target(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }))
  private p: Record<'ao' | 'fog' | 'combine' | 'taa' | 'down' | 'up' | 'eye' | 'focus' | 'final', Pass>
  private frame = 0
  private flip = 0
  private prev = new THREE.Matrix4()
  private prevCam = new THREE.Vector3()
  private m = new THREE.Matrix4()
  w = 0; h = 0; W = 0; H = 0
  grade: Grade = structuredClone(GRADE)
  /** Mist: density per metre, falloff height, base height, noise scale. */
  mist = new THREE.Vector4(0, 10, 0, 0.004)
  /** Reach in metres, drift speed, clear threshold (0 to 1), forward scattering. */
  mist2 = new THREE.Vector4(500, 1, 0.25, 0.6)
  mistCol = new THREE.Color(1, 1, 1)
  /** How far the player moved this frame. */
  body = new THREE.Vector3()
  fade = 0
  fadeCol = new THREE.Color(0, 0, 0)
  bars = 0
  grey = 0
  focus = 0
  focusAt = 3
  focalMm = 35
  aperture = 5.6
  grain = .009
  sharpness = .25
  warp = .08
  aces = false
  motion = 0
  optics = 0
  aoK = 0.9
  cheap = false
  private reset = 1
  private rev: boolean

  constructor(private r: THREE.WebGLRenderer) {
    this.rev = r.capabilities.reversedDepthBuffer
    const d: Record<string, number> = this.rev ? { REV: 1 } : {}
    const v = { uDepth: { value: null }, uP: { value: new THREE.Vector4() }, uZ: { value: new THREE.Vector2() } }
    const px = () => ({ value: new THREE.Vector2() }), t = () => ({ value: null as THREE.Texture | null }), f = (n = 0) => ({ value: n })
    this.p = {
      ao: new Pass(AO, { ...v, uPx: px(), uFrame: f() }, d),
      fog: new Pass(FOG, { ...U, ...v, uCamW: { value: new THREE.Matrix4() }, uMist: { value: this.mist }, uMist2: { value: this.mist2 }, uMistCol: { value: this.mistCol }, uFrame: f() }, d),
      combine: new Pass(COMBINE, { ...v, uHdr: t(), uAo: t(), uFog: t(), uHalf: px(), uFogOn: f(), uAoK: f(1) }, d),
      taa: new Pass(TAA, { ...v, uCur: t(), uHist: t(), uRes: px(), uOut: px(), uJ: px(), uRot: { value: new THREE.Matrix3() }, uPrev: { value: this.prev }, uCamD: { value: new THREE.Vector3() }, uBody: { value: this.body }, uReset: f(1) }, d),
      down: new Pass(DOWN, { uT: t(), uPx: px(), uFirst: f() }),
      up: new Pass(UP, { uT: t(), uBase: t(), uPx: px(), uMix: f(0.6) }),
      eye: new Pass(EYE, { uT: t(), uOld: t(), uLim: px(), uRate: f(1) }),
      focus: new Pass(FOCUS, { ...v, uT: t(), uPx: px(), uLens: {value:new THREE.Vector4()} }, d),
      final: new Pass(FINAL, {
        uT: t(), uBloom: t(), uEye: t(), uFocus: t(), uSlope: { value: new THREE.Vector3() }, uPower: { value: new THREE.Vector3() }, uOffset: { value: new THREE.Vector3() }, uFade: { value: this.fadeCol },
        uPx: px(), uExp: f(), uSat: f(), uB: f(), uVig: f(), uTime: U.uTime, uFadeK: f(), uSharp: f(0.22), uAsp: f(), uWarp: f(), uCine: f(), uFocusK: f(), uGrey: f(), uGrain: f(.009), uACES: f(), uMotion: f(), uOptics: f(),
      }),
    }
  }

  resize(W: number, H: number, scale: number) {
    const w = Math.max(2, Math.round(W * scale)), h = Math.max(2, Math.round(H * scale))
    if (w === this.w && h === this.h && W === this.W && H === this.H) return
    const out = W !== this.W || H !== this.H
    this.w = w; this.h = h; this.W = W; this.H = H
    for (const t of [this.hdr, this.ao, this.fog, this.lit]) { t?.depthTexture?.dispose(); t?.dispose() }
    const depth = new THREE.DepthTexture(w, h, THREE.FloatType)
    depth.minFilter = depth.magFilter = THREE.NearestFilter
    this.hdr = target(w, h, { depthBuffer: true, depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2), near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }
    this.ao = target(hw, hh, { format: THREE.RGFormat, ...near } as THREE.RenderTargetOptions)
    this.fog = target(hw, hh, near)
    this.lit = target(w, h, near)
    if (!out) return
    for (const t of [...(this.hist ?? []), ...this.bloom, ...this.up, this.soft]) t?.dispose()
    this.hist = [target(W, H), target(W, H)]
    this.soft = target(W >> 1, H >> 1)
    this.bloom = []; this.up = []
    const small = { type: THREE.HalfFloatType }
    for (let i = 0, a = W >> 1, b = H >> 1; i < 6 && b > 4; i++, a >>= 1, b >>= 1) { this.bloom.push(target(a, b, small)); this.up.push(target(a, b, small)) }
    this.cut()
  }

  /** Forget the past, for camera cuts. */
  cut() { this.reset = 1 }
  /** Keep the picture but let the eye settle at once. */
  settle = true

  jitter(cam: THREE.PerspectiveCamera) {
    const n = Math.round(8 / (this.w / this.W) ** 2), i = (this.frame % n) + 1, x = halton(i, 2) - 0.5, y = halton(i, 3) - 0.5
    cam.setViewOffset(this.w, this.h, x, y, this.w, this.h)
    this.p.taa.u.uJ.value.set(-x, y)
  }

  render(cam: THREE.PerspectiveCamera, dt: number, to: THREE.WebGLRenderTarget | null = null) {
    const { p, r } = this, e = cam.projectionMatrix.elements
    const v = p.ao.u
    v.uDepth.value = this.hdr.depthTexture
    v.uP.value.set(e[0], e[5], e[8], e[9]); v.uZ.value.set(e[10], e[14])
    p.ao.u.uPx.value.set(1 / this.w, 1 / this.h); p.ao.u.uFrame.value = p.fog.u.uFrame.value = this.frame
    p.ao.render(r, this.ao)
    const foggy = this.mist.x > 0
    if (foggy) { p.fog.u.uCamW.value.copy(cam.matrixWorld); p.fog.render(r, this.fog) }
    const c = p.combine.u
    c.uHdr.value = this.hdr.texture; c.uAo.value = this.ao.texture; c.uFog.value = this.fog.texture; c.uHalf.value.set(this.ao.width, this.ao.height); c.uFogOn.value = +foggy; c.uAoK.value = this.aoK
    p.combine.render(r, this.lit)

    // steady the picture
    const t = p.taa.u, a = this.hist[this.flip], b = this.hist[(this.flip ^= 1)]
    t.uCur.value = this.lit.texture; t.uHist.value = a.texture; t.uRes.value.set(this.w, this.h); t.uOut.value.set(this.W, this.H)
    t.uRot.value.setFromMatrix4(cam.matrixWorld)
    t.uCamD.value.copy(cam.position).sub(this.prevCam); t.uReset.value = this.reset
    p.taa.render(r, b)
    // next frame's memory of this camera, without the jitter
    cam.clearViewOffset()
    this.m.copy(cam.matrixWorldInverse).setPosition(0, 0, 0)
    this.prev.multiplyMatrices(cam.projectionMatrix, this.m)
    this.prevCam.copy(cam.position)

    // glow
    let src = b
    this.bloom.forEach((m, i) => { const u = p.down.u; u.uT.value = src.texture; u.uPx.value.set(1 / src.width, 1 / src.height); u.uFirst.value = +!i; p.down.render(r, m); src = m })
    for (let i = this.bloom.length - 2; i >= 0; i--) { const u = p.up.u; u.uT.value = src.texture; u.uBase.value = this.bloom[i].texture; u.uPx.value.set(1 / src.width, 1 / src.height); u.uMix.value = 0.58; p.up.render(r, this.up[i]); src = this.up[i] }

    // the eye adjusts
    const g = this.grade, y = p.eye.u, [e0, e1] = this.frame & 1 ? this.eye : [this.eye[1], this.eye[0]]
    y.uT.value = this.bloom[Math.min(3, this.bloom.length - 1)].texture; y.uOld.value = e0.texture; y.uLim.value.set(...g.adapt); y.uRate.value = this.settle ? 1 : 1 - Math.exp(-dt * 1.1)
    p.eye.render(r, e1)
    this.settle = false

    const f = p.final.u
    if (this.focus > 0) { const o = p.focus.u; o.uT.value = b.texture; o.uPx.value.set(1 / this.W, 1 / this.H); o.uLens.value.set(this.focalMm,this.aperture,this.focusAt,this.H/Math.max(1,cam.getFilmHeight())); p.focus.render(r, this.soft); f.uFocus.value = this.soft.texture }
    f.uFocusK.value = this.focus; f.uSharp.value=this.sharpness; f.uWarp.value=this.warp; f.uGrain.value=this.grain; f.uACES.value=+this.aces; f.uMotion.value=this.motion; f.uOptics.value=this.optics
    f.uT.value = b.texture; f.uBloom.value = src.texture; f.uEye.value = e1.texture
    f.uSlope.value.set(...g.slope); f.uPower.value.set(...g.power); f.uOffset.value.set(...g.offset)
    f.uPx.value.set(1 / this.W, 1 / this.H); f.uExp.value = g.exposure; f.uSat.value = g.sat; f.uB.value = g.bloom; f.uVig.value = g.vignette
    f.uFadeK.value = this.fade; f.uAsp.value = this.W / this.H; f.uCine.value = this.bars; f.uGrey.value = this.grey
    p.final.render(r, to)
    this.reset = 0
    this.frame++
  }
}
