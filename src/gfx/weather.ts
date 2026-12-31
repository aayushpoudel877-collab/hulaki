import * as THREE from 'three'
import type { Engine } from '../core/engine'
import type { Terrain } from '../world/terrain'
import type { RegionId } from '../world/places'
import { U } from './shared'
export const WEATHER = {
  clear: {cloud:.15,sun:1,wet:0,haze:.000012,fog:.00004,wind:.18,snow:0,particles:0},
  overcast: {cloud:.89,sun:.46,wet:.08,haze:.000045,fog:.00035,wind:.27,snow:0,particles:0},
  rain: {cloud:.96,sun:.34,wet:.86,haze:.000085,fog:.00068,wind:.62,snow:0,particles:1},
  mist: {cloud:.53,sun:.74,wet:.23,haze:.00004,fog:.001,wind:.10,snow:0,particles:0},
  snow: {cloud:.81,sun:.53,wet:.12,haze:.000065,fog:.00052,wind:.51,snow:.8,particles:2},
  dust: {cloud:.22,sun:.86,wet:0,haze:.00007,fog:.0004,wind:.81,snow:0,particles:3},
} as const
export type WeatherName=keyof typeof WEATHER
type State={-readonly [K in keyof typeof WEATHER.clear]:number}
export function weatherName(value:string|null,region:RegionId):WeatherName {
  return value && Object.hasOwn(WEATHER,value) ? value as WeatherName : region==='khumbu'?'snow':region==='kagbeni'?'dust':region==='phewa'?'mist':'clear'
}
export class Weather {
  private state:State
  private target:WeatherName
  private material:THREE.ShaderMaterial
  points:THREE.Points
  constructor(private e:Engine,private terrain:Terrain,start:WeatherName,private base:number) {
    this.target=start;this.state={...WEATHER[start]}
    const n=e.quality==='high'?2200:e.quality==='medium'?1000:350
    const data=new Float32Array(n*3)
    for(let i=0;i<n;i++) { data[i*3]=(i*.754877666)%1;data[i*3+1]=(i*.56984029+.17)%1;data[i*3+2]=(i*.438579+.53)%1 }
    const g=new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.BufferAttribute(data,3))
    this.material=new THREE.ShaderMaterial({
      uniforms:{...U,uMode:{value:0},uAmount:{value:0},uHeight:{value:540}},transparent:true,depthWrite:false,
      vertexShader:`uniform float uTime,uMode,uAmount,uHeight;uniform vec3 uCam;uniform vec4 uWind;varying float vAlpha;varying float vMode;
      void main(){
        float speed=uMode<1.5?15.:uMode<2.5?1.2:.2;
        vec3 drift=vec3(uWind.x*4.*uWind.z,-speed,uWind.y*4.*uWind.z);
        vec3 p=mod(position*vec3(44.,28.,44.)+drift*uTime-uCam,vec3(44.,28.,44.))-vec3(22.,14.,22.)+uCam;
        vec4 v=viewMatrix*vec4(p,1.);float d=max(1.,-v.z);
        vMode=uMode;vAlpha=uAmount*smoothstep(.5,3.,d)*(1.-smoothstep(12.,23.,length(p-uCam)));
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(uHeight*(uMode<1.5?.12:uMode<2.5?.035:.022)/d,1.,uMode<1.5?16.:5.);
      }`,
      fragmentShader:`varying float vAlpha,vMode;void main(){
        vec2 p=gl_PointCoord-.5;float a;
        if(vMode<1.5){a=(1.-smoothstep(.025,.11,abs(p.x+p.y*.25)))*(1.-smoothstep(.25,.5,abs(p.y)))*.37;}
        else{a=(1.-smoothstep(.12,.5,length(p)))*(vMode<2.5?.72:.28);}
        vec3 c=vMode>2.5?vec3(.61,.49,.34):vec3(.8,.87,.91);
        gl_FragColor=vec4(c,a*vAlpha);
      }`
    })
    this.points=new THREE.Points(g,this.material);this.points.frustumCulled=false
    this.points.name='Weather particles';this.points.renderOrder=1000
    e.scene.add(this.points)
  }
  get wetness(){return this.state.wet}
  set(name:WeatherName){this.target=name}
  cycle(){const values=Object.keys(WEATHER) as WeatherName[];this.set(values[(values.indexOf(this.target)+1)%values.length]);return this.target}
  update(dt:number){
    const goal=WEATHER[this.target],k=1-Math.exp(-dt*1.3)
    for(const name of Object.keys(this.state) as (keyof State)[]) if(name!=='particles') this.state[name]+=(goal[name]-this.state[name])*k
    const s=this.state, e=this.e
    e.sky.look.cloud=s.cloud;e.sky.sunLevel=s.sun
    U.uHaze.value.set(s.haze,240,this.base,.66)
    U.uHazeCol.value.set(this.target==='dust'?'#c5ad8b':'#d2dce0')
    U.uWind.value.set(.83,.56,s.wind,(Math.sin(e.time*.61)*.5+.5)*s.wind*.42)
    U.uSnow.value=s.snow;U.uWetness.value=s.wet
    this.terrain.uniforms.uWet.value=s.wet
    e.post.mist.set(s.fog,90,this.base,.0046)
    e.post.mist2.set(1600,.7,.28,.64)
    e.post.mistCol.copy(U.uHazeCol.value)
    const u=this.material.uniforms
    u.uMode.value=goal.particles
    u.uAmount.value+=(Number(goal.particles>0)-u.uAmount.value)*k
    u.uHeight.value=e.post.h||540
    this.points.visible=u.uAmount.value>.01&&goal.particles>0
  }
  dispose(){this.e.scene.remove(this.points);this.points.geometry.dispose();this.material.dispose()}
}
