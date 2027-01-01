import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { pbr } from '../gfx/shared'
import type { World } from './world'

/** Small architectural components with solid profiles, rather than painted-on façades.
 * All meshes are original, from the footprint-derived kit records written by town.ts. */
export class MeshBuilder {
  private pieces:THREE.BufferGeometry[]=[]
  private color=new THREE.Color()
  part(g:THREE.BufferGeometry,c:number,x:number,y:number,z:number,rx=0,ry=0,rz=0) {
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z)
    this.color.setHex(c)
    const n=g.getAttribute('position').count, colors=new Float32Array(n*3)
    for(let i=0;i<n;i++){colors[i*3]=this.color.r;colors[i*3+1]=this.color.g;colors[i*3+2]=this.color.b}
    g.setAttribute('color',new THREE.BufferAttribute(colors,3));this.pieces.push(g)
  }
  box(c:number,x:number,y:number,z:number,w:number,h:number,d:number,rz=0){this.part(new THREE.BoxGeometry(w,h,d),c,x,y,z,0,0,rz)}
  cyl(c:number,x:number,y:number,z:number,r1:number,r2:number,h:number,n=12,rx=0,rz=0){this.part(new THREE.CylinderGeometry(r1,r2,h,n),c,x,y,z,rx,0,rz)}
  ball(c:number,x:number,y:number,z:number,r:number,sx=1,sy=1,sz=1){const g=new THREE.SphereGeometry(r,12,8);g.scale(sx,sy,sz);this.part(g,c,x,y,z)}
  beam(c:number,a:THREE.Vector3,b:THREE.Vector3,r:number){const d=b.clone().sub(a),g=new THREE.CylinderGeometry(r,r,d.length(),7);g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()));const m=a.clone().lerp(b,.5);this.part(g,c,m.x,m.y,m.z)}
  done(){const result=mergeGeometries(this.pieces)!;this.pieces.forEach(g=>g.dispose());return result}
}
export const detailMaterial=()=>pbr({vertexColors:true,roughness:.86},{surface:`
  float isGlass=1.-smoothstep(.024,.045,max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b)));float grime=texture(uNoise,vW.xz*.47+vW.y*.09).r;
  float fleck=texture(uNoise,vW.xy*9.+vW.z*.77).g;
  diffuseColor.rgb*=.83+.28*grime+.07*fleck;
  roughnessFactor=mix(mix(.91,.44,uWetness*.65),.24,isGlass*.75);
  diffuseColor.rgb*=1.-uWetness*.19;`})

