import * as THREE from 'three'
import { pbr } from '../gfx/shared'

type Part = {name:string;kind:string;tex:string;norm:string|null;two:boolean;n:number;tri:number;lo:number[];ext:number[];uv0:number[];uvs:number[];pos:number;nor:number;uv:number;bi:number;bw:number;idx:number}
type Rig = {height:number;bones:{n:string;p:number;at:number[]}[];parts:Part[]}
type Clip = {name:string;n:number;fps:number;speed:number;q:number;p:number}
type Motion = {bones:string[];clips:Clip[]}

async function packed<T>(url:string) {
  const response=await fetch(url)
  if(!response.ok || !response.body) throw Error('Missing asset: '+url)
  const buffer=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const length=new DataView(buffer).getUint32(0,true)
  if(length>buffer.byteLength-4) throw Error('Invalid packed model')
  const header=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,length))) as T
  return {header,buffer,start:4+length}
}

/** Original project character and its baked skeletal motion, in metre units. */
export class Person {
  readonly group=new THREE.Group()
  private bones: THREE.Bone[]=[]
  private hipHeight=0
  private clips=new Map<string,{clip:Clip;q:Int16Array;p:Float32Array}>()
  private moved:THREE.Bone[]=[]
  private time=0
  private current='idle'
  private q0=new THREE.Quaternion()
  private q1=new THREE.Quaternion()
  private constructor() {}

  static async load(base:string, name='nisha') {
    const root=base+'data/people/'
    const [rig,anim]=await Promise.all([packed<Rig>(root+name+'.bin'),packed<Motion>(root+'anim.bin')])
    const person=new Person()
    person.group.name='Courier · '+name
    const {header:h,buffer:b,start:s}=rig
    for (const j of h.bones) {
      const bone=new THREE.Bone();bone.name=j.n
      const parent=j.p<0?null:h.bones[j.p]
      bone.position.set(j.at[0]-(parent?.at[0]??0),j.at[1]-(parent?.at[1]??0),j.at[2]-(parent?.at[2]??0))
      if(j.p<0){person.group.add(bone);person.hipHeight=j.at[1]}else person.bones[j.p].add(bone)
      person.bones.push(bone)
    }
    person.group.updateMatrixWorld(true)
    const skeleton=new THREE.Skeleton(person.bones)
    const loader=new THREE.TextureLoader()
    const textures=new Map<string,Promise<THREE.Texture>>()
    const texture=(name:string,normal=false)=>{
      if(!textures.has(name)) textures.set(name,loader.loadAsync(root+name+'.webp').then(t=>{t.colorSpace=normal?THREE.NoColorSpace:THREE.SRGBColorSpace;t.anisotropy=4;return t}))
      return textures.get(name)!
    }
    await Promise.all(h.parts.filter(p=>p.kind!=='teeth').map(async p=>{
      const pos=new Float32Array(p.n*3),nor=new Float32Array(p.n*3),uv=new Float32Array(p.n*2)
      const a=new Uint16Array(b,s+p.pos,p.n*3), n=new Int8Array(b,s+p.nor,p.n*3),u=new Uint16Array(b,s+p.uv,p.n*2)
      for(let i=0;i<pos.length;i++){pos[i]=p.lo[i%3]+p.ext[i%3]*a[i]/65535;nor[i]=n[i]/127}
      for(let i=0;i<uv.length;i++)uv[i]=p.uv0[i%2]+p.uvs[i%2]*u[i]/65535
      const geom=new THREE.BufferGeometry()
      geom.setAttribute('position',new THREE.BufferAttribute(pos,3))
      geom.setAttribute('normal',new THREE.BufferAttribute(nor,3))
      geom.setAttribute('uv',new THREE.BufferAttribute(uv,2))
      geom.setAttribute('skinIndex',new THREE.Uint8BufferAttribute(new Uint8Array(b,s+p.bi,p.n*4).slice(),4))
      geom.setAttribute('skinWeight',new THREE.Uint8BufferAttribute(new Uint8Array(b,s+p.bw,p.n*4).slice(),4,true))
      geom.setIndex(new THREE.BufferAttribute(p.n<65536?new Uint16Array(b,s+p.idx,p.tri*3).slice():new Uint32Array(b,s+p.idx,p.tri*3).slice(),1))
      const [map,normalMap]=await Promise.all([texture(p.tex),p.norm?texture(p.norm,true):Promise.resolve(null)])
      const cut=p.kind==='hair'||p.kind==='brow'
      const material=pbr({map,normalMap,roughness:p.kind==='eye'?.2:p.kind==='skin'?.72:.87,metalness:0,alphaTest:cut?.48:0,side:p.two?THREE.DoubleSide:THREE.FrontSide,normalScale:new THREE.Vector2(.6,.6)},p.kind==='skin'?{surface:'float pores=texture(uNoise,vW.xz*52.+vW.y*23.).r;roughnessFactor=clamp(roughnessFactor+(pores-.5)*.13,.45,.93);diffuseColor.rgb*=.94+.12*pores;',finish:'float wrap=max(dot(normalize(uCam-vW),uSunDir),0.);c+=diffuseColor.rgb*vec3(.06,.022,.012)*wrap*terrainSun(vW);'}:{})
      const mesh=new THREE.SkinnedMesh(geom,material);mesh.name=p.name
      mesh.castShadow=p.kind!=='brow';mesh.receiveShadow=true;mesh.frustumCulled=false
      person.group.add(mesh);mesh.updateMatrixWorld(true);mesh.bind(skeleton,mesh.matrixWorld)
    }))
    person.moved=anim.header.bones.map(n=>{
      const bone=person.bones.find(b=>b.name===n)
      if(!bone)throw Error('Missing motion joint '+n)
      return bone
    })
    for(const clip of anim.header.clips)person.clips.set(clip.name,{clip,q:new Int16Array(anim.buffer,anim.start+clip.q,clip.n*person.moved.length*4),p:new Float32Array(anim.buffer,anim.start+clip.p,clip.n*3)})
    person.animate(0,'idle',0)
    return person
  }

