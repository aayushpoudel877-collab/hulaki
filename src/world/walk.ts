import * as THREE from 'three'
import type { World } from './world'
import { Person } from './person'
import type { RegionId } from './places'
import { pbr } from '../gfx/shared'

// Actual mapped trail and street locations, independent of reference games.
export type Route={start:[number,number];goal:[number,number];label:string;note:string}
export const WALKS:Record<RegionId,Route>={
  phewa:{start:[215.8,-2607.9],goal:[227.4,-2581],label:'Follow the Sarangkot trail',note:'Nisha checks the first letter before continuing toward Pokhara.'},
  bhaktapur:{start:[65.2,51.8],goal:[97.1,44.4],label:'Walk through the old town',note:'The old town is the next stop on her delivery route.'},
  kagbeni:{start:[522.6,-845.4],goal:[550.3,-848.8],label:'Follow the village path',note:'Nisha takes a moment to orient herself in Mustang.'},
  langtang:{start:[1368.2,-197.9],goal:[1403.6,-168.9],label:'Follow the valley trail',note:'The valley opens ahead. The next letter waits further along.'},
  khumbu:{start:[-55,-753.6],goal:[-36.6,-724.5],label:'Reach the next trail bend',note:'Nisha stops to take in the mountains before moving on.'}
}

export class Walk {
  readonly pos=new THREE.Vector3()
  readonly velocity=new THREE.Vector3()
  private dest:THREE.Vector3
  private desired=new THREE.Vector3()
  private target=new THREE.Vector3()
  private camPos=new THREE.Vector3()
  private forward=new THREE.Vector3()
  private right=new THREE.Vector3()
  private initialized=false
  private reached=false
  private marker:THREE.Group
  private objective=document.getElementById('objective')
  private distance=document.getElementById('distance')
  private note=document.getElementById('journal')

  constructor(private w:World, readonly person:Person, private cam:THREE.PerspectiveCamera,route?:Route) {
    const def=route??WALKS[w.id], [x,z]=def.start, [gx,gz]=def.goal
    this.pos.set(x,w.ground.height(x,z)+.015,z)
    this.dest=new THREE.Vector3(gx,w.ground.height(gx,gz),gz)
    person.group.position.copy(this.pos)
    person.group.rotation.y=Math.atan2(gx-x,gz-z)
    w.group.add(person.group)
    this.marker=new THREE.Group()
    this.marker.position.copy(this.dest)
    // A small physical trail marker, not an oversized glowing target.
    const post=new THREE.Mesh(new THREE.CylinderGeometry(.035,.05,1.05,8),pbr({color:0x74634a,roughness:.94}))
    post.position.y=.525;post.castShadow=true
    const cap=new THREE.Mesh(new THREE.BoxGeometry(.14,.16,.14),pbr({color:0xd9a54c,roughness:.8}))
    cap.position.y=1.02;cap.castShadow=true
    this.marker.add(post,cap);w.group.add(this.marker)
    if(this.objective)this.objective.textContent=def.label
    if(this.note)this.note.textContent=def.note
  }

  get startYaw(){return Math.atan2(this.dest.x-this.pos.x,-(this.dest.z-this.pos.z))}
  get distanceToGoal(){return Math.hypot(this.dest.x-this.pos.x,this.dest.z-this.pos.z)}

  private canMove(x:number,z:number) {
    const g=this.w.ground,limit=this.w.data.meta.near/2-3
    if(Math.max(Math.abs(x),Math.abs(z))>=limit)return false
    const here=g.at(this.pos.x,this.pos.z,3),there=g.at(x,z,3)
    if(there>.40 && there>here+.03 && g.at(x,z,2)<.16 && g.at(x,z,1)<.16)return false
    const dy=g.height(x,z)-g.height(this.pos.x,this.pos.z)
    const step=Math.hypot(x-this.pos.x,z-this.pos.z)
    if(Math.abs(dy)>.13+step*1.1)return false
    // Reject standing on mapped lake surfaces.
    for(const pond of this.w.data.ponds){
      if(g.height(x,z)>pond.y-.15)continue
      const p=pond.p;let inside=false
      for(let i=0,j=p.length-2;i<p.length;j=i,i+=2){
        if((p[i+1]>z)!==(p[j+1]>z) && x<(p[j]-p[i])*(z-p[i+1])/(p[j+1]-p[i+1])+p[i])inside=!inside
      }
      if(inside)return false
    }
    return true
  }

