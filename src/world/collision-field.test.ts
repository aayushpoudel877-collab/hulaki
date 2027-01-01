import {describe,it,expect} from 'vitest'
import {CollisionField} from './collision-field'
describe('oriented vehicle footprint',()=>{
  const f=new CollisionField([[0,0,8,0,8,8,0,8]])
  it('hits front corners before the centre crosses a building',()=>{expect(f.hits(4,-1,0)).toBe(true);expect(f.hits(4,-3,0)).toBe(false)})
  it('handles a rotated car with its side against a wall',()=>{expect(f.hits(-1,4,Math.PI/2)).toBe(true);expect(f.hits(-3,4,Math.PI/2)).toBe(false)})
  it('detects enclosed narrow obstacles',()=>{expect(new CollisionField([[.1,.1,.2,.1,.2,.2,.1,.2]]).hits(0,0,0)).toBe(true)})
})
