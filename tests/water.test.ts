import { describe, expect, it } from 'vitest'
import { pondGeometry, riverGeometry } from '../src/world/water'

describe('mapped water geometry', () => {
  it('triangulates a concave pond and removes the closing point', () => {
    const g = pondGeometry({p:[0,0,4,0,4,4,2,2,0,4,0,0],y:10,lake:false})
    expect(g?.getAttribute('position').count).toBe(5)
    expect(g?.index?.count).toBe(9)
    expect(g?.getAttribute('position').getY(0)).toBeCloseTo(10.025)
    g?.dispose()
  })
  it('rejects incomplete or invalid ponds', () => {
    expect(pondGeometry({p:[0,0,1,1],y:0,lake:false})).toBeNull()
    expect(pondGeometry({p:[0,0,1,0,1,1],y:NaN,lake:false})).toBeNull()
  })
  it('uses river profile and clips distant segments', () => {
    const g = riverGeometry({p:[0,0,0,4,0,8,0,30],y:new Float32Array([10,9,8,7]),w:2,big:true},10)
    expect(g?.index?.count).toBe(12)
    expect(g?.getAttribute('position').getY(2)).toBeCloseTo(9.03)
    g?.dispose()
  })
})
