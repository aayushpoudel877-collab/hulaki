import {describe,it,expect} from 'vitest'
import {advanceDrive,initialDrive} from './drive-physics'
const base={throttle:1,turn:0,brake:false,handbrake:false,wet:0}
function run(s:ReturnType<typeof initialDrive>,seconds:number,input=base){for(let i=0;i<seconds*120;i++)advanceDrive(s,input,1/120);return s}
describe('vehicle dynamics',()=>{
it('accelerates and shifts automatically',()=>{const s=run(initialDrive(),5);expect(s.speed).toBeGreaterThan(20);expect(s.gear).toBeGreaterThan(1);expect(s.rpm).toBeGreaterThan(850)})
it('brakes without reversing under throttle',()=>{const s=run(initialDrive(),3);run(s,4,{...base,brake:true});expect(s.speed).toBe(0)})
it('reverses from rest',()=>{const s=run(initialDrive(),2,{...base,throttle:-1});expect(s.speed).toBeLessThan(-2);expect(s.gear).toBe(-1)})
it('limits steering at speed and wet grip',()=>{const a=initialDrive(),b=initialDrive(),c=initialDrive();a.speed=3;b.speed=c.speed=27;run(a,.5,{...base,turn:1});run(b,.5,{...base,turn:1});run(c,.5,{...base,turn:1,wet:1});expect(a.steer).toBeGreaterThan(b.steer);expect(Math.abs(c.yawRate)).toBeLessThan(Math.abs(b.yawRate))})
it('handbrake produces controlled slide',()=>{const s=initialDrive();s.speed=23;run(s,.5,{...base,turn:1,handbrake:true});expect(s.slip).toBeGreaterThan(.4);expect(Number.isFinite(s.yaw)).toBe(true)})
})