function kit(key:string){
  const a=new MeshBuilder(), wood=0x573023,dark=0x2f251d, brass=0xae8a4e
  const frame=(c:number,r=.07)=>{
    a.box(c,-.5, .5,.045,r,1.08,.14);a.box(c,.5,.5,.045,r,1.08,.14)
    a.box(c,0,0,.045,1.07,r,.16);a.box(c,0,1,.045,1.07,r,.16)
  }
  if(key.startsWith('win')){
    const ne=key==='winNewar',mud=key==='winMud',stone=key==='winStone',c=ne?wood:mud?0x2a2723:stone?0x295d72:0x9b9a8d
    a.box(0x25383c,0,.5,.019,.95,.98,.018)
    frame(c,ne?.12:.07)
    a.box(ne?dark:0xbab2a1,0,-.035,.09,1.22,.075,.25)
    if(ne){for(let i=-2;i<=2;i++)a.box(wood,i*.18,.5,.105,.035,.9,.035);for(let i=1;i<=5;i++)a.box(wood,0,i/6,.115,.93,.035,.035)
      for(const x of [-.48,.48])for(let y=.1;y<.95;y+=.17)a.ball(0x754a32,x,y,.12,.04,1,1,.6)
      a.box(dark,0,1.07,.13,1.27,.11,.28);a.box(wood,0,-.12,.07,1.16,.11,.19)
    } else {a.box(c,0,.5,.07,.05,.95,.06);a.box(c,0,.58,.07,.95,.045,.06);if(mud)a.box(c,0,1.04,.065,1.2,.16,.1)}
  } else if(key==='door'||key==='doorNewar'){
    const c=key==='doorNewar'?wood:0x595044; a.box(dark,0,.5,.045,1,1,.10);frame(c,.09)
    for(const x of [-.23,.23])for(const y of [.23,.68]){
      a.box(c,x,y,.112,.4,.39,.04);a.box(0x49382b,x,y,.136,.31,.30,.02)
    }
    a.ball(brass,.11,.48,.17,.037);a.box(0x777166,0,-.025,.13,1.2,.05,.35)
    if(key==='doorNewar')a.box(wood,0,1.07,.13,1.25,.11,.30)
  } else if(key==='shutter'){
    a.box(0x597276,0,.48,.035,1,.96,.08)
    for(let i=1;i<19;i++)a.box(i%3===0?0x6c7776:0x465a60,0,i/20,.092,1,.018,.02)
    frame(0x414346,.045);a.box(0x929084,0,1.03,.13,1.1,.1,.3)
  } else if(key==='balcony'){
    a.box(0xb4aa99,0,-.075,.42,1.04,.15,.89);a.box(0x777a75,0,.91,.82,1.05,.055,.045)
    for(let i=0;i<9;i++)a.box(0x545853,-.48+i*.12,.46,.82,.017,.88,.025)
    for(const x of [-.5,.5]){a.box(0x535853,x,.91,.43,.035,.045,.81);for(let z=.13;z<.85;z+=.17)a.box(0x535853,x,.46,z,.025,.88,.022)}
    a.box(0x8b8580,0,.01,.02,1.02,.10,.13)
  } else if(key==='awning'){
    a.box(0x544c3d,0,.04,.08,1.04,.10,.18)
    a.part(new THREE.BoxGeometry(1,.04,1.25),0x726b51,0,-.11,.58,-.20)
    a.box(0x615a46,0,-.235,1.17,1.04,.19,.05)
    for(const x of [-.48,.48])a.beam(0x535047,new THREE.Vector3(x,-.43,.03),new THREE.Vector3(x,-.1,1.1),.023)
  } else if(key==='tank'){
    a.cyl(0x262b29,0,.64,0,.49,.52,1.19,20)
    for(let i=.15;i<1.15;i+=.2)a.cyl(0x343b36,0,i,0,.525,.525,.045,20)
    a.cyl(0x394039,0,1.27,0,.34,.45,.13,20);a.cyl(0x1b211e,0,1.37,0,.16,.16,.06)
    a.box(0xa6a29a,0,.05,0,1.13,.1,1.14)
  } else if(key==='rebar'){
    a.box(0xaaa69c,0,.2,0,.25,.4,.25)
    for(const x of [-.08,.08])for(const z of [-.08,.08])a.cyl(0x805743,x,.7,z,.013,.013,1.32,5)
    for(const y of [.5,.82,1.1])a.box(0x8d6452,0,y,0,.19,.025,.19)
  } else if(key==='firewood'){
    for(let j=0;j<4;j++)for(let i=0;i<6;i++){
      const x=(i-2.5)*.15,y=j*.13+.085,z=(i%2)*.025
      a.cyl(i%2?0x6d4d33:0x887050,x,y,z,.064,.093,.52,6,Math.PI/2)
      a.cyl(0xa08a63,x,y,.274+z,.066,.066,.008,6,Math.PI/2)
    }
  } else if(key==='strut'){
    a.box(wood,0,.18,.02,.14,.37,.19);a.beam(wood,new THREE.Vector3(0,.16,.04),new THREE.Vector3(0,1.14,.68),.085)
    a.box(dark,0,1.1,.63,.22,.15,.32)
  } else if(key==='pole'){
    a.cyl(0x696e65,0,1.5,0,.028,.045,3,8)
    a.box(0xb1aca2,0,2.73,0,.5,.05,.055)
    for(const x of [-.21,.21])a.cyl(0x665749,x,2.8,0,.035,.045,.12,8)
  } else if(key==='laundry'){
    for(const x of [-1,1])a.cyl(0x6d7168,x,1,0,.022,.022,2,8)
    a.box(0xb7b7ad,0,1.82,0,2,.018,.018)
    for(let i=0;i<4;i++)a.box([0xb6c4c0,0xb87c6d,0x657986,0xd4c7aa][i],-.76+i*.49,1.54-(i%2)*.08,.02,.39,.55+(i%2)*.15,.028)
  } else if(key==='solar'){
    a.box(0x564f44,0,.12,0,1.7,.15,1.15)
    a.part(new THREE.BoxGeometry(1.65,.09,1.15),0x404d5b,0,.32,0,.35)
    for(let i=0;i<5;i++)a.box(0x83929a,-.65+i*.32,.39,0,.014,.025,1.12)
  } else return null
  return a.done()
}
export function architecture(w:World){
  const group=new THREE.Group();group.name='Architectural details'
  const material=detailMaterial(),dummy=new THREE.Object3D(),color=new THREE.Color()
  const kits=Object.entries(w.data.town.kits).flatMap(([name,a])=>{
    const geo=kit(name);if(!geo)return []
    const cap=Math.min(a.length/8,w.e.quality==='low'?850:w.e.quality==='medium'?1700:3000)
    const mesh=new THREE.InstancedMesh(geo,material,cap);mesh.count=0;mesh.castShadow=true;mesh.receiveShadow=true;mesh.frustumCulled=false
    group.add(mesh);return [{mesh,a,cap}]
  })
  let lx=Infinity,lz=Infinity
  function update(_dt:number,cam:THREE.PerspectiveCamera){
    const x=cam.position.x,z=cam.position.z
    if(Math.hypot(x-lx,z-lz)<9)return;lx=x;lz=z
    const radius=w.e.quality==='low'?80:w.e.quality==='medium'?135:200
    for(const {mesh,a,cap} of kits){
      const rows:{i:number;d:number}[]=[]
      for(let i=0;i<a.length;i+=8){const d=(x-a[i])**2+(z-a[i+2])**2;if(d<radius*radius)rows.push({i,d})}
      rows.sort((a,b)=>a.d-b.d)
      let j=0
      for(const {i} of rows.slice(0,cap)){
        dummy.position.set(a[i],a[i+1],a[i+2]);dummy.rotation.set(0,a[i+3],0);dummy.scale.set(a[i+4],a[i+5],a[i+6]);dummy.updateMatrix()
        mesh.setMatrixAt(j,dummy.matrix);color.setScalar(.83+a[i+7]*.17);mesh.setColorAt(j++,color)
      }
      mesh.count=j;mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
    }
  }
  return {group,update,dispose(){for(const {mesh} of kits){mesh.geometry.dispose();mesh.dispose()}material.dispose()}}
}
