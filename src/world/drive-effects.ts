import * as THREE from 'three'
import type { World } from './world'

/** Grounded contact shading, persistent tyre scuffs, and bounded wheel spray.
 * All effects are generated locally; no copied game art or unbounded allocations. */
export class DriveEffects{
  private marks:THREE.BufferGeometry
  private markPositions=new Float32Array(640*18)
  private markSlot=0
  private last:[THREE.Vector3,THREE.Vector3]|null=null
  private particles:THREE.BufferGeometry
  private p=new Float32Array(96*3)
  private opacity=new Float32Array(96)
  private velocity=new Float32Array(96*3)
  private slot=0
  private dustClock=0
  private shadow:THREE.Mesh
  constructor(private w:World){
    this.marks=new THREE.BufferGeometry();this.marks.setAttribute('position',new THREE.BufferAttribute(this.markPositions,3).setUsage(THREE.DynamicDrawUsage));this.marks.setDrawRange(0,0)
    const skid=new THREE.Mesh(this.marks,new THREE.MeshBasicMaterial({color:0x141413,transparent:true,opacity:.31,depthWrite:false,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2}));skid.frustumCulled=false;w.group.add(skid)
    this.particles=new THREE.BufferGeometry();this.particles.setAttribute('position',new THREE.BufferAttribute(this.p,3).setUsage(THREE.DynamicDrawUsage));this.particles.setAttribute('alpha',new THREE.BufferAttribute(this.opacity,1).setUsage(THREE.DynamicDrawUsage))
    const smoke=new THREE.Points(this.particles,new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uColor:{value:new THREE.Color(0xa89e8d)},uScale:{value:120}},vertexShader:`
      attribute float alpha; varying float vAlpha;
      uniform float uScale;
      void main(){vAlpha=alpha;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=clamp(uScale/max(1.,-p.z),2.,48.);}
    `,fragmentShader:`
      varying float vAlpha;uniform vec3 uColor;
      void main(){float d=length(gl_PointCoord-.5)*2.;float a=(1.-smoothstep(.08,1.,d))*vAlpha;gl_FragColor=vec4(uColor,a);}
    `}))
    smoke.frustumCulled=false;w.group.add(smoke)
    const canvas=document.createElement('canvas');canvas.width=canvas.height=128;const c=canvas.getContext('2d')!,g=c.createRadialGradient(64,64,6,64,64,62);g.addColorStop(0,'rgba(0,0,0,.78)');g.addColorStop(.53,'rgba(0,0,0,.58)');g.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=g;c.fillRect(0,0,128,128)
    const map=new THREE.CanvasTexture(canvas),geo=new THREE.PlaneGeometry(3.4,5.6,4,6)
    geo.rotateX(-Math.PI/2)
    this.shadow=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,opacity:.85,polygonOffset:true,polygonOffsetFactor:-2}));this.shadow.frustumCulled=false;this.shadow.renderOrder=2;w.group.add(this.shadow)
  }
  update(dt:number,pos:THREE.Vector3,yaw:number,speed:number,slip:number,wet:number,paved:boolean,brake:boolean){
    const sn=Math.sin(yaw),cs=Math.cos(yaw),v=Math.abs(speed),y0=pos.y
    this.shadow.position.set(pos.x,y0+.013,pos.z);this.shadow.rotation.y=yaw
    const a=this.shadow.geometry.getAttribute('position')
    for(let i=0;i<a.count;i++){const x=a.getX(i),z=a.getZ(i),wx=pos.x+x*cs+z*sn,wz=pos.z-x*sn+z*cs;a.setY(i,this.w.ground.height(wx,wz)-this.w.ground.height(pos.x,pos.z))}
    a.needsUpdate=true
    const points:[THREE.Vector3,THREE.Vector3]=[-.91,.91].map(x=>{const wx=pos.x+x*cs-1.33*sn,wz=pos.z-x*sn-1.33*cs;return new THREE.Vector3(wx,this.w.ground.height(wx,wz)+(paved?.092:.018),wz)}) as [THREE.Vector3,THREE.Vector3]
    if(v>3&&(slip>.27||(brake&&v>9))&&paved){
      if(this.last&&this.last[0].distanceTo(points[0])>.14&&this.last[0].distanceTo(points[0])<3){
        for(let i=0;i<2;i++){
          const A=this.last[i],B=points[i],w=.095,off=this.markSlot*18
          const verts=[A.x+cs*w,A.y,A.z-sn*w,A.x-cs*w,A.y,A.z+sn*w,B.x+cs*w,B.y,B.z-sn*w,B.x+cs*w,B.y,B.z-sn*w,A.x-cs*w,A.y,A.z+sn*w,B.x-cs*w,B.y,B.z+sn*w]
          this.markPositions.set(verts,off);this.markSlot=(this.markSlot+1)%640
          this.marks.setDrawRange(0,Math.min(640*6,Math.max(this.marks.drawRange.count,this.markSlot*6)))
        }
        this.marks.getAttribute('position').needsUpdate=true;this.last=points
      }else if(!this.last||this.last[0].distanceTo(points[0])>=3)this.last=points
    }else this.last=null
    this.dustClock+=dt
    if(v>3&&this.dustClock>.045&&(wet>.25||!paved||slip>.31)){
      this.dustClock=0
      for(const p of points){const i=this.slot++%96,o=i*3;this.p[o]=p.x;this.p[o+1]=p.y+.07;this.p[o+2]=p.z;this.velocity[o]=-sn*v*.17+(Math.random()-.5)*.55;this.velocity[o+1]=wet>.3?1.2:.44;this.velocity[o+2]=-cs*v*.17+(Math.random()-.5)*.55;this.opacity[i]=wet>.3?.25:.18}
    }
    for(let i=0;i<96;i++){if(this.opacity[i]<=0)continue;const o=i*3;this.p[o]+=this.velocity[o]*dt;this.p[o+1]+=this.velocity[o+1]*dt;this.p[o+2]+=this.velocity[o+2]*dt;this.opacity[i]=Math.max(0,this.opacity[i]-dt*(wet>.3?.48:.22))}
    this.particles.getAttribute('position').needsUpdate=true;this.particles.getAttribute('alpha').needsUpdate=true
  }
}
