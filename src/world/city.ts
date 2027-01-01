import * as THREE from 'three'
import type { World } from './world'
import { Roads,Streets,isDriveRoad,type Road } from './streets'
import { Vehicle } from './vehicle'
import { initialDrive,advanceDrive } from './drive-physics'
import { CollisionField } from './collision-field'
import { DriveEffects } from './drive-effects'
import { MeshBuilder,detailMaterial } from './architecture'
import { Person } from './person'
import { pbr } from '../gfx/shared'
import { REAL_PLACES, satelliteDraw } from './real-map'

const COLORS=[0xe0e0d5,0x536372,0x853e36,0xcac3a1,0x424b51,0x8e9191,0x365948]
function angleDifference(a:number,b:number){return Math.atan2(Math.sin(a-b),Math.cos(a-b))}
function path(road:Road){
  const d=[0];for(let i=2;i<road.p.length;i+=2)d.push(d[d.length-1]+Math.hypot(road.p[i]-road.p[i-2],road.p[i+1]-road.p[i-1]))
  return {road,d,length:d[d.length-1]}
}
type Path=ReturnType<typeof path>
function sample(p:Path,d:number,dir:number,lane=1){
  const a=p.road.p,t=THREE.MathUtils.clamp(d,0,p.length-.0001)
  let lo=0,hi=p.d.length-1
  while(lo+1<hi){const m=(lo+hi)>>>1;if(p.d[m]<=t)lo=m;else hi=m}
  const len=p.d[lo+1]-p.d[lo]||1,k=(t-p.d[lo])/len
  const dx=(a[lo*2+2]-a[lo*2])/len*dir,dz=(a[lo*2+3]-a[lo*2+1])/len*dir
  return {x:THREE.MathUtils.lerp(a[lo*2],a[lo*2+2],k)+dz*lane,z:THREE.MathUtils.lerp(a[lo*2+1],a[lo*2+3],k)-dx*lane,yaw:Math.atan2(dx,dz)}
}
type Traffic={vehicle:Vehicle;route:Path;d:number;dir:number;speed:number;yaw:number}
type Ped={person:Person;route:Path;d:number;dir:number}

export class City {
  readonly roads:Roads
  private obstacles:CollisionField
  private effects:DriveEffects
  private contactHeight(x:number,z:number){const r=this.roads.nearest(x,z);return this.w.ground.height(x,z)+(r.segment&&r.dist<r.segment.w*.49?.075:0)}
  private doorTimer=0
  readonly streets:Streets
  readonly player=new Vehicle(0x284758)
  readonly avatar:Person
  readonly pos=new THREE.Vector3()
  readonly foot=new THREE.Vector3()
  readonly traffic:Traffic[]=[]
  private pedestrians:Ped[]=[]
  speed=0;driving=true
  private heading=0;private camReady=false
  private dynamics=initialDrive();private accumulator=0;private camYaw=0;private bodyRoll=0;private bodyPitch=0;private ride=0;private impact=0
  get rpm(){return this.dynamics.rpm}
  get slip(){return this.dynamics.slip}
  get gear(){return this.dynamics.gear}
  private move=new THREE.Vector3()
  cameraMode=0
  footSpeed=0
  private bob=0
  private lastDriving=true
  private viewNames=['35 mm chase','Shoulder cam','Dash / body cam']
  private cameraButton=document.getElementById('camera-cycle') as HTMLButtonElement
  private cameraTarget=new THREE.Vector3()
  private cameraPosition=new THREE.Vector3()
  private map=document.getElementById('city-map') as HTMLCanvasElement
  private prompt=document.getElementById('city-action') as HTMLButtonElement
  private speedout=document.getElementById('city-speed')!
  private gearOut=document.getElementById('city-gear')!
  private revs=document.getElementById('city-revs')!
  private street=document.getElementById('city-street')!
  private status=document.getElementById('city-status')!
  private mapTimer=0
  private satellite:HTMLImageElement|null=null
  private waypoint=-1
  private atlas=document.getElementById('city-atlas')!
  private atlasCanvas=document.getElementById('atlas-map') as HTMLCanvasElement
  private poi=document.getElementById('atlas-destination') as HTMLSelectElement
  private routeStatus=document.getElementById('route-status')!

