import * as THREE from 'three'

/** Original tileable road material. One correlated height field supplies asphalt
 * aggregate, fissures, displaced grit and roughness. No remote asset needed. */
export function roadMaps(renderer:THREE.WebGLRenderer) {
  const n=512, h=new Float32Array(n*n), col=new Uint8Array(n*n*4), nor=new Uint8Array(n*n*4), rough=new Uint8Array(n*n*4)
  let seed=14081999
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  const grids=[8,32,128,256].map(size=>({size,v:Float32Array.from({length:size*size},random)}))
  const noise=(g:typeof grids[number],x:number,y:number)=>{
    const u=x*g.size/n,v=y*g.size/n,a=Math.floor(u),b=Math.floor(v),s=u-a,t=v-b
    const aa=s*s*(3-2*s),bb=t*t*(3-2*t),at=(i:number,j:number)=>g.v[((j+g.size)%g.size)*g.size+(i+g.size)%g.size]
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(a,b),at(a+1,b),aa),THREE.MathUtils.lerp(at(a,b+1),at(a+1,b+1),aa),bb)
  }
  const clamp=(x:number)=>Math.round(THREE.MathUtils.clamp(x,0,255))
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=y*n+x,j=i*4, macro=noise(grids[0],x,y), grain=noise(grids[2],x,y), stone=noise(grids[3],x,y), grit=random()
    const joint=Math.abs(Math.sin((x/n+Math.sin(y/n*Math.PI*2)*.12)*Math.PI*2))
    const crack=(1-THREE.MathUtils.smoothstep(joint,.003,.027))*THREE.MathUtils.smoothstep(noise(grids[1],x,y),.51,.70)
    const chip=grain>.77?1:0
    h[i]=stone*.40+grit*.14+grain*.30+macro*.16-crack*.65
    const color=49+macro*23+grain*35+stone*25+grit*12+chip*15-crack*38
    col[j]=clamp(color*1.018);col[j+1]=clamp(color);col[j+2]=clamp(color*.962);col[j+3]=255
    const r=clamp(193+grit*32+macro*17-crack*25)
    rough[j]=rough[j+1]=rough[j+2]=r;rough[j+3]=255
  }
  const sample=(x:number,y:number)=>h[((y+n)%n)*n+(x+n)%n]
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=(y*n+x)*4,dx=(sample(x-1,y)-sample(x+1,y))*1.8,dy=(sample(x,y-1)-sample(x,y+1))*1.8,z=1,d=Math.hypot(dx,dy,z)
    nor[i]=clamp((dx/d*.5+.5)*255);nor[i+1]=clamp((dy/d*.5+.5)*255);nor[i+2]=clamp((z/d*.5+.5)*255);nor[i+3]=255
  }
  const map=(d:Uint8Array,srgb=false)=>{
    const t=new THREE.DataTexture(d,n,n,THREE.RGBAFormat);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());t.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace;t.needsUpdate=true;return t
  }
  return {map:map(col,true),normalMap:map(nor),roughnessMap:map(rough)}
}
