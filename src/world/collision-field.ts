// Spatially indexed, exact horizontal colliders from mapped building and water polygons.
type Point=[number,number]
type Shape={p:number[];minX:number;minZ:number;maxX:number;maxZ:number}
const cross=(a:Point,b:Point,c:Point)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
function pointInside(p:number[],x:number,z:number){
  let inside=false
  for(let i=0,j=p.length-2;i<p.length;j=i,i+=2)if((p[i+1]>z)!==(p[j+1]>z)&&x<(p[j]-p[i])*(z-p[i+1])/(p[j+1]-p[i+1])+p[i])inside=!inside
  return inside
}
function intersects(a:Point,b:Point,c:Point,d:Point){
  if(Math.max(a[0],b[0])<Math.min(c[0],d[0])||Math.max(c[0],d[0])<Math.min(a[0],b[0])||Math.max(a[1],b[1])<Math.min(c[1],d[1])||Math.max(c[1],d[1])<Math.min(a[1],b[1]))return false
  return cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0
}
export class CollisionField{
  private cells=new Map<string,Shape[]>()
  constructor(polygons:number[][]){
    for(const p of polygons){
      if(p.length<6)continue
      let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity
      for(let i=0;i<p.length;i+=2){minX=Math.min(minX,p[i]);maxX=Math.max(maxX,p[i]);minZ=Math.min(minZ,p[i+1]);maxZ=Math.max(maxZ,p[i+1])}
      const s={p,minX,minZ,maxX,maxZ}
      for(let x=Math.floor(minX/32);x<=Math.floor(maxX/32);x++)for(let z=Math.floor(minZ/32);z<=Math.floor(maxZ/32);z++){const k=x+':'+z,a=this.cells.get(k);if(a)a.push(s);else this.cells.set(k,[s])}
    }
  }
  hits(x:number,z:number,yaw:number,halfW=1.00,halfL=2.10){
    const sn=Math.sin(yaw),cs=Math.cos(yaw)
    const box:Point[]=[[-halfW,-halfL],[halfW,-halfL],[halfW,halfL],[-halfW,halfL]].map(([a,b])=>[x+cs*a+sn*b,z-sn*a+cs*b])
    const xs=box.map(p=>p[0]),zs=box.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs)
    const checked=new Set<Shape>()
    for(let i=Math.floor(minX/32);i<=Math.floor(maxX/32);i++)for(let j=Math.floor(minZ/32);j<=Math.floor(maxZ/32);j++)for(const s of this.cells.get(i+':'+j)??[]){
      if(checked.has(s))continue;checked.add(s)
      if(s.maxX<minX||s.minX>maxX||s.maxZ<minZ||s.minZ>maxZ)continue
      if(box.some(p=>pointInside(s.p,p[0],p[1])))return true
      for(let k=0,l=s.p.length-2;k<s.p.length;l=k,k+=2){
        const a:Point=[s.p[k],s.p[k+1]],b:Point=[s.p[l],s.p[l+1]]
        const dx=a[0]-x,dz=a[1]-z
        if(Math.abs(dx*cs-dz*sn)<=halfW&&Math.abs(dx*sn+dz*cs)<=halfL)return true
        for(let n=0;n<4;n++)if(intersects(a,b,box[n],box[(n+1)%4]))return true
      }
    }
    return false
  }
}