  private constructor(private w:World,avatar:Person){
    this.avatar=avatar
    this.roads=new Roads(w);this.streets=new Streets(w,this.roads)
    this.obstacles=new CollisionField([...w.data.footprints,...w.data.ponds.map(p=>p.p)]);this.effects=new DriveEffects(w)
    const spawn=w.id==='bhaktapur'?[87.8,47.5]:[1191.4,695.3]
    const near=this.roads.nearest(spawn[0],spawn[1])
    const dx=near.dz>0?-near.dx:near.dx,dz=near.dz>0?-near.dz:near.dz
    this.heading=Math.atan2(dx,dz);this.dynamics=initialDrive(this.heading);this.camYaw=this.heading
    let x=near.x+dz*1.15,z=near.z-dx*1.15
    let best=Infinity
    for(const r of this.roads.segments){
      const l=Math.hypot(r.bx-r.ax,r.bz-r.az),vx=(r.bx-r.ax)/l,vz=(r.bz-r.az)/l
      if(l<3||Math.hypot(r.ax-spawn[0],r.az-spawn[1])>140)continue
      for(const t of [.20,.40,.60,.80])for(const sign of [-1,1]){
        const side=Math.min(r.w*.20,1.20)*sign,xx=r.ax+(r.bx-r.ax)*t+vz*side,zz=r.az+(r.bz-r.az)*t-vx*side,yaw=Math.atan2(vx*sign,vz*sign)
        const dist=Math.hypot(xx-spawn[0],zz-spawn[1]);if(dist>=best||this.obstacles.hits(xx,zz,yaw))continue
        const ahead=this.roads.nearest(xx+Math.sin(yaw)*5,zz+Math.cos(yaw)*5)
        if(!ahead.segment||ahead.dist>ahead.segment.w*.45||this.obstacles.hits(xx+Math.sin(yaw)*4,zz+Math.cos(yaw)*4,yaw))continue
        best=dist;x=xx;z=zz;this.heading=yaw
      }
    }
    this.dynamics=initialDrive(this.heading);this.camYaw=this.heading
    this.pos.set(x,this.contactHeight(x,z),z);this.foot.copy(this.pos)
    this.player.pose(x,this.pos.y+.025,z,this.heading,0,0,0)
    this.avatar.group.visible=false;w.group.add(this.player.group,this.avatar.group)
    this.streets.update(x,z)
    this.spawnTraffic(x,z)
    this.decorate(x,z)
    this.prompt.onclick=()=>this.toggle()
    const atlasButton=document.getElementById('atlas-toggle')!
    if(w.id==='phewa'){
      atlasButton.hidden=false;atlasButton.onclick=()=>this.toggleAtlas();document.getElementById('atlas-close')!.onclick=()=>this.toggleAtlas(false)
      for(const [i,p] of REAL_PLACES.entries()){const o=document.createElement('option');o.value=String(i);o.textContent=p.name;this.poi.append(o)}
      this.poi.onchange=()=>{this.waypoint=Number(this.poi.value);this.drawAtlas()}
      this.atlasCanvas.onclick=ev=>{const r=this.atlasCanvas.getBoundingClientRect(),near=this.w.data.meta.near,x=((ev.clientX-r.left)/r.width-.5)*near,z=((ev.clientY-r.top)/r.height-.5)*near;let best=-1,dist=240;REAL_PLACES.forEach((p,i)=>{const d=Math.hypot(x-p.x,z-p.z);if(d<dist){dist=d;best=i}});if(best>=0){this.waypoint=best;this.poi.value=String(best);this.drawAtlas()}}
      window.addEventListener('keydown',e=>{if(e.code==='KeyTab'&&!e.repeat){e.preventDefault();this.toggleAtlas()}})
    }
    this.cameraButton.hidden=false;this.cameraButton.textContent=this.viewNames[0];this.cameraButton.onclick=()=>this.cycleCamera()
    window.addEventListener('keydown',e=>{if(e.code==='KeyC'&&!e.repeat)this.cycleCamera()})
    window.addEventListener('keydown',e=>{if(e.code==='KeyF'&&!e.repeat)this.toggle()})
  }

