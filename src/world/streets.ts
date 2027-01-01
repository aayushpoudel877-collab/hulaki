import * as THREE from 'three'
import type { World } from './world'
import { pbr,patch } from '../gfx/shared'
import { roadMaps } from '../gfx/street-material'

export type Road={p:number[];k:string;w:number;n?:string}
type Segment={ax:number;az:number;bx:number;bz:number;w:number;road:Road;start:[number,number];end:[number,number];along:number;length:number}
export const isDriveRoad=(r:Road)=>r.w>=4.4&&['trunk','primary','secondary','tertiary','unclassified','residential','living_street'].includes(r.k)

export class Roads {
  readonly segments:Segment[]=[]
  private grid=new Map<string,Segment[]>()
  constructor(readonly w:World){
    for(const road of w.data.roads.filter(isDriveRoad))for(let i=0;i<road.p.length-2;i+=2){
      const [ax,az,bx,bz]=road.p.slice(i,i+4)
      if(Math.hypot(bx-ax,bz-az)<.05)continue
      const length=Math.hypot(bx-ax,bz-az),nx=-(bz-az)/length,nz=(bx-ax)/length
      const miter=(px:number,pz:number):[number,number]=>{const l=Math.hypot(px,pz);if(l<.01)return [nx,nz];const x=nx-pz/l,z=nz+px/l,d=x*nx+z*nz;return d>.30?[x/d,z/d].map(v=>THREE.MathUtils.clamp(v,-1.7,1.7)) as [number,number]:[nx,nz]}
      const start=i>0?miter(ax-road.p[i-2],az-road.p[i-1]):[nx,nz] as [number,number],end=i+4<road.p.length?miter(road.p[i+4]-bx,road.p[i+5]-bz):[nx,nz] as [number,number]
      const prev=this.segments[this.segments.length-1],along=prev?.road===road?prev.along+prev.length:0
      const s={ax,az,bx,bz,w:road.w,road,start,end,along,length};this.segments.push(s)
      for(let x=Math.floor((Math.min(ax,bx)-6)/32);x<=Math.floor((Math.max(ax,bx)+6)/32);x++)for(let z=Math.floor((Math.min(az,bz)-6)/32);z<=Math.floor((Math.max(az,bz)+6)/32);z++){
        const key=x+':'+z;const a=this.grid.get(key);if(a)a.push(s);else this.grid.set(key,[s])
      }
    }
  }
  nearest(x:number,z:number,extent=1){
    const cx=Math.floor(x/32),cz=Math.floor(z/32);let best:Segment|undefined,d=Infinity,px=x,pz=z,dx=0,dz=-1
    for(let ix=cx-extent;ix<=cx+extent;ix++)for(let iz=cz-extent;iz<=cz+extent;iz++)for(const s of this.grid.get(ix+':'+iz)??[]){
      const a=s.bx-s.ax,b=s.bz-s.az,L=a*a+b*b,t=THREE.MathUtils.clamp(((x-s.ax)*a+(z-s.az)*b)/L,0,1),u=s.ax+a*t,v=s.az+b*t,r=(u-x)**2+(v-z)**2
      if(r<d){d=r;best=s;px=u;pz=v;const l=Math.sqrt(L);dx=a/l;dz=b/l}
    }
    return {segment:best,dist:Math.sqrt(d),x:px,z:pz,dx,dz}
  }
}

type Surface={pos:number[];uv:number[];indices:number[]}
const surface=():Surface=>({pos:[],uv:[],indices:[]})
function strip(a:Surface,w:World,ax:number,az:number,bx:number,bz:number,left:number,right:number,height:number,st?:Segment){
  const len=Math.hypot(bx-ax,bz-az);if(len<.02)return
  const nx=-(bz-az)/len,nz=(bx-ax)/len,start=a.pos.length/3
  const lo=Math.min(left,right),hi=Math.max(left,right),steps=Math.max(1,Math.ceil(len/2.2)),across=Math.max(1,Math.ceil((hi-lo)/1.25))
  for(let j=0;j<=steps;j++)for(let k=0;k<=across;k++){
    const t=j/steps,wid=THREE.MathUtils.lerp(lo,hi,k/across),x=THREE.MathUtils.lerp(ax,bx,t)+(st?THREE.MathUtils.lerp(st.start[0],st.end[0],t):nx)*wid,z=THREE.MathUtils.lerp(az,bz,t)+(st?THREE.MathUtils.lerp(st.start[1],st.end[1],t):nz)*wid
    a.pos.push(x,w.ground.height(x,z)+height,z);a.uv.push(x*.45,z*.45)
  }
  const stride=across+1
  for(let j=0;j<steps;j++)for(let k=0;k<across;k++){
    const i=start+j*stride+k;a.indices.push(i,i+1,i+stride,i+1,i+stride+1,i+stride)
  }
}
function makeGeometry(a:Surface) {
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(a.pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(a.uv,2));g.setIndex(a.indices);g.computeVertexNormals();return g
}

/** Physical road surface overlays, lane markings, drainage shoulders and curbs
 * follow independently sourced map centerlines, with a local detail radius. */
