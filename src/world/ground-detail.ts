import * as THREE from 'three'
import { pbr } from '../gfx/shared'
import type { World } from './world'

/** Local detail ring: thousands of individual blade clusters and weathered stones
 * fill the foreground without covering roads, mapped buildings or water. */
export function groundDetail(w:World){
  const group=new THREE.Group();group.name='Ground cover and stones'
  const low=w.e.quality==='low',cap=low?1500:w.e.quality==='high'?8500:4500,radius=low?25:42
  const positions:number[]=[],colors:number[]=[],col=new THREE.Color()
  let seed=59372;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  for(let i=0;i<8;i++){
    const theta=rng()*Math.PI*2,x=(rng()-.5)*.13,z=(rng()-.5)*.13,h=.13+rng()*.25,ww=.019+rng()*.022
    const dx=Math.cos(theta)*ww,dz=Math.sin(theta)*ww, bx=Math.sin(theta)*h*.20,bz=-Math.cos(theta)*h*.20
    const verts=[[x-dx,0,z-dz],[x+dx,0,z+dz],[x+dx*.48+bx*.55,h*.58,z+dz*.48+bz*.55],[x-dx*.48+bx*.55,h*.58,z-dz*.48+bz*.55],[x+bx,h,z+bz]]
    for(const j of [0,1,2,0,2,3,3,2,4]){
      positions.push(...verts[j]);col.setHex(j<2?0x54603a:j===4?0x99a665:0x76894c);colors.push(col.r,col.g,col.b)
    }
  }
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.computeVertexNormals()
  const gm=pbr({vertexColors:true,side:THREE.DoubleSide,roughness:.94},{vertexMain:'transformed.x += sin(uTime*2.0+position.y*7.) * position.y * position.y * .55;'})
  const grass=new THREE.InstancedMesh(geo,gm,cap);grass.count=0;grass.receiveShadow=true;grass.frustumCulled=false
  const stoneGeo=new THREE.IcosahedronGeometry(1,1),a=stoneGeo.getAttribute('position')
  for(let i=0;i<a.count;i++){const x=a.getX(i),y=a.getY(i),z=a.getZ(i);const k=.78+.17*Math.sin(x*13+z*8+y*4);a.setXYZ(i,x*k,y*k,z*k)}
  stoneGeo.computeVertexNormals()
  const sm=pbr({color:0x928976,roughness:.97},{surface:'diffuseColor.rgb *= .66+.46*texture(uNoise,vW.xz*9.+vW.y*8.).r;'})
  const stones=new THREE.InstancedMesh(stoneGeo,sm,low?300:900);stones.receiveShadow=true;stones.castShadow=!low;stones.count=0;stones.frustumCulled=false
  group.add(grass,stones)
  const dummy=new THREE.Object3D(),g=w.ground,n=w.data.n,half=w.data.meta.near/2
  let lastX=Infinity,lastZ=Infinity
  function update(_dt:number,cam:THREE.PerspectiveCamera){
    const x=cam.position.x,z=cam.position.z;if(Math.hypot(x-lastX,z-lastZ)<6)return
    lastX=x;lastZ=z;let gc=0,rc=0
    const spacing=low?.82:w.e.quality==='high'?.47:.67
    const startX=Math.floor((x-radius)/spacing),startZ=Math.floor((z-radius)/spacing),endX=Math.ceil((x+radius)/spacing),endZ=Math.ceil((z+radius)/spacing)
    const hash=(i:number,j:number)=>{const h=Math.sin(i*127.1+j*311.7)*43758.5453;return h-Math.floor(h)}
    for(let iz=startZ;iz<endZ;iz++)for(let ix=startX;ix<endX;ix++){
      const r=hash(ix,iz),px=(ix+r)*spacing,pz=(iz+hash(iz,ix))*spacing
      if((px-x)**2+(pz-z)**2>radius*radius||Math.abs(px)>=half-2||Math.abs(pz)>=half-2)continue
      const i=Math.max(0,Math.min(n-1,Math.floor((px/(half*2)+.5)*n))),j=Math.max(0,Math.min(n-1,Math.floor((pz/(half*2)+.5)*n)))
      const cover=w.data.cover[j*n+i],road=Math.max(g.at(px,pz,1),g.at(px,pz,2)),built=g.at(px,pz,3)
      if(road>.10||built>.10||cover===8||cover===9)continue
      const y=g.height(px,pz),slope=g.slope(px,pz,1)
      if(Math.hypot(...slope)>.7)continue
      const paint=cover===1||cover===2||cover===3||cover===4||cover===10
      dummy.position.set(px,y-.025,pz);dummy.rotation.set(0,r*Math.PI*2,0)
      const patch=hash(Math.floor(ix/6),Math.floor(iz/6))
      if(paint&&gc<cap&&r<(.30+patch*.62)&&w.id!=='khumbu'){
        const scale=(.48+r*.90)*(w.id==='kagbeni'?.60:1)
        dummy.scale.set(scale,scale*(.68+patch*.6),scale);dummy.updateMatrix()
        grass.setMatrixAt(gc,dummy.matrix);col.setRGB(.8+patch*.18,.76+patch*.22,.59+patch*.32);grass.setColorAt(gc++,col)
      }else if(rc<stones.instanceMatrix.count&&r>.92){
        const s=.035+hash(ix+2,iz+3)**2*.23;dummy.scale.set(s*(1+r*.6),s*.45,s);dummy.position.y=y+s*.2;dummy.rotation.set(.18*r,r*6,.3*r);dummy.updateMatrix()
        stones.setMatrixAt(rc,dummy.matrix);col.setScalar(.61+patch*.36);stones.setColorAt(rc++,col)
      }
    }
    grass.count=gc;stones.count=rc;grass.instanceMatrix.needsUpdate=stones.instanceMatrix.needsUpdate=true
    if(grass.instanceColor)grass.instanceColor.needsUpdate=true;if(stones.instanceColor)stones.instanceColor.needsUpdate=true
  }
  return {group,update,dispose(){geo.dispose();stoneGeo.dispose();gm.dispose();sm.dispose();grass.dispose();stones.dispose()}}
}