  update(dt:number,keys:Set<string>,yaw:number,pitch:number) {
    this.forward.set(Math.sin(yaw),0,-Math.cos(yaw))
    this.right.set(Math.cos(yaw),0,Math.sin(yaw))
    this.desired.set(0,0,0)
    if(keys.has('KeyW')||keys.has('ArrowUp'))this.desired.add(this.forward)
    if(keys.has('KeyS')||keys.has('ArrowDown'))this.desired.sub(this.forward)
    if(keys.has('KeyA')||keys.has('ArrowLeft'))this.desired.sub(this.right)
    if(keys.has('KeyD')||keys.has('ArrowRight'))this.desired.add(this.right)
    const run=keys.has('ShiftLeft')||keys.has('ShiftRight')
    this.desired.normalize().multiplyScalar(run?2.53:1.05)
    this.velocity.lerp(this.desired,1-Math.exp(-dt*12))
    const dx=this.velocity.x*dt,dz=this.velocity.z*dt
    let travelled=0
    if(this.canMove(this.pos.x+dx,this.pos.z+dz)){this.pos.x+=dx;this.pos.z+=dz;travelled=Math.hypot(dx,dz)}
    else {
      if(this.canMove(this.pos.x+dx,this.pos.z)){this.pos.x+=dx;travelled+=Math.abs(dx)}
      if(this.canMove(this.pos.x,this.pos.z+dz)){this.pos.z+=dz;travelled+=Math.abs(dz)}
    }
    this.pos.y=this.w.ground.height(this.pos.x,this.pos.z)+.015
    const speed=dt?travelled/dt:0
    if(speed>.12){
      const current=this.person.group.rotation.y,wanted=Math.atan2(this.velocity.x,this.velocity.z)
      this.person.group.rotation.y=current+Math.atan2(Math.sin(wanted-current),Math.cos(wanted-current))*(1-Math.exp(-dt*11))
    }
    this.person.group.position.copy(this.pos)
    this.person.animate(dt,speed<.1?'idle':speed>1.65?'jog':'walk',speed)
    // Orbit around chest height with restrained follow damping and terrain clearance.
    const angle=THREE.MathUtils.clamp(pitch,-.65,.55)
    this.target.copy(this.pos).add(new THREE.Vector3(0,1.12,0))
    let back=4.0
    for(;back>1.3;back-=.45){if(this.w.ground.at(this.pos.x-this.forward.x*back,this.pos.z-this.forward.z*back,3)<.40)break}
    this.camPos.copy(this.target).addScaledVector(this.forward,-back*Math.cos(angle)).addScaledVector(this.right,.35)
    this.camPos.y+=.68-back*Math.sin(angle)
    this.camPos.y=Math.max(this.camPos.y,this.w.ground.height(this.camPos.x,this.camPos.z)+.55)
    if(!this.initialized){this.cam.position.copy(this.camPos);this.initialized=true}
    else this.cam.position.lerp(this.camPos,1-Math.exp(-dt*12))
    this.cam.position.y=Math.max(this.cam.position.y,this.w.ground.height(this.cam.position.x,this.cam.position.z)+.4)
    this.target.addScaledVector(this.forward,2.5);this.target.y+=.24
    this.cam.lookAt(this.target)
    const remaining=this.distanceToGoal
    if(this.distance)this.distance.textContent=this.reached?'Route checkpoint reached':Math.ceil(remaining)+' m · checkpoint'
    if(!this.reached && remaining<3.5){
      this.reached=true
      if(this.objective)this.objective.textContent='Checkpoint reached'
      if(this.note)this.note.textContent=routeNote(this.w.id)
      if(this.distance)this.distance.textContent='Continue exploring'
    }
  }
}

function routeNote(id:RegionId){return WALKS[id].note}