export class Streets {
  readonly group=new THREE.Group()
  private lastX=Infinity;private lastZ=Infinity
  private asphalt=patch(new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:1,clearcoat:0.12,clearcoatRoughness:.28,side:THREE.DoubleSide}),{
    surface:`float aggregate=texture(uNoise,vW.xz*8.3).r;float wear=texture(uNoise,vW.xz*.19).g;float fine=texture(uNoise,vW.xz*36.).b;
    diffuseColor.rgb*=.87+.16*aggregate+.08*fine+.12*wear;
    float tire=texture(uNoise,vW.xz*.12).r;float puddle=smoothstep(.48,.76,wear*.7+tire*.3);float damp=uWetness*(.48+.52*puddle);
    diffuseColor.rgb*=1.-damp*.48;roughnessFactor=mix(roughnessFactor,.14+.13*wear,damp);`
  })
  private sidewalk=pbr({color:0xaaa599,roughness:.87,side:THREE.DoubleSide},{surface:`float stain=texture(uNoise,vW.xz*.32).r;diffuseColor.rgb*=.84+.22*stain;float seam=min(abs(fract(vW.x*1.8)-.5),abs(fract(vW.z*1.8)-.5));diffuseColor.rgb*=mix(.62,1.,smoothstep(0.,.025,seam));`})
  private curb=pbr({color:0x98958a,roughness:.91,side:THREE.DoubleSide},{surface:'diffuseColor.rgb*=.74+.34*texture(uNoise,vW.xz*2.3).r;'})
  private paint=pbr({color:0xe5e0cd,roughness:.83,side:THREE.DoubleSide},{surface:'diffuseColor.rgb*=.75+.3*texture(uNoise,vW.xz*13.).r;'})
  constructor(private w:World,private network:Roads){this.group.name='Urban road surfaces';w.group.add(this.group);Object.assign(this.asphalt,roadMaps(w.e.r));this.asphalt.normalScale.set(.68,.68);this.asphalt.needsUpdate=true}
  async loadTextures(base:string){
    try{
      const root=base+'data/city/',manifest=await fetch(root+'manifest.json').then(r=>r.json())
      const loader=new THREE.TextureLoader()
      const apply=async(prefix:string,material:THREE.MeshStandardMaterial)=>{
        if(!manifest[prefix])return
        const [map,normal,rough]=await Promise.all(['color','normal','roughness'].map(f=>loader.loadAsync(root+prefix+'-'+f+'.jpg')))
        for(const t of [map,normal,rough]){t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=Math.min(8,this.w.e.r.capabilities.getMaxAnisotropy())}
        map.colorSpace=THREE.SRGBColorSpace;material.map?.dispose();material.normalMap?.dispose();material.roughnessMap?.dispose();material.color.set(0xffffff);material.map=map;material.normalMap=normal;material.roughnessMap=rough;material.normalScale.set(.63,.63);material.needsUpdate=true
      };await Promise.all([apply('asphalt',this.asphalt),apply('pavement',this.sidewalk)])
    }catch{ /* Procedural fallback remains valid offline. */ }
  }
  update(x:number,z:number){
    this.asphalt.clearcoat=.06+.72*this.w.terrain.uniforms.uWet.value;this.asphalt.clearcoatRoughness=.34-.22*this.w.terrain.uniforms.uWet.value
    if(Math.hypot(x-this.lastX,z-this.lastZ)<100)return
    this.lastX=x;this.lastZ=z
    for(const o of [...this.group.children]){this.group.remove(o);if(o instanceof THREE.Mesh)o.geometry.dispose()}
    const pavement=surface(),lines=surface(),shoulders=surface(),walks=surface()
    const radius=this.w.e.quality==='low'?310:520
    for(const s of this.network.segments){
      const {ax,az,bx,bz,w}=s
      if(Math.hypot((ax+bx)/2-x,(az+bz)/2-z)>radius)continue
      // Shoulder and lane widths are tied to the mapped road class.
      strip(pavement,this.w,ax,az,bx,bz,-w*.49,w*.49,.065+w*.0007,s)
      if(w>=7){
        for(const side of [-1,1]){
          const mx=(ax+bx)*.5+side*s.start[0]*(w*.5+.65),mz=(az+bz)*.5+side*s.start[1]*(w*.5+.65)
          const near=this.network.nearest(mx,mz,0)
          if(this.w.ground.at(mx,mz,3)<.45&&(!near.segment||near.segment.road===s.road||near.dist>near.segment.w*.52)){
            strip(walks,this.w,ax,az,bx,bz,side*(w*.5+.08),side*(w*.5+1.02),.115,s)
            strip(shoulders,this.w,ax,az,bx,bz,side*w*.49,side*(w*.5+.14),.128,s)
          }
          strip(lines,this.w,ax,az,bx,bz,side*(w*.44-.042),side*(w*.44+.042),.087,s)
        }
        for(let p=Math.floor(s.along/7)*7;p<s.along+s.length;p+=7){const t0=Math.max(0,(p-s.along)/s.length),t1=Math.min(1,(p+3-s.along)/s.length);if(t1<=t0)continue;strip(lines,this.w,ax+(bx-ax)*t0,az+(bz-az)*t0,ax+(bx-ax)*t1,az+(bz-az)*t1,-.054,.054,.089)}
      }
    }
    for(const [data,mat] of [[pavement,this.asphalt],[shoulders,this.curb],[walks,this.sidewalk],[lines,this.paint]] as const){
      const mesh=new THREE.Mesh(makeGeometry(data),mat);mesh.receiveShadow=true;this.group.add(mesh)
    }
  }
  dispose(){for(const o of this.group.children)if(o instanceof THREE.Mesh)o.geometry.dispose();this.asphalt.map?.dispose();this.asphalt.normalMap?.dispose();this.asphalt.roughnessMap?.dispose();this.asphalt.dispose();this.curb.dispose();this.paint.dispose();this.sidewalk.map?.dispose();this.sidewalk.normalMap?.dispose();this.sidewalk.roughnessMap?.dispose();this.sidewalk.dispose()}
}
