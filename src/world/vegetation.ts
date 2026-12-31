import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { pbr } from '../gfx/shared'
import type { Synth } from './synth.worker'

/** Plant placement already comes from mapped land-cover, elevation, paths and local species. */
export function vegetation(data:Synth,quality:'low'|'medium'|'high') {
  const group=new THREE.Group();group.name='Mapped vegetation'
  const bark=pbr({color:0x625646,roughness:.96,vertexColors:false},{surface:'diffuseColor.rgb *= .8 + .2 * sin(vW.y * 7. + sin(vW.x * 31.) * 1.4);'})
  const leaves=pbr({color:0xffffff,roughness:.86,side:THREE.DoubleSide,vertexColors:true},{
    vertexMain:'transformed.x += sin(uTime * 1.3 + position.y * 7.) * position.y * position.y * .007;'
  })
  const v=new THREE.Vector3(),a=new THREE.Vector3(),b=new THREE.Vector3()
  function model(kind:number,high:boolean){
    let seed=237+kind*127
    const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
    const trunks:THREE.BufferGeometry[]=[]
    const cylinder=(start:THREE.Vector3,end:THREE.Vector3,r:number)=>{
      const dir=end.clone().sub(start)
      const geo=new THREE.CylinderGeometry(r*.35,r,dir.length(),high?7:5)
      geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize()))
      geo.translate(...start.clone().lerp(end,.5).toArray());trunks.push(geo)
    }
    const needle=kind===1,slender=kind===2
    cylinder(new THREE.Vector3(0,0,0),new THREE.Vector3(.008,.95,0),needle?.018:.023)
    const positions:number[]=[],normals:number[]=[],colors:number[]=[]
    const color=new THREE.Color()
    const count=needle?24:slender?19:22,leavesPer=high?95:25
    for(let i=0;i<count;i++){
      const t=i/(count-1),angle=6.283*(i*.382+rand()*.15)
      const y=needle?.23+t*.72:.46+t*.49
      const radi=needle?(.22*(1-t)+.025):slender?.065+Math.sin(t*Math.PI)*.045:.11+Math.sin(t*Math.PI)*.13
      const start=new THREE.Vector3(.008,y-.12,0),end=new THREE.Vector3(Math.cos(angle)*radi,y+.015,Math.sin(angle)*radi)
      cylinder(start,end,needle?.009*(1-t)+.003:.009)
      for(let j=0;j<leavesPer;j++){
        const az=rand()*Math.PI*2,zz=rand()*2-1,rr=Math.sqrt(1-zz*zz)*Math.cbrt(rand())
        const spread=needle?.095:slender?.09:.145
        v.set(end.x+Math.cos(az)*rr*spread,end.y+zz*spread*.7,end.z+Math.sin(az)*rr*spread)
        const theta=rand()*Math.PI*2
        a.set(Math.cos(theta),rand()*.9-.45,Math.sin(theta)).normalize()
        b.set(-a.z,rand()*.9-.45,a.x).normalize()
        const r=(high?.021:.057)*(0.8+rand()*.8)*(needle?.82:1.15)
        a.multiplyScalar(r);b.multiplyScalar(r*(needle?.47:.66))
        const normal=a.clone().cross(b).normalize()
        color.set(needle?0x415a36:slender?0x65794a:0x607d43).multiplyScalar(.68+rand()*.61)
        const pts=[v.clone().sub(a),v.clone().add(b),v.clone().add(a),v.clone().sub(b)]
        for(const k of [0,1,2,0,2,3]){
          positions.push(...pts[k].toArray());normals.push(...normal.toArray());colors.push(color.r,color.g,color.b)
        }
      }
    }
    const trunk=mergeGeometries(trunks)!;trunks.forEach(g=>g.dispose())
    const crown=new THREE.BufferGeometry()
    crown.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
    crown.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3))
    crown.setAttribute('color',new THREE.Float32BufferAttribute(colors,3))
    return {trunk,crown}
  }
  const nearMax=quality==='low'?28:quality==='high'?100:60,farMax=quality==='low'?180:quality==='high'?650:350
  const buckets=Array.from({length:6},(_,i)=>{
    const high=i<3,geometry=model(i%3,high),cap=high?nearMax:farMax
    const trunk=new THREE.InstancedMesh(geometry.trunk,bark,cap),crown=new THREE.InstancedMesh(geometry.crown,leaves,cap)
    trunk.castShadow=high;trunk.receiveShadow=true;crown.castShadow=high;crown.receiveShadow=true
    trunk.frustumCulled=crown.frustumCulled=false
    trunk.count=crown.count=0;group.add(trunk,crown)
    return {trunk,crown,cap}
  })
  const matrix=new THREE.Matrix4(),rot=new THREE.Quaternion(),scale=new THREE.Vector3(),position=new THREE.Vector3(),up=new THREE.Vector3(0,1,0),tint=new THREE.Color()
  let lastX=Infinity,lastZ=Infinity
  const update=(_dt:number,cam:THREE.PerspectiveCamera)=>{
    const x=cam.position.x,z=cam.position.z
    if(Math.hypot(x-lastX,z-lastZ)<13)return
    lastX=x;lastZ=z
    const radius=quality==='low'?150:quality==='high'?360:250,close=quality==='low'?36:55
    const half=data.meta.near/2,G=data.plantGrid,p=data.plants
    const byBucket:Array<Array<{i:number;d:number}>>=Array.from({length:6},()=>[])
    const loX=Math.max(0,Math.floor((x+half-radius)/128)),hiX=Math.min(G-1,Math.floor((x+half+radius)/128))
    const loZ=Math.max(0,Math.floor((z+half-radius)/128)),hiZ=Math.min(G-1,Math.floor((z+half+radius)/128))
    for(let j=loZ;j<=hiZ;j++)for(let k=loX;k<=hiX;k++){
      const cell=j*G+k
      for(let i=data.plantCells[cell]*6;i<data.plantCells[cell+1]*6;i+=6){
        const d=Math.hypot(p[i]-x,p[i+2]-z)
        if(d>radius)continue
        const species=Math.floor(p[i+5]),kind=species===1||species===2||species===7?1:species===3||species===5?2:0
        byBucket[(d<close?0:3)+kind].push({i,d})
      }
    }
    for(let k=0;k<buckets.length;k++){
      const bucket=buckets[k],rows=byBucket[k].sort((a,b)=>a.d-b.d).slice(0,bucket.cap)
      let j=0
      for(const {i} of rows){
        const species=Math.floor(p[i+5]),s=p[i+3]
        position.set(p[i],p[i+1],p[i+2])
        scale.set(s*(species===8?1.2:1),s,s*(species===8?1.2:1))
        rot.setFromAxisAngle(up,p[i+4]);matrix.compose(position,rot,scale)
        bucket.trunk.setMatrixAt(j,matrix);bucket.crown.setMatrixAt(j,matrix)
        tint.setScalar(.82+.18*(p[i+5]%1));bucket.crown.setColorAt(j,tint);j++
      }
      bucket.trunk.count=bucket.crown.count=j
      bucket.trunk.instanceMatrix.needsUpdate=bucket.crown.instanceMatrix.needsUpdate=true
      if(bucket.crown.instanceColor)bucket.crown.instanceColor.needsUpdate=true
    }
  }
  return {group,update,dispose(){for(const b of buckets){b.trunk.geometry.dispose();b.crown.geometry.dispose()}bark.dispose();leaves.dispose()}}
}