  animate(dt:number, motion:string, speed:number) {
    const c=this.clips.get(motion)??this.clips.get('idle')!
    const {clip,q,p}=c
    if(this.current!==clip.name){this.current=clip.name;this.time=0}
    const rate=motion==='idle'?1:THREE.MathUtils.clamp(speed/Math.max(.1,clip.speed*this.hipHeight),.55,1.65)
    this.time=(this.time+dt*clip.fps*rate)%clip.n
    const i=Math.floor(this.time),j=(i+1)%clip.n,k=this.time-i
    const blend=dt?1-Math.exp(-dt*14):1
    const stride=this.moved.length*4
    for(let b=0;b<this.moved.length;b++){
      const a=i*stride+b*4,z=j*stride+b*4
      this.q0.set(q[a]/32767,q[a+1]/32767,q[a+2]/32767,q[a+3]/32767).normalize()
      this.q1.set(q[z]/32767,q[z+1]/32767,q[z+2]/32767,q[z+3]/32767).normalize()
      this.q0.slerp(this.q1,k);this.moved[b].quaternion.slerp(this.q0,blend)
    }
    const hip=this.moved[0],a=i*3,b=j*3
    hip.position.x=THREE.MathUtils.lerp(hip.position.x,THREE.MathUtils.lerp(p[a],p[b],k)*this.hipHeight,blend)
    hip.position.y=THREE.MathUtils.lerp(hip.position.y,THREE.MathUtils.lerp(p[a+1],p[b+1],k)*this.hipHeight,blend)
    hip.position.z=THREE.MathUtils.lerp(hip.position.z,THREE.MathUtils.lerp(p[a+2],p[b+2],k)*this.hipHeight,blend)
  }
}
