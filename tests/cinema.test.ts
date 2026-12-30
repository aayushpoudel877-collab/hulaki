import { describe,expect,it } from 'vitest'
import { PerspectiveCamera } from 'three'
import { circleOfConfusion,lensName,setLens } from '../src/gfx/cinema'
describe('cinematography',()=>{
  it('uses real focal lengths and a full-frame gate',()=>{
    const camera=new PerspectiveCamera(60,1.5,.1,10000)
    setLens(camera,'cinema')
    expect(camera.getFocalLength()).toBeCloseTo(35)
    setLens(camera,'portrait')
    expect(camera.getFocalLength()).toBeCloseTo(85)
    expect(camera.fov).toBeLessThan(25)
  })
  it('focuses on the chosen subject and opens the aperture realistically',()=>{
    expect(circleOfConfusion(85,1.8,3,3)).toBe(0)
    expect(circleOfConfusion(85,1.8,3,20)).toBeGreaterThan(circleOfConfusion(85,8,3,20))
    expect(circleOfConfusion(85,1.8,3,1)).toBeGreaterThan(circleOfConfusion(35,5.6,3,1))
    expect(lensName('unknown')).toBe('cinema')
  })
})
