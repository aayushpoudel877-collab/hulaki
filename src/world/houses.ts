import * as THREE from 'three'
import { patch } from '../gfx/shared'
import type { TextureSet } from '../gfx/textures'
import { STYLES, type Town } from './town'

/** Houses share one material. The wall shader draws every window that is too far away to model. */
export const HOUSE = {
  /** 0 by day, 1 at night. */
  uNight: { value: 0 },
  /** Share of windows with a light on, and how bright. */
  uLit: { value: new THREE.Vector2(0.35, 1) },
}

const st = Object.values(STYLES)
export function houseMaterial(tex: TextureSet) {
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.9 }), {
    uniforms: { ...HOUSE, uWall: { value: tex.wall }, uWallN: { value: tex.wallN }, uWallMean: { value: tex.wallMean }, uWin: { value: st.map((s) => new THREE.Vector3(s.w, s.h, s.sill)) } },
    vertexHead: 'attribute vec4 data, tint, size; varying vec4 vData, vTint, vSize; varying vec2 vCell; varying vec3 vN;',
    vertexMain: 'vData = data; vTint = tint; vSize = size; vCell = uv; vN = normal;',
    fragmentHead: /* glsl */ `
      varying vec4 vData, vTint, vSize; varying vec2 vCell; varying vec3 vN;
      uniform highp sampler2DArray uWall, uWallN; uniform vec3 uWallMean[10], uWin[6]; uniform float uNight; uniform vec2 uLit;
      vec3 glow_; 
      float h1(vec3 p) { p = fract(p * vec3(.1031, .11369, .13787)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
      float rect(vec2 p, vec2 h, vec2 w) { vec2 d = abs(p) - h; vec2 a = 1. - smoothstep(-w * .5, w * .5, d); return a.x * a.y; }`,
    surface: /* glsl */ `
    {
      vec3 N = normalize(vN); int style = int(vData.x + .5), face = int(vData.w + .5); float layer = floor(vData.z + .5), seed = vData.y;
      vec3 tint = vTint.rgb; tint = pow(tint, vec3(2.2)); float D = distance(vW, uCam), ro = .9, near = 1. - smoothstep(60., 160., D); glow_ = vec3(0.);
      vec3 T, B; vec2 m;
      if (face == 1) { T = vec3(1., 0., 0.); B = vec3(0., 0., 1.); m = vW.xz; }
      else { T = normalize(cross(vec3(0., 1., 0.), N) + vec3(1e-5, 0., 0.)); B = cross(N, T); m = vec2(dot(vW, T), dot(vW, B)); }
      float tile = layer < .5 ? 1.35 : layer > 6.5 && layer < 7.5 ? 1.5 : layer > 7.5 && layer < 8.5 ? 1.6 : 2.4;
      vec3 a = texture(uWall, vec3(m / tile, layer)).rgb / uWallMean[int(layer)]; vec3 nn = texture(uWallN, vec3(m / tile, layer)).rgb; vec2 dn = nn.xy * 2. - 1.; ro = nn.z;
      float dirt = texture(uNoise, vec2(m.x * .07 + seed, m.y * .015)).r, spot = texture(uNoise, m * .21 + seed).r;
      vec3 c = tint * mix(vec3(1.), a, .74);
      float tone=h1(vec3(seed,17.,29.));c*=mix(vec3(.91,.91,.88),vec3(1.04,.99,.90),tone);
      if (face == 1) { c *= .55 + .7 * texture(uNoise, vW.xz * .06).r; c = mix(c, c * vec3(.6, .62, .55), smoothstep(.55, .7, spot) * .6); }
      else if (face == 2) { c *= .75 + .5 * dirt; if (layer > 7.5) { c = mix(c, vec3(.16, .065, .03), smoothstep(.56, .72, spot) * .75); ro = .5; } else c = mix(c, vec3(.05, .055, .03), smoothstep(.55, .75, spot) * .6); }
      else if (face != 4) {
        c *= .78 + .44 * dirt;
        float floors = vSize.w, bay = vSize.x / 40., fh = vSize.y / 50.; vec2 cell = floor(vCell), f = vCell - cell; vec2 w = fwidth(vCell) + 1e-4;
        float hgt = vCell.y * fh;
        c = mix(c, c * vec3(.55, .5, .44), smoothstep(1.1, 0., hgt + spot * .8 - .4) * .7);   // splashed earth at the foot
        if (style == 5) c = mix(c, pow(vec3(.80, .76, .68), vec3(2.2)) * a, smoothstep(.98, 1.02, vCell.y) * .9);
        if (face == 0) {
          if (style == 2) { // raw concrete frame with brick between
            float col = max(1. - smoothstep(.055, .065 + w.x, min(f.x, 1. - f.x) * 1.), 1. - smoothstep(.09, .1 + w.y, 1. - f.y));
            vec3 cc = vec3(.30, .28, .255) * (.7 + .6 * spot); c = mix(c, cc, col); dn *= 1. - col; }
          if (style == 0) { float b=1.-smoothstep(.048,.065+w.y,1.-f.y); float pilaster=1.-smoothstep(.035,.078+w.x,min(f.x,1.-f.x));float plinth=1.-smoothstep(.09,.14,hgt); c=mix(c,tint*.51+.075,max(b*.72,pilaster*.32));c=mix(c,c*.45,plinth*.72); }
          if (style == 1) { float b = 1. - smoothstep(.05, .055 + w.y, abs(f.y - .97)); c = mix(c, vec3(.05, .026, .014), b * step(cell.y + 1.5, floors)); }
          vec3 W = uWin[style]; vec2 p = f - vec2(.5, W.z + W.y * .5), h = vec2(W.x, W.y) * .5, px = vec2(.055 / bay, .055 / fh);
          float id = h1(vec3(cell + seed * 3.7, seed)), id2 = h1(vec3(cell.yx + 11., seed + 4.)); bool shop = vSize.z > .5 && cell.y < .5;
          bool blank = (style == 3 && (cell.y < .5 || id < .35)) || (style == 5 && id < .22) || shop; float door = step(cell.y, .5);
          if (!blank) {
            float outer = rect(p, h + px * (style == 1 ? 2.6 : style == 3 ? 3.2 : 1.6), w), inner = rect(p, h - px * .4, w);
            vec3 fr = style == 1 ? vec3(.045, .022, .011) : style == 3 ? vec3(.012) : style == 4 ? (id2 < .4 ? vec3(.03, .12, .28) : id2 < .75 ? vec3(.03, .2, .14) : vec3(.3, .05, .03)) : style == 5 ? vec3(.06, .03, .015) : (seed < 120. ? vec3(.52) : seed < 190. ? vec3(.1, .045, .02) : vec3(.05, .16, .22));
            c = mix(c, fr * (.8 + .5 * spot), outer); dn *= 1. - outer; ro = mix(ro, .6, outer);
            vec2 g = p / h; float bars = 1. - (1. - smoothstep(.05, .05 + w.x * 3., abs(abs(g.x) - (W.x > .4 ? .34 : 0.)) * 1.)) * .0;
            float mull = max(1. - smoothstep(.03, .04 + w.x / h.x, abs(g.x)), 1. - smoothstep(.03, .045 + w.y / h.y, abs(g.y - .35)));
            vec3 glass = vec3(.012, .015, .018) + id2 * vec3(.05, .04, .035) * step(.45, id); float gr = .12;
            glass = mix(glass, vec3(.32, .10, .08) * (.4 + id2), step(.62, id) * step(-.2, g.x * (id2 > .5 ? 1. : -1.)) * .5);   // half-drawn curtains
            if (style == 1) { vec2 q = g * vec2(6., 7.); float lat = step(.42, abs(fract(q.x + q.y) - .5)) + step(.42, abs(fract(q.x - q.y) - .5)); lat = mix(clamp(lat, 0., 1.), .35, smoothstep(.02, .09, w.x)); glass = mix(glass * .4, fr * 1.6, lat); mull = 0.; gr = .7; }
            if (style == 5) { glass = mix(glass, fr * 2.2, step(id, .6)); gr = .7; }
            float sh = smoothstep(1., .55, g.y) * smoothstep(-1.02, -.9, g.x);
            c = mix(c, mix(glass * (.45 + .55 * sh), fr, mull * .9), inner); ro = mix(ro, mix(gr, .6, mull), inner);
            float on = step(id, uLit.x) * uNight * uLit.y * inner * (1. - mull * .8) * (style == 1 ? .55 : 1.);
            vec3 warm = id2 < .72 ? vec3(1., .56, .22) : id2 < .9 ? vec3(1., .78, .5) : vec3(.62, .82, 1.);
            glow_ = warm * on * (.5 + .5 * smoothstep(-1.2, 1., g.y)) * (1.1 + id2 * 1.6);
            float drip = smoothstep(.02, -.25, p.y + h.y) * rect(p + vec2(0., h.y + .18), vec2(h.x, .2), w * 4.) * smoothstep(.45, .65, dirt); c *= 1. - drip * .45;
          }
          if (shop) { float o = rect(f - vec2(.5, .4), vec2(.44, .4), w); c = mix(c, vec3(.05, .055, .06) + .06 * id2, o); }
        }
      }
      // Directional rain streaks, paint erosion, oxidation and fine scratches break perfect surfaces.
      float closeDetail=1.-smoothstep(12.,75.,D);
      float weathering=texture(uNoise,vec2(m.x*.28+seed,m.y*.055)).b;
      float streak=texture(uNoise,vec2(m.x*1.5+seed,m.y*.075)).r;
      float micro=texture(uNoise,m*3.8+seed).b;
      float wear=smoothstep(.51,.72,weathering)*closeDetail;
      c *= 1.-wear*.19;
      c *= 1.-smoothstep(.57,.78,streak)*(.10+.18*uWetness)*(face==1?0.:1.);
      float metalRoof = face==2 && layer>7.5 && layer<8.5 ? 1.:0.;
      float scratch=smoothstep(.76,.91,texture(uNoise,vec2(m.x*7.4,m.y*.55)).b)*closeDetail*metalRoof;
      c=mix(c,c*1.6+vec3(.028),scratch*.55);
      ro=clamp(ro+(micro-.5)*.18*closeDetail+wear*.12,.23,1.);
      float wet=uWetness*(.32+.45*smoothstep(.25,.7,weathering));
      c*=1.-wet*.25;
      roughnessFactor=clamp(mix(ro,.29,wet),.23,1.);
      metalnessFactor=mix(0.,.53,metalRoof*(1.-wear));
      diffuseColor.rgb = c;
      vec3 n2 = normalize(N + (T * dn.x + B * dn.y) * near * .8);
      normal = normalize((viewMatrix * vec4(n2, 0.)).xyz);
      totalEmissiveRadiance += glow_;
    }`,
  })
}

export function houses(town: Town, mat: THREE.Material) {
  const group = new THREE.Group()
  for (const c of town.chunks) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(c.pos, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(c.nor, 4, true))
    g.setAttribute('uv', new THREE.BufferAttribute(c.uv, 2))
    g.setAttribute('data', new THREE.BufferAttribute(c.data, 4))
    g.setAttribute('tint', new THREE.BufferAttribute(c.tint, 4, true))
    g.setAttribute('size', new THREE.BufferAttribute(c.size, 4))
    g.setIndex(new THREE.BufferAttribute(c.idx, 1))
    g.computeBoundingSphere()
    const m = new THREE.Mesh(g, mat)
    m.castShadow = m.receiveShadow = true
    m.matrixAutoUpdate = false
    group.add(m)
  }
  return group
}
