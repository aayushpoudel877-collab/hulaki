import * as THREE from 'three'
import { pbr,patch } from '../gfx/shared'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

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
// Sculpted original touring coupé. Interpolated longitudinal sections and
// rounded cross sections retain highlights instead of faceted box silhouettes.
function sculpt(stations:Station[],arches=false){
  const pts=new THREE.CatmullRomCurve3(stations.map(([z,w,y,h])=>new THREE.Vector3(z,w,y)) ,false,'centripetal')
  const heights=new THREE.CatmullRomCurve3(stations.map(([z,w,y,h])=>new THREE.Vector3(z,h,0)),false,'centripetal')
  const shape=new THREE.CatmullRomCurve3([[-.72,0],[-.96,.10],[-1,.32],[-.97,.66],[-.86,.91],[-.58,1],[0,1.025],[.58,1],[.86,.91],[.97,.66],[1,.32],[.96,.10],[.72,0],[0,-.04]].map(([x,y])=>new THREE.Vector3(x,y,0)),true,'centripetal')
  const verts:number[]=[],uv:number[]=[],idx:number[]=[],n=48,m=64
  for(let j=0;j<=m;j++){
    const t=j/m,p=pts.getPoint(t),h=heights.getPoint(t).y
    for(let i=0;i<n;i++){
      const q=shape.getPoint(i/n),x=q.x*p.y,z=p.x
      let y=p.z+q.y*h
      if(arches&&Math.abs(q.x)>.69){const d=Math.min(Math.abs(z-1.36),Math.abs(z+1.34));if(d<.42)y=Math.max(y,.335+Math.sqrt(.42*.42-d*d)*THREE.MathUtils.smoothstep(Math.abs(q.x),.69,.93))}
      verts.push(x,y,z);uv.push(i/n,t)
    }
  }
  for(let j=0;j<m;j++)for(let k=0;k<n;k++){const a=j*n+k,b=j*n+(k+1)%n;idx.push(a,a+n,b,b,a+n,b+n)}
  for(let k=1;k<n-1;k++){idx.push(0,k,k+1);const a=m*n;idx.push(a,a+k+1,a+k)}
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(idx);geo.computeVertexNormals();return geo
}
const SPORT=sculpt([[-2.22,.76,.31,.40],[-2.12,.96,.25,.51],[-1.74,1.01,.22,.63],[-1.34,1.04,.23,.66],[-.65,.97,.22,.59],[.30,.95,.22,.55],[1.30,1.03,.22,.57],[1.80,.99,.23,.49],[2.13,.90,.27,.36],[2.22,.78,.31,.25]],true)
const SPORT_GLASS=sculpt([[-1.72,.71,.78,.03],[-1.28,.82,.78,.25],[-.83,.77,.79,.50],[-.38,.71,.80,.62],[.20,.70,.80,.60],[.56,.76,.78,.43],[1.12,.80,.77,.035]])
const SPORT_ROOF=sculpt([[-.86,.69,1.22,.06],[-.52,.70,1.37,.065],[-.15,.69,1.41,.055],[.23,.68,1.36,.06],[.48,.67,1.23,.045]])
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
  private brakeLamp:ReturnType<typeof pbr>|null=null
  private reverseLamp:THREE.MeshStandardMaterial|null=null
  private hero:boolean
  private spin=0
  modelReady=false
  private wheelBaseY:number[]=[]
  private radius=.335
  private installedBrake:THREE.MeshStandardMaterial[]=[]
  private installedSteer:THREE.Object3D|null=null
  private installedDoors:THREE.Object3D[]=[]
  private doorOpen=0
  private doorTarget=0
  private doorBase:THREE.Quaternion[]=[]
  constructor(color:number,detail=true){
    this.hero=detail;this.group.name=detail?'Hulaki R1 touring coupé':'Original compact hatchback';this.group.add(this.chassis)
    this.paint=patch(new THREE.MeshPhysicalMaterial({color,metalness:.52,roughness:.29,clearcoat:.9,clearcoatRoughness:.15,side:THREE.DoubleSide}),{surface:`float dust=texture(uNoise,vW.xz*5.7+vW.y*2.).r;float spray=smoothstep(.57,.77,dust)*.4;float micro=texture(uNoise,vW.xz*61.+vW.y*10.).g;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.15,.12,.09),spray*.14);roughnessFactor=clamp(mix(.30,.17,uWetness)+spray*.4+(micro-.5)*.08,.11,.8);`})
    if(detail){this.sport();return}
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
  /** Licensed production glTF: original concept car, not extracted from a game.
   * Each wheel is re-parented to our own independently suspended steering pivot. */
  async loadDetailed(base:string){
    try{
      const loader=new GLTFLoader(),gltf=await loader.loadAsync(base+'data/city/hero-car.glb')
      const model=gltf.scene,scale=.95
      const names=['WheelRearR','WheelRearL','WheelFrontR','WheelFrontL']
      const wheelNodes=names.map(n=>model.getObjectByName(n))
      if(wheelNodes.some(n=>!n))throw Error('Wheel nodes missing')
      model.scale.setScalar(scale);model.position.z=-.081*scale;model.updateMatrixWorld(true)
      const bounds=new THREE.Box3().setFromObject(model)
      if(bounds.isEmpty()||bounds.max.y-bounds.min.y<.7||bounds.max.z-bounds.min.z<3)throw Error('Unexpected car dimensions')
      model.position.y-=bounds.min.y;model.updateMatrixWorld(true)
      const offsets=wheelNodes.map(n=>n!.getWorldPosition(new THREE.Vector3()))
      const importedBrake:THREE.MeshStandardMaterial[]=[]
      model.traverse(o=>{
        if(!(o instanceof THREE.Mesh))return
        o.castShadow=true;o.receiveShadow=true
        const list=Array.isArray(o.material)?o.material:[o.material]
        for(const m of list)if(m instanceof THREE.MeshStandardMaterial){
          const n=m.name.toLowerCase()
          if(n.includes('license')){m.map=null;m.color.set(0xd9d5c8);m.roughness=.65;m.metalness=0}
          if(n.includes('paint')){m.color.set(n.includes('2')?0x202527:0x88433b);m.metalness=.38;m.roughness=.32;m.envMapIntensity=.80}
          if(n.includes('brakelight')&&!importedBrake.includes(m)){importedBrake.push(m);m.emissive.set(0xb82113);m.emissiveIntensity=.25}
          if(n.includes('glass')&&m instanceof THREE.MeshPhysicalMaterial){m.roughness=.13;m.transmission=.35;m.color.set(0x8c969b)}
          m.needsUpdate=true
        }
      })
      // Remove the plate texture containing a source logo. The license is retained in credits.
      this.chassis.clear();for(const w of this.wheels)this.group.remove(w);this.wheels.length=0
      this.chassis.add(model);this.radius=.384*scale;this.wheelBaseY=[]
      this.installedBrake=importedBrake;this.brakeLamp=null;this.reverseLamp=null
      for(let i=0;i<4;i++){
        const wheel=wheelNodes[i]!,pivot=new THREE.Group(),axle=new THREE.Group()
        wheel.removeFromParent()
        // glTF wheel mesh axes are transverse X; the sample's display steering is neutralised.
        wheel.position.set(0,0,0);wheel.quaternion.identity();wheel.scale.setScalar(scale)
        pivot.position.copy(offsets[i]);pivot.add(axle);axle.add(wheel);this.group.add(pivot)
        this.wheelBaseY.push(offsets[i].y);this.wheels.push(pivot)
      }
      this.installedSteer=model.getObjectByName('InteriorSteeringCylinder')??null
      this.installedDoors=['BodyDoorLColor1','BodyDoorRColor1'].flatMap(n=>{const p=model.getObjectByName(n);return p?[p]:[]})
      this.doorBase=this.installedDoors.map(p=>p.quaternion.clone())
      this.modelReady=true;this.group.name='Detailed touring concept · licensed glTF'
      return true
    }catch(e){console.warn('Detailed vehicle unavailable; retaining original fallback.',e);return false}
  }
  setDoor(open:boolean){this.doorTarget=open?1:0}
  animateDoor(dt:number){this.doorOpen=THREE.MathUtils.lerp(this.doorOpen,this.doorTarget,1-Math.exp(-dt*7))
    this.installedDoors.forEach((p,i)=>{p.quaternion.copy(this.doorBase[i]);p.rotateZ((i===0?1:-1)*this.doorOpen*.85)})
  }
  private sport(){
    const mesh=(geo:THREE.BufferGeometry,mat:THREE.Material,parent=this.chassis)=>{const m=new THREE.Mesh(geo,mat);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m}
    const tint=new THREE.MeshPhysicalMaterial({color:0x14232e,metalness:.32,roughness:.13,clearcoat:1,clearcoatRoughness:.08,envMapIntensity:1.7,side:THREE.DoubleSide})
    mesh(SPORT,this.paint);mesh(SPORT_GLASS,tint);mesh(SPORT_ROOF,this.paint)
    const trim=pbr({color:0x151a1c,metalness:.22,roughness:.34})
    const spark=pbr({color:0xf6f5e8,emissive:0xfaf4ce,emissiveIntensity:.77,roughness:.15})
    this.brakeLamp=tail.clone();this.reverseLamp=head.clone()
    const badge=pbr({color:0xa8b4b6,metalness:.92,roughness:.2})
    for(const x of [-1,1]){
      const pillar=box(this.chassis,trim,x*.756,1.10,-.34,.045,.53,.11);pillar.rotation.z=-x*.17
      const a=box(this.chassis,this.paint,x*.805,1.01,.71,.065,.34,.15);a.rotation.x=-.64
      box(this.chassis,trim,x*.94,.29,0,.13,.13,2.18)
      box(this.chassis,this.paint,x*.99,.88,.64,.27,.13,.25).rotation.y=x*.17
      box(this.chassis,tint,x*1.102,.89,.58,.035,.085,.17)
      box(this.chassis,trim,x*.981,.66,-.45,.024,.065,.27)
      const lamp=box(this.chassis,trim,x*.65,.57,2.117,.48,.13,.11);lamp.rotation.y=x*.24
      box(this.chassis,spark,x*.65,.59,2.174,.44,.043,.038).rotation.y=x*.24
      box(this.chassis,head,x*.72,.535,2.15,.28,.048,.052).rotation.y=x*.24
      box(this.chassis,this.brakeLamp,x*.65,.64,-2.134,.57,.080,.065).rotation.y=-x*.18
      box(this.chassis,this.reverseLamp,x*.42,.54,-2.158,.085,.039,.04)
      box(this.chassis,trim,x*.69,.34,2.127,.42,.18,.10)
      box(this.chassis,metal,x*.72,.33,-2.157,.20,.093,.13)
      box(this.chassis,trim,x*.72,.33,-2.226,.15,.057,.018)
      box(this.chassis,trim,x*.76,.81,-1.91,.075,.13,.24)
    }
    box(this.chassis,trim,0,.36,2.18,1.03,.17,.055)
    for(let i=0;i<8;i++)box(this.chassis,trim,0,.29+i*.021,2.215,1.0,.010,.023)
    box(this.chassis,trim,0,.235,2.14,1.68,.055,.30)
    box(this.chassis,badge,0,.64,2.199,.10,.038,.018)
    box(this.chassis,white,0,.36,-2.211,.36,.115,.019)
    box(this.chassis,trim,0,.27,-2.15,1.60,.11,.23)
    for(let k=-2;k<=2;k++)box(this.chassis,trim,k*.23,.245,-2.24,.035,.13,.29)
    box(this.chassis,this.paint,0,.92,-1.93,1.77,.065,.34).rotation.x=.10
    box(this.chassis,this.brakeLamp,0,.86,-1.99,.58,.028,.035)
    const tyre=new THREE.CylinderGeometry(.335,.335,.235,40,1);tyre.rotateZ(Math.PI/2)
    const shoulder=new THREE.TorusGeometry(.287,.048,10,40);shoulder.rotateY(Math.PI/2)
    const barrel=new THREE.CylinderGeometry(.245,.245,.247,40);barrel.rotateZ(Math.PI/2)
    const disc=new THREE.CylinderGeometry(.192,.192,.253,28);disc.rotateZ(Math.PI/2)
    const caliper=pbr({color:0xa53d2a,roughness:.46,metalness:.35})
    for(const z of [-1.34,1.36])for(const x of [-.91,.91]){
      const pivot=new THREE.Group();pivot.position.set(x,.335,z);this.group.add(pivot)
      const axle=new THREE.Group();pivot.add(axle);mesh(tyre,rubber,axle);mesh(barrel,trim,axle);mesh(disc,metal,axle)
      const edge=mesh(shoulder,rubber,axle);edge.position.x=Math.sign(x)*.081
      const rim=new THREE.TorusGeometry(.217,.018,9,40);rim.rotateY(Math.PI/2);const r=mesh(rim,badge,axle);r.position.x=Math.sign(x)*.133
      for(let i=0;i<10;i++){const a=i*Math.PI/5;const spoke=box(axle,badge,Math.sign(x)*.14,Math.sin(a)*.125,Math.cos(a)*.125,.023,.033,.157);spoke.rotation.x=-a}
      const hub=new THREE.CylinderGeometry(.062,.062,.04,20);hub.rotateZ(Math.PI/2);const h=mesh(hub,badge,axle);h.position.x=Math.sign(x)*.142
      box(pivot,caliper,Math.sign(x)*.12,.135,-.06,.045,.09,.075)
      this.wheels.push(pivot)
    }
  }
  pose(x:number,y:number,z:number,yaw:number,steer:number,roll:number,travel:number,pitch=0,heave=0,braking=false,reversing=false,wheelOffsets?:number[]){
    this.group.position.set(x,y,z);this.group.rotation.y=yaw
    this.chassis.rotation.z=roll;this.chassis.rotation.x=pitch;this.chassis.position.y=heave
    this.spin+=travel/(this.modelReady?this.radius:this.hero?.335:.31)
    this.wheels.forEach((p,i)=>{p.position.y=(this.modelReady?this.wheelBaseY[i]:(this.hero?.335:.31))+(wheelOffsets?.[i]??0);p.rotation.y=i>=2?steer:0;p.children[0].rotation.x=this.spin})
    if(this.brakeLamp)this.brakeLamp.emissiveIntensity=braking?2.1:.30
    if(this.reverseLamp)this.reverseLamp.emissiveIntensity=reversing?.85:0
    for(const m of this.installedBrake)m.emissiveIntensity=braking?2.0:.23
    if(this.installedSteer)this.installedSteer.rotation.y=-steer*2.7
  }
}
