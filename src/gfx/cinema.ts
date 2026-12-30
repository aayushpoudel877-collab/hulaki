import type { PerspectiveCamera } from 'three'
export type LensName = 'landscape' | 'cinema' | 'portrait'
export const LENSES = {
  landscape: {mm:24,aperture:8,focus:0,grain:.007,warp:.15,sharp:.30},
  cinema: {mm:35,aperture:5.6,focus:0,grain:.009,warp:.08,sharp:.25},
  portrait: {mm:85,aperture:1.8,focus:1,grain:.008,warp:0,sharp:.18},
} as const
export function lensName(value:string|null):LensName {
  return value && Object.hasOwn(LENSES,value) ? value as LensName : 'cinema'
}
export function setLens(camera:PerspectiveCamera,name:LensName) {
  const l=LENSES[name]
  camera.filmGauge=36
  camera.setFocalLength(l.mm)
  return l
}
/** Thin-lens circle of confusion as a fraction of the sensor height. */
export function circleOfConfusion(focalMm:number,aperture:number,focusM:number,distanceM:number,sensorMm=24) {
  const focus=Math.max(focalMm+.01,focusM*1000), distance=Math.max(focalMm+.01,distanceM*1000)
  const diameter=focalMm*focalMm*Math.abs(distance-focus)/(Math.max(.1,aperture)*distance*(focus-focalMm))
  return Math.min(.08,diameter/Math.max(1,sensorMm))
}
