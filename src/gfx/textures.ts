import * as THREE from 'three'

export const GROUND = ['grass', 'forest', 'alpine', 'trail', 'scree', 'pebbles', 'cliff', 'rocky', 'snow', 'sand', 'brick', 'flagstone']
export interface TextureSet {
  ground: THREE.DataArrayTexture; groundN: THREE.DataArrayTexture; wall: THREE.DataArrayTexture; wallN: THREE.DataArrayTexture
  index(l: string): number; mean(l: string): THREE.Vector3; wallMean: THREE.Vector3[]
}

async function pixels(url: string) {
  const b = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(b, 0, 0)
  return { w: b.width, h: b.height, data: g.getImageData(0, 0, b.width, b.height).data }
}
/** Several pictures of the same place at different reach, as layers of one texture. */
export async function layers(urls: string[], n: number) {
  const data = new Uint8Array(n * n * 4 * urls.length)
  await Promise.all(urls.map(async (u, i) => {
    const b = await createImageBitmap(await (await fetch(u)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: n, resizeHeight: n, resizeQuality: 'high' })
    const g = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true })!
    g.drawImage(b, 0, 0)
    data.set(g.getImageData(0, 0, n, n).data, i * n * n * 4)
  }))
  const t = new THREE.DataArrayTexture(data, n, n, urls.length)
  t.format = THREE.RGBAFormat
  t.colorSpace = THREE.SRGBColorSpace
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true
  return t
}
async function strip(url: string, colour: boolean, aniso: number) {
  const { w, h, data } = await pixels(url)
  const t = new THREE.DataArrayTexture(new Uint8Array(data.buffer), w, w, h / w)
  t.format = THREE.RGBAFormat
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter
  t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true
  return t
}

/** Photo-scanned surfaces, packed as layers. */
export async function loadTextures(base: string, aniso: number): Promise<TextureSet> {
  const u = `${base}data/textures/`
  const [m, ground, groundN, wall, wallN] = await Promise.all([
    fetch(u + 'meta.json').then((r) => r.json()), strip(u + 'ground-albedo.webp', true, aniso), strip(u + 'ground-normal.webp', false, aniso), strip(u + 'wall-albedo.webp', true, aniso), strip(u + 'wall-normal.webp', false, aniso),
  ])
  const v = (a: number[]) => new THREE.Vector3(...a)
  return { ground, groundN, wall, wallN, index: (l) => m.ground.layers.indexOf(l), mean: (l) => v(m.ground.mean[m.ground.layers.indexOf(l)]), wallMean: m.wall.mean.map(v) }
}

export async function image(url: string, colour = true, o: Partial<THREE.Texture> = {}) {
  const b = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const t = new THREE.Texture(b)
  t.flipY = false
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.anisotropy = 4
  Object.assign(t, o)
  t.needsUpdate = true
  return t
}