  static async create(w:World,base:string){
    const c=new City(w,await Person.load(base))
    await Promise.all([c.streets.loadTextures(base),c.player.loadDetailed(base)])
    if(w.id==='phewa'){
      const root=base+'data/phewa/',status=document.getElementById('satellite-date')!
      const original=new Image();original.onload=()=>{if(!c.satellite){c.satellite=original;c.drawAtlas()}};original.src=root+'near.webp'
      fetch(root+'building-refresh.json').then(r=>r.ok?r.json():null).then(m=>{if(m?.available)document.getElementById('building-date')!.textContent='Mapped building attributes: '+String(m.matched)+' matched footprints · OpenStreetMap snapshot '+String(m.snapshot??m.retrieved).slice(0,10)}).catch(()=>{})
      fetch(root+'sentinel-latest.json').then(r=>r.ok?r.json():null).then(m=>{
        if(!m?.available||m.image!=='sentinel-latest.webp'||typeof m.acquired!=='string')return
        const img=new Image();img.onload=()=>{c.satellite=img;status.textContent='Sentinel-2 acquisition: '+m.acquired.slice(0,10)+' · 10 m · modified Copernicus imagery';c.drawAtlas()};img.src=root+'sentinel-latest.webp'
      }).catch(()=>{})
    }
    const candidates=c.traffic.map(t=>t.route).filter(p=>p.length>35)
    const types=w.e.quality==='high'?['bikash','thuli','rabin']:['bikash','thuli']
    await Promise.all(types.map(async(name,i)=>{
      const route=candidates[i%candidates.length];if(!route)return
      const person=await Person.load(base,name)
      c.pedestrians.push({person,route,d:route.length*(.25+.35*i),dir:i%2?1:-1})
      w.group.add(person.group)
    }))
    document.getElementById('city-hud')!.hidden=false
    return c
  }
  private spawnTraffic(x:number,z:number){
    const candidates=this.w.data.roads.filter(r=>isDriveRoad(r)&&r.w>=5&&r.p.some((v,i)=>i%2===0&&Math.hypot(v-x,r.p[i+1]-z)<310)).map(path).filter(r=>r.length>30)
    const count=this.w.e.quality==='low'?7:12
    for(let i=0;i<Math.min(count,candidates.length);i++){
      const route=candidates[i],dir=i%2?-1:1
      let near=0,min=Infinity
      for(let j=0;j<route.d.length;j++){const d=Math.hypot(route.road.p[j*2]-x,route.road.p[j*2+1]-z);if(d<min){near=j;min=d}}
      let d=THREE.MathUtils.clamp(route.d[near]+dir*(14+(i%5)*12),3,route.length-3),s=sample(route,d,dir,Math.min(1.6,route.road.w*.22))
      if(Math.hypot(s.x-x,s.z-z)<13){d=THREE.MathUtils.clamp(d+dir*25,3,route.length-3);s=sample(route,d,dir,Math.min(1.6,route.road.w*.22))}
      const car=new Vehicle(COLORS[i%COLORS.length],false)
      car.pose(s.x,this.w.ground.height(s.x,s.z)+.025,s.z,s.yaw,0,0,0)
      this.w.group.add(car.group);this.traffic.push({vehicle:car,route,d,dir,speed:3.5+(i%4)*.7,yaw:s.yaw})
    }
  }
  private decorate(x:number,z:number){
    // Fictional local storefront signage, composed against actual shutter kit positions.
    const group=new THREE.Group();group.name='Lakeside street furniture'
    const signs=[['चिया पसल','Tea & snacks','#244c64'],['खाजा घर','Local food','#5b3429'],['किराना पसल','Daily essentials','#3e6257'],['साइकल मर्मत','Cycle repair','#645239'],['लेकसाइड क्याफे','Lakeside café','#283c38'],['पानी र फलफूल','Fruit & water','#684433'],['पोखरा स्टोर्स','Pokhara stores','#55564a'],['यात्रा सेवा','Travel service','#39495c']]
    const mats=signs.map(([title,sub,bg])=>{
      const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;const c=canvas.getContext('2d')!
      c.fillStyle=bg;c.fillRect(0,0,512,128);c.strokeStyle='#d1c9af';c.lineWidth=5;c.strokeRect(5,5,502,118)
      c.textAlign='center';c.fillStyle='#f0e8d7';c.font='bold 40px sans-serif';c.fillText(title,256,54);c.font='24px sans-serif';c.fillText(sub,256,96)
      const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;return pbr({map:tex,roughness:.81})
    })
    const a=this.w.data.town.kits.shutter??new Float32Array()
    const items:Array<{i:number;d:number}>=[]
    for(let i=0;i<a.length;i+=8){const d=Math.hypot(a[i]-x,a[i+2]-z);if(d<230)items.push({i,d})}
    items.sort((a,b)=>a.d-b.d)
    let n=0
    for(const {i} of items.filter((_,j)=>j%3===0).slice(0,30)){
      const turn=a[i+3],mesh=new THREE.Mesh(new THREE.PlaneGeometry(Math.min(2.55,Math.max(1.35,a[i+4]*1.15)),.46),mats[n++%4])
      mesh.position.set(a[i]+Math.sin(turn)*.17,a[i+1]+a[i+5]+.28,a[i+2]+Math.cos(turn)*.17);mesh.rotation.y=turn;group.add(mesh)
    }
    // Steel poles with cables and warm luminaire housings at spaced street segments.
    const pole=pbr({color:0x72746d,roughness:.78,metalness:.2}),light=pbr({color:0xf4e4c5,roughness:.32,emissive:0xf0ba7b,emissiveIntensity:.12})
    const candidates=this.roads.segments.filter(s=>s.w>=7&&Math.hypot(s.ax-x,s.az-z)<235)
    const placed:THREE.Vector3[]=[]
    const furniture=new MeshBuilder(),wires=new MeshBuilder();let wireCount=0
    for(const s of candidates){
      if(placed.length>=18)break
      const dx=s.bx-s.ax,dz=s.bz-s.az,len=Math.hypot(dx,dz)
      const xx=s.ax-dz/len*(s.w*.5+.54),zz=s.az+dx/len*(s.w*.5+.54)
      if(placed.some(p=>Math.hypot(p.x-xx,p.z-zz)<26)||this.w.ground.at(xx,zz,3)>.2)continue
      const y=this.w.ground.height(xx,zz);placed.push(new THREE.Vector3(xx,y,zz))
      const p=new THREE.Mesh(new THREE.CylinderGeometry(.052,.085,4.8,9),pole);p.position.set(xx,y+2.4,zz);p.castShadow=true;group.add(p)
      const arm=new THREE.Mesh(new THREE.BoxGeometry(.75,.065,.065),pole);arm.position.set(xx+dz/len*.32,y+4.72,zz-dx/len*.32);arm.rotation.y=Math.atan2(dx,dz);group.add(arm)
      const lamp=new THREE.Mesh(new THREE.BoxGeometry(.28,.10,.21),light);lamp.position.set(xx+dz/len*.68,y+4.69,zz-dx/len*.68);group.add(lamp)
      furniture.box(0x77776d,xx,y+.075,zz,.31,.15,.31)
      const n=placed.length,tx=dx/len,tz=dz/len
      // Street furniture is off the driving lane and anchored to actual terrain.
      const edgeX=xx+tx*2.3,edgeZ=zz+tz*2.3,edgeY=this.w.ground.height(edgeX,edgeZ)
      if(!this.obstacles.hits(edgeX,edgeZ,0,.24,.24)){
        furniture.box(0x313739,edgeX,edgeY+.102,edgeZ,.34,.18,.34)
        if(n%3===1){furniture.cyl(0x4a5150,edgeX,edgeY+.42,edgeZ,.17,.15,.65,12);furniture.cyl(0x22282a,edgeX,edgeY+.76,edgeZ,.18,.18,.05,12);furniture.cyl(0x313738,edgeX,edgeY+.14,edgeZ,.19,.19,.05,12)}
        else{furniture.cyl(0x77786f,edgeX,edgeY+.34,edgeZ,.055,.063,.65,8);furniture.cyl(0xb1aa91,edgeX,edgeY+.64,edgeZ,.058,.058,.085,8)}
        const drainX=xx+dz/len*.28+tx*4,drainZ=zz-dx/len*.28+tz*4,drainY=this.w.ground.height(drainX,drainZ)+.10
        furniture.box(0x464744,drainX,drainY,drainZ,.45,.025,.33)
        for(let k=-3;k<=3;k++)furniture.box(0x1e2222,drainX+k*.055,drainY+.015,drainZ,.023,.012,.27)
      }
      const past=placed.slice(0,-1).filter(p=>Math.hypot(p.x-xx,p.z-zz)<42).sort((a,b)=>Math.hypot(a.x-xx,a.z-zz)-Math.hypot(b.x-xx,b.z-zz))[0]
      if(past){wireCount++;for(const shift of [-.10,.10]){let last=new THREE.Vector3(past.x+shift,past.y+4.23,past.z);for(let k=1;k<=9;k++){const t=k/9,p=new THREE.Vector3(THREE.MathUtils.lerp(past.x,xx,t)+shift,THREE.MathUtils.lerp(past.y,y,t)+4.23-Math.sin(Math.PI*t)*.44,THREE.MathUtils.lerp(past.z,zz,t));wires.beam(0x353432,last,p,.014);last=p}}}
    }
    if(placed.length){const mat=detailMaterial(),m=new THREE.Mesh(furniture.done(),mat);m.castShadow=true;m.receiveShadow=true;group.add(m)
      if(wireCount>0){const geo=wires.done();if(geo){const cable=new THREE.Mesh(geo,mat);group.add(cable)}}}
    this.w.group.add(group)
  }
  cycleCamera(){this.cameraMode=(this.cameraMode+1)%this.viewNames.length;this.cameraButton.textContent=this.viewNames[this.cameraMode];this.camReady=false;this.w.e.post.cut()}
  toggle(){
    if(this.driving){
      if(Math.abs(this.speed)>1.2)return
      this.speed=0;this.dynamics=initialDrive(this.heading);this.accumulator=0;this.driving=false;this.player.setDoor(true);this.doorTimer=.85
      this.foot.set(this.pos.x-Math.cos(this.heading)*1.35,this.pos.y,this.pos.z+Math.sin(this.heading)*1.35)
      this.foot.y=this.w.ground.height(this.foot.x,this.foot.z)
      this.avatar.group.visible=true;this.avatar.group.position.copy(this.foot);this.avatar.group.rotation.y=this.heading
    }else if(Math.hypot(this.foot.x-this.pos.x,this.foot.z-this.pos.z)<3.5){
      this.driving=true;this.avatar.group.visible=false;this.player.setDoor(false);this.doorTimer=0
    }
    this.camReady=false;this.w.e.post.cut()
  }
  private safe(x:number,z:number,margin:number){
    const limit=this.w.data.meta.near/2-4
    if(Math.max(Math.abs(x),Math.abs(z))>limit)return false
    if(margin===0&&this.obstacles.hits(x,z,0,.26,.26))return false
    return true
  }
  update(dt:number,keys:Set<string>,cam:THREE.PerspectiveCamera,orbit:number,pitch:number,wet=0){
    const g=this.w.ground
    if(this.doorTimer>0){this.doorTimer-=dt;if(this.doorTimer<=0)this.player.setDoor(false)}this.player.animateDoor(dt)
    if(!this.atlas.hidden)keys=new Set<string>()
    if(this.driving){
      const throttle=Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown'))
      const turn=Number(keys.has('KeyD')||keys.has('ArrowRight'))-Number(keys.has('KeyA')||keys.has('ArrowLeft'))
      const brake=keys.has('Space'),handbrake=keys.has('ShiftLeft')||keys.has('ShiftRight')
      const d=this.dynamics,step=1/120
      this.accumulator=Math.min(.12,this.accumulator+Math.max(0,dt))
      let travel=0
      while(this.accumulator>=step){
        this.accumulator-=step
        const oldYaw=d.yaw,priorSpeed=d.speed
        const road=this.roads.nearest(this.pos.x,this.pos.z),surface=road.segment&&road.dist<road.segment.w*.51?1:.57
        const [sx,sz]=g.slope(this.pos.x,this.pos.z,1.15),grade=sx*Math.sin(d.yaw)+sz*Math.cos(d.yaw)
        const {dx,dz}=advanceDrive(d,{throttle,turn,brake,handbrake,wet,surface,grade},step)
        const nx=this.pos.x+dx,nz=this.pos.z+dz
        const clear=(x:number,z:number,yaw:number)=>{
          if(!this.safe(x,z,1)||this.obstacles.hits(x,z,yaw))return false
          if(Math.abs(g.height(x,z)-g.height(this.pos.x,this.pos.z))>.20+Math.hypot(dx,dz)*1.3)return false
          const cs=Math.cos(yaw),sn=Math.sin(yaw)
          return !this.traffic.some(t=>{const p=t.vehicle.group.position,rx=p.x-x,rz=p.z-z;return Math.abs(rx*cs-rz*sn)<1.55&&Math.abs(rx*sn+rz*cs)<3.25})
        }
        if(clear(nx,nz,d.yaw)){
          this.pos.x=nx;this.pos.z=nz;travel+=d.speed*step
        }else{
          const magnitude=Math.abs(priorSpeed)
          this.impact=Math.max(this.impact,Math.min(.27,magnitude*.014))
          const canX=clear(nx,this.pos.z,oldYaw),canZ=clear(this.pos.x,nz,oldYaw)
          if(canX&&Math.abs(dx)>.004){this.pos.x=nx;d.speed*=.78}
          else if(canZ&&Math.abs(dz)>.004){this.pos.z=nz;d.speed*=.78}
          else d.speed=magnitude>3?-priorSpeed*.13:0
          d.side*=.36;d.yawRate*=.45;d.yaw=oldYaw
        }
      }
      this.speed=d.speed;this.heading=d.yaw
      this.pos.y=this.contactHeight(this.pos.x,this.pos.z)
      const off:number[]=[]
      const sn=Math.sin(d.yaw),cs=Math.cos(d.yaw)
      for(const z of [-1.34,1.36])for(const x of [-.91,.91]){
        off.push(THREE.MathUtils.clamp(this.contactHeight(this.pos.x+x*cs+z*sn,this.pos.z-x*sn+z*cs)-this.pos.y,-.13,.13))
      }
      const lp=1-Math.exp(-dt*7)
      const targetRoll=THREE.MathUtils.clamp(-d.yawRate*d.speed*.020+(off[0]+off[2]-off[1]-off[3])*.16,-.14,.14)
      const targetPitch=THREE.MathUtils.clamp(-d.accel*.008+(off[0]+off[1]-off[2]-off[3])*.18,-.10,.10)
      this.bodyRoll=THREE.MathUtils.lerp(this.bodyRoll,targetRoll,lp);this.bodyPitch=THREE.MathUtils.lerp(this.bodyPitch,targetPitch,lp)
      this.ride=THREE.MathUtils.lerp(this.ride,off.reduce((a,b)=>a+b,0)/4,lp)
      this.impact*=Math.exp(-dt*7)
      this.player.pose(this.pos.x,this.pos.y+.006,this.pos.z,this.heading,d.steer,this.bodyRoll,travel,this.bodyPitch,this.ride,brake||d.accel<-2,d.gear<0,off)
      const road=this.roads.nearest(this.pos.x,this.pos.z);this.effects.update(dt,this.pos,d.yaw,d.speed,d.slip,wet,!!road.segment&&road.dist<road.segment.w*.5,brake||handbrake)
    }else{
      const a=this.heading+orbit
      const f=Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown'))
      const r=Number(keys.has('KeyD')||keys.has('ArrowRight'))-Number(keys.has('KeyA')||keys.has('ArrowLeft'))
      this.move.set(Math.sin(a)*f+Math.cos(a)*r,0,Math.cos(a)*f-Math.sin(a)*r)
      const len=this.move.length(),speed=keys.has('ShiftLeft')?2.5:1.25
      this.footSpeed=len>.01?speed:0
      this.move.normalize().multiplyScalar(dt*speed)
      if(this.safe(this.foot.x+this.move.x,this.foot.z+this.move.z,0)){this.foot.x+=this.move.x;this.foot.z+=this.move.z}
      this.foot.y=g.height(this.foot.x,this.foot.z)
      this.avatar.group.position.copy(this.foot)
      if(len>.01){const a=Math.atan2(this.move.x,this.move.z);this.avatar.group.rotation.y+=angleDifference(a,this.avatar.group.rotation.y)*Math.min(1,dt*10)}
      this.avatar.animate(dt,len>.01?(speed>2?'jog':'walk'):'idle',len>.01?speed:0)
      this.effects.update(dt,this.pos,this.heading,0,0,wet,true,false)
    }
    for(const t of this.traffic){
      const p=t.vehicle.group.position,slow=Math.hypot(p.x-this.pos.x,p.z-this.pos.z)<7?.14:1
      t.d+=t.speed*dt*t.dir*slow
      if(t.d<0||t.d>t.route.length){t.dir*=-1;t.d=THREE.MathUtils.clamp(t.d,0,t.route.length)}
      const s=sample(t.route,t.d,t.dir,Math.min(1.6,t.route.road.w*.22))
      t.yaw+=angleDifference(s.yaw,t.yaw)*Math.min(1,dt*6)
      t.vehicle.pose(s.x,this.contactHeight(s.x,s.z)+.006,s.z,t.yaw,0,0,t.speed*dt*slow)
    }
    for(const p of this.pedestrians){
      p.d+=p.dir*dt*.86
      if(p.d<2||p.d>p.route.length-2){p.dir*=-1;p.d=THREE.MathUtils.clamp(p.d,2,p.route.length-2)}
      const s=sample(p.route,p.d,p.dir,p.route.road.w*.5+.4)
      p.person.group.position.set(s.x,g.height(s.x,s.z),s.z);p.person.group.rotation.y=s.yaw;p.person.animate(dt,'walk',.86)
    }
    const focus=this.driving?this.pos:this.foot
    const desiredYaw=this.heading+(this.driving?Math.atan2(this.dynamics.side,Math.max(3,Math.abs(this.speed)))*.35:0)
    this.camYaw=this.camReady?this.camYaw+angleDifference(desiredYaw,this.camYaw)*(1-Math.exp(-dt*5.5)):desiredYaw
    const a=(this.driving&&this.cameraMode!==2?this.camYaw:this.heading)+orbit
    const fx=Math.sin(a),fz=Math.cos(a),first=this.cameraMode===2,shoulder=this.cameraMode===1
    const pace=Math.min(1,Math.abs(this.speed)/29)
    const distance=this.driving?(shoulder?4.6:6.8+pace*1.0):(shoulder?2.6:4.5),height=this.driving?(shoulder?1.8:2.9+pace*.25):(shoulder?1.67:2.05)
    const focal=first?24:this.driving?31-pace*4:35
    if(this.lastDriving!==this.driving||!this.camReady){cam.setFocalLength(focal);this.w.e.post.cut();this.lastDriving=this.driving}else cam.setFocalLength(THREE.MathUtils.lerp(cam.getFocalLength(),focal,1-Math.exp(-dt*3)))
    this.w.e.post.focalMm=cam.getFocalLength()
    this.bob+=dt*(this.driving?Math.abs(this.speed)*2:1.8+this.footSpeed*4)
    const shake=this.driving?Math.min(.044,Math.abs(this.speed)*.0014)+this.impact:Math.min(.025,this.footSpeed*.012)
    this.avatar.group.visible=!this.driving&&!first
    this.w.e.post.motion=this.driving?Math.min(.005,Math.abs(this.speed)*.00017):first?Math.min(.0015,this.footSpeed*.0006):0
    this.w.e.post.focusAt=this.driving?8:4
    this.w.e.post.focus=0;this.w.e.post.grain=.003;this.w.e.post.sharpness=.16
    let back=distance
    for(;back>1.4;back-=.5){if(!this.obstacles.hits(focus.x-fx*back,focus.z-fz*back,0,.35,.35))break}
    this.cameraPosition.set(focus.x-fx*back+Math.cos(a)*(shoulder?.65:0),focus.y+height+Math.max(-.4,Math.min(1.8,-pitch*2.5)),focus.z-fz*back-Math.sin(a)*(shoulder?.65:0))
    if(first)this.cameraPosition.set(focus.x+fx*(this.driving?1.45:.12),focus.y+(this.driving?1.50:1.58),focus.z+fz*(this.driving?1.45:.12))
    this.cameraPosition.y+=Math.sin(this.bob)*shake
    this.cameraPosition.y=Math.max(this.cameraPosition.y,g.height(this.cameraPosition.x,this.cameraPosition.z)+1.1)
    const ahead=first?14:this.driving?4.0+pace*3:3.5
    this.cameraTarget.set(focus.x+fx*ahead,focus.y+(this.driving?1.0:1.55)+Math.sin(pitch)*ahead,focus.z+fz*ahead)
    if(!this.camReady){cam.position.copy(this.cameraPosition);this.camReady=true}else cam.position.lerp(this.cameraPosition,1-Math.exp(-dt*(this.driving?9:8)))
    cam.lookAt(this.cameraTarget)
    if(first)cam.rotateZ(Math.sin(this.bob*.5)*shake*.25)
    this.streets.update(focus.x,focus.z)
    this.speedout.textContent=this.driving?Math.round(Math.abs(this.speed)*3.6)+' km/h':'On foot'
    this.gearOut.textContent=this.driving?(this.gear<0?'R':String(this.gear)):''
    this.revs.style.setProperty('--rpm',this.driving?Math.min(100,this.rpm/6900*100)+'%':'0%')
    this.revs.hidden=!this.driving;this.gearOut.hidden=!this.driving
    this.status.textContent=this.driving?'W/S throttle · A/D steer · Space brake · Shift handbrake':'WASD walk · Shift jog'
    this.prompt.hidden=!this.driving&&Math.hypot(this.foot.x-this.pos.x,this.foot.z-this.pos.z)>3.5
    this.prompt.textContent=this.driving?'Exit car [F]':'Enter car [F]'
    const near=this.roads.nearest(focus.x,focus.z,0);this.street.textContent=near.segment?.road.n||'Lakeside streets'
    this.mapTimer+=dt;if(this.mapTimer>.12){this.mapTimer=0;this.drawMap(focus, a);if(!this.atlas.hidden)this.drawAtlas()}
    const target=REAL_PLACES[this.waypoint];this.routeStatus.textContent=target?target.name+' · '+Math.round(Math.hypot(focus.x-target.x,focus.z-target.z))+' m straight-line':''
  }
  private toggleAtlas(open=this.atlas.hidden){this.atlas.hidden=!open;if(open)this.drawAtlas()}
  private drawAtlas(){
    const c=this.atlasCanvas.getContext('2d')!,W=this.atlasCanvas.width,H=this.atlasCanvas.height,S=this.w.data.meta.near
    c.fillStyle='#18312c';c.fillRect(0,0,W,H);c.save();c.translate(W/2,H/2);c.scale(W/S,H/S);satelliteDraw(c,this.satellite,S);c.fillStyle='#14222130';c.fillRect(-S/2,-S/2,S,S)
    c.strokeStyle='#d4c0a6a0';c.lineCap='round';c.lineWidth=10
    for(const r of this.roads.segments){if(r.w<7)continue;c.beginPath();c.moveTo(r.ax,r.az);c.lineTo(r.bx,r.bz);c.stroke()}
    c.restore();const px=(x:number)=>W*(x/S+.5),py=(z:number)=>H*(z/S+.5)
    c.font='12px system-ui';c.textBaseline='middle';c.lineWidth=3
    REAL_PLACES.forEach((p,i)=>{const x=px(p.x),y=py(p.z);c.fillStyle=i===this.waypoint?'#ffd36e':'#f5ead0';c.beginPath();c.arc(x,y,i===this.waypoint?5:3.5,0,Math.PI*2);c.fill();c.strokeStyle='#18211c';c.strokeText(p.name,x+7,y-7);c.fillText(p.name,x+7,y-7)})
    const pos=this.driving?this.pos:this.foot;c.fillStyle='#48d6ff';c.beginPath();c.arc(px(pos.x),py(pos.z),5,0,Math.PI*2);c.fill()
  }
  private drawMap(focus:THREE.Vector3,a:number){
    const c=this.map.getContext('2d')!;const W=this.map.width,H=this.map.height,scale=.98
    c.clearRect(0,0,W,H);c.save();c.beginPath();c.arc(W/2,H/2,W/2-1,0,Math.PI*2);c.clip();c.fillStyle='#263631';c.fillRect(0,0,W,H)
    c.translate(W/2,H/2);c.rotate(Math.PI+a);c.scale(scale,scale);c.translate(-focus.x,-focus.z)
    satelliteDraw(c,this.satellite,this.w.data.meta.near);c.fillStyle='#10171933';c.fillRect(focus.x-150,focus.z-150,300,300);
    c.lineCap='round';c.strokeStyle='#9fa79c'
    for(const s of this.roads.segments){if(Math.hypot(s.ax-focus.x,s.az-focus.z)>150)continue;c.lineWidth=Math.max(1.4,s.w*.58);c.beginPath();c.moveTo(s.ax,s.az);c.lineTo(s.bx,s.bz);c.stroke()}
    const target=REAL_PLACES[this.waypoint];if(target){c.fillStyle='#ffd06a';c.beginPath();c.arc(target.x,target.z,5,0,Math.PI*2);c.fill();c.strokeStyle='#ffd06a';c.setLineDash([4,4]);c.lineWidth=1.4;c.beginPath();c.moveTo(focus.x,focus.z);c.lineTo(target.x,target.z);c.stroke();c.setLineDash([])}
    c.fillStyle='#dfcbaa';for(const t of this.traffic){const p=t.vehicle.group.position;c.fillRect(p.x-1.6,p.z-1.6,3.2,3.2)}
    c.restore();c.fillStyle='#f5f1df';c.beginPath();c.moveTo(W/2,H/2-9);c.lineTo(W/2-5,H/2+6);c.lineTo(W/2+5,H/2+6);c.closePath();c.fill()
  }
}
