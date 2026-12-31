import * as THREE from 'three'
import { pbr,patch } from '../gfx/shared'

/** Original compact hatchback. Curved body surfaces, metallic paint, glass,
 * separate wheel hubs, rubber tyres and light lenses, metre-scale geometry. */
type Station=[number,number,number,number]
function loft(stations:Station[]){
  const verts:number[]=[],idx:number[]=[],uv:number[]=[]
  const ring=[[-.70,0],[-1,.24],[-1,.65],[-.88,.91],[-.56,1],[.56,1],[.88,.91],[1,.65],[1,.24],[.70,0]]
  for(let j=0;j<stations.length;j++){
    const [z,w,y,h]=stations[j]
    for(let i=0;i<ring.length;i++){verts.push(ring[i][0]*w,y+ring[i][1]*h,z);uv.push(i/ring.length,j/(stations.length-1))}
  }
  const n=ring.length
  for(let j=0;j<stations.length-1;j++)for(let i=0;i<n;i++){const a=j*n+i,b=j*n+(i+1)%n;idx.push(a,a+n,b,b,a+n,b+n)}
  for(let i=1;i<n-1;i++){idx.push(0,i,i+1);const a=(stations.length-1)*n;idx.push(a,a+i+1,a+i)}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return g
}
const BODY=loft([[-2.02,.73,.36,.40],[-1.89,.89,.30,.52],[-1.60,.93,.28,.58],[-.95,.91,.30,.55],[.75,.92,.29,.54],[1.52,.90,.30,.49],[1.94,.79,.35,.39],[2.03,.68,.41,.29]])
const CABIN=loft([[-1.62,.67,.78,.08],[-1.30,.76,.81,.43],[-.86,.73,.83,.65],[-.62,.71,.84,.66],[.30,.68,.83,.67],[.51,.68,.83,.61],[1.12,.72,.80,.10]])
const ROOF=loft([[-.95,.62,1.43,.047],[-.62,.65,1.48,.065],[.30,.63,1.48,.06],[.50,.59,1.43,.04]])
const wheelGeo=new THREE.CylinderGeometry(.31,.31,.205,24,1);wheelGeo.rotateZ(Math.PI/2)
const rimGeo=new THREE.CylinderGeometry(.191,.191,.215,18);rimGeo.rotateZ(Math.PI/2)
const ringGeo=new THREE.TorusGeometry(.246,.055,6,24);ringGeo.rotateY(Math.PI/2)
const dark=pbr({color:0x17191b,roughness:.88}), rubber=pbr({color:0x202223,roughness:.92})
const metal=pbr({color:0xa0a4a3,metalness:.79,roughness:.29}), glass=pbr({color:0x18262e,metalness:.42,roughness:.16,envMapIntensity:1.35})
const head=pbr({color:0xe4edeb,emissive:0xe1f5f0,emissiveIntensity:.31,roughness:.18})
const tail=pbr({color:0x8e1817,emissive:0xdd1713,emissiveIntensity:.23,roughness:.23})
const white=pbr({color:0xe5e1d3,roughness:.48})
const boxGeometry=new THREE.BoxGeometry(1,1,1)
function box(parent:THREE.Object3D,mat:THREE.Material,x:number,y:number,z:number,w:number,h:number,l:number){
  const m=new THREE.Mesh(boxGeometry,mat);m.position.set(x,y,z);m.scale.set(w,h,l);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m
}
export class Vehicle {
  readonly group=new THREE.Group()
  readonly chassis=new THREE.Group()
  readonly wheels:THREE.Group[]=[]
  private paint:THREE.MeshPhysicalMaterial
  constructor(color:number,detail=true){
    this.group.name='Original compact hatchback';this.group.add(this.chassis)
    this.paint=patch(new THREE.MeshPhysicalMaterial({color,metalness:.52,roughness:.29,clearcoat:.9,clearcoatRoughness:.15,side:THREE.DoubleSide}),{surface:`float dust=texture(uNoise,vW.xz*5.7+vW.y*2.).r;float spray=smoothstep(.57,.77,dust)*.4;float micro=texture(uNoise,vW.xz*61.+vW.y*10.).g;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.15,.12,.09),spray*.14);roughnessFactor=clamp(mix(.30,.17,uWetness)+spray*.4+(micro-.5)*.08,.11,.8);`})
    for(const [geo,mat] of [[BODY,this.paint],[CABIN,glass],[ROOF,this.paint]] as const){
      const m=new THREE.Mesh(geo,mat);m.castShadow=true;m.receiveShadow=true;this.chassis.add(m)
    }
    for(const x of [-1,1]){
      box(this.chassis,dark,x*.758,1.13,-.19,.045,.57,.08)
      box(this.chassis,this.paint,x*.72,1.02,.71,.07,.47,.095).rotation.x=-.50
      box(this.chassis,this.paint,x*.94,.96,.67,.19,.135,.22)
      box(this.chassis,glass,x*1.02,.97,.61,.025,.10,.18)
      box(this.chassis,dark,x*.92,.38,0,.06,.105,2.35)
      box(this.chassis,head,x*.61,.64,1.989,.43,.20,.09).rotation.y=x*.16
      box(this.chassis,tail,x*.66,.64,-1.928,.30,.20,.105).rotation.y=-x*.12
      box(this.chassis,metal,x*.914,.75,-.46,.055,.038,.22)
      box(this.chassis,metal,x*.914,.75,.46,.055,.038,.22)
    }
    box(this.chassis,dark,0,.39,2.035,1.39,.16,.10)
    box(this.chassis,dark,0,.47,2.048,.82,.185,.05)
    box(this.chassis,metal,0,.50,2.078,.64,.029,.018)
    box(this.chassis,white,0,.37,2.06,.36,.105,.03)
    box(this.chassis,dark,0,.34,-1.96,1.35,.13,.135)
    box(this.chassis,white,0,.57,-2.02,.37,.11,.025)
    box(this.chassis,tail,0,.99,-1.57,.49,.035,.042)
    for(const z of [-1.23,1.25])for(const x of [-.84,.84]){
      const pivot=new THREE.Group();pivot.position.set(x,.31,z);this.group.add(pivot)
      const axle=new THREE.Group();pivot.add(axle)
      for(const [geo,mat] of [[wheelGeo,rubber],[rimGeo,metal],[ringGeo,dark]] as const){const m=new THREE.Mesh(geo,mat);m.castShadow=true;m.receiveShadow=true;axle.add(m)}
      if(detail)for(let i=0;i<5;i++){const angle=i/5*Math.PI*2;const m=box(axle,dark,Math.sign(x)*.111,Math.sin(angle)*.087,Math.cos(angle)*.087,.019,.052,.11);m.rotation.x=-angle}
      this.wheels.push(pivot)
    }
  }
  pose(x:number,y:number,z:number,yaw:number,steer:number,roll:number,travel:number){
    this.group.position.set(x,y,z);this.group.rotation.y=yaw
    this.chassis.rotation.z=roll;this.chassis.rotation.x*=.9
    this.wheels.forEach((p,i)=>{p.rotation.y=i>=2?steer:0;p.children[0].rotation.x+=travel/.31})
  }
}
