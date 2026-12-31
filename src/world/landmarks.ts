import * as THREE from 'three'
import { MeshBuilder,detailMaterial } from './architecture'
import type { World } from './world'

const stone=0x9d9381,brick=0x986047,wood=0x583628,tile=0x814c39,cream=0xe2d8bd,gold=0xc39a4a
const flags=[0x4b7296,0xdbd4bf,0xae4541,0x6c8a5c,0xccaa57]
function prayerLine(b:MeshBuilder,a:THREE.Vector3,z:THREE.Vector3,n=14){
  let prev=a
  for(let i=1;i<=n;i++){
    const t=i/n,p=a.clone().lerp(z,t);p.y-=Math.sin(t*Math.PI)*.6
    b.beam(0x87735c,prev,p,.015)
    const m=prev.clone().lerp(p,.5),width=prev.distanceTo(p)*.84
    const cloth=new THREE.BoxGeometry(width,.27,.008)
    const heading=Math.atan2(p.x-prev.x,p.z-prev.z)
    b.part(cloth,flags[i%5],m.x,m.y-.135,m.z,0,heading-Math.PI/2,.06*Math.sin(i))
    prev=p
  }
}
function squareRoof(b:MeshBuilder,base:number,r:number,height:number){
  // Swept four-sided roof with rows of actual tile edges and exposed eaves.
  const rings=[{y:0,r:r},{y:height*.13,r:r*.86},{y:height*.62,r:r*.44},{y:height,r:r*.13}]
  const pos:number[]=[],idx:number[]=[]
  for(const row of rings)for(const [x,z] of [[-1,-1],[1,-1],[1,1],[-1,1]])pos.push(x*row.r,base+row.y,z*row.r)
  for(let k=0;k<rings.length-1;k++)for(let i=0;i<4;i++){const a=k*4+i,c=k*4+(i+1)%4;idx.push(a,c,a+4,c,c+4,a+4)}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(pos.length/3*2),2))
  b.part(g,tile,0,0,0)
  for(let i=0;i<4;i++){
    const angle=i*Math.PI/2
    for(let j=0;j<3;j++){
      const row=rings[j],m=row.r
      b.part(new THREE.BoxGeometry(m*2.02,.065,.09),j===0?wood:0x9c6246,Math.sin(angle)*m,base+row.y+.018,Math.cos(angle)*m,0,angle)
    }
    for(let s=-r+.25;s<r;s+=.5){
      const x=Math.cos(angle)*s+Math.sin(angle)*(r*.79),z=-Math.sin(angle)*s+Math.cos(angle)*(r*.79)
      b.part(new THREE.BoxGeometry(.13,.25,.9),wood,x,base-.14,z,0,angle)
    }
  }
}
function pagoda(b:MeshBuilder){
  let y=.12
  for(let i=0;i<5;i++){const size=18.4-i*2.1;b.box(brick,0,y+.43,0,size,.86,size);b.box(stone,0,y+.91,0,size+.28,.14,size+.28);y+=1}
  for(let j=0;j<25;j++){const h=.204*(j+1);b.box(stone,0,h-.085,8.7-j*.25,2.5,.17,.38)}
  for(let i=0;i<5;i++){
    const r=5.1-i*.83,h=2.0-i*.16
    b.box(brick,0,y+h*.5,0,r*1.47,h,r*1.47)
    for(let side=0;side<4;side++){
      const a=side*Math.PI/2
      const face=(x:number,z:number)=>[Math.cos(a)*x+Math.sin(a)*z,-Math.sin(a)*x+Math.cos(a)*z]
      for(const x of [-r*.45,0,r*.45]){
        const [px,pz]=face(x,r*.737)
        b.part(new THREE.BoxGeometry(r*.27,h*.65,.14),wood,px,y+h*.5,pz,0,a)
        for(let j=-1;j<=1;j++){
          const [vx,vz]=face(x+j*r*.075,r*.755);b.part(new THREE.BoxGeometry(.07,h*.56,.09),0x2b231d,vx,y+h*.5,vz,0,a)
        }
      }
      for(const x of [-r*.56,r*.56]){
        const [ax,az]=face(x,r*.73),[bx,bz]=face(x,r*.98)
        b.beam(wood,new THREE.Vector3(ax,y+h*.35,az),new THREE.Vector3(bx,y+h-.05,bz),.12)
      }
    }
    y+=h;squareRoof(b,y,r,1.25-i*.14);y+=.94-i*.06
  }
  b.cyl(gold,0,y+.5,0,.12,.34,.92,12);b.ball(gold,0,y+1.07,0,.2)
}
function stupa(b:MeshBuilder,large=false){
  const s=large?2.8:1
  for(let i=0;i<3;i++)b.cyl(stone,0,(i+.5)*.23*s,0,(2.2-i*.25)*s,(2.2-i*.25)*s,.23*s,32)
  b.ball(cream,0,1.1*s,0,1.65*s,1,.83,1)
  b.box(cream,0,2.48*s,0,1*s,.55*s,1*s)
  for(let j=0;j<7;j++){const r=(.65-j*.073)*s;b.cyl(gold,0,(2.84+j*.15)*s,0,r,r,.16*s,24)}
  b.cyl(gold,0,4*s,0,.025*s,.21*s,.55*s,16)
  for(let i=0;i<4;i++){const a=i*Math.PI/2;b.part(new THREE.BoxGeometry(.23*s,.2*s,.018),0x66512e,Math.sin(a)*.502*s,2.5*s,Math.cos(a)*.502*s,0,a)}
}
function gompa(b:MeshBuilder){
  b.box(stone,0,.25,0,15,.5,11)
  b.box(cream,0,4.5,0,14,8.4,10)
  b.box(0xa16447,0,8.35,0,14.3,1.0,10.3)
  b.box(0x4b3d33,0,8.98,0,14.8,.3,10.8)
  for(let j=0;j<3;j++)for(let i=-2;i<=2;i++){
    const x=i*2.45,y=2+j*2.3
    b.box(wood,x,y,5.04,1.5,1.23,.15);b.box(0x211f1d,x,y,5.14,1.18,.92,.08)
    for(const k of [-.38,0,.38])b.box(wood,x+k,y,5.2,.07,1,.08)
  }
  b.box(wood,0,1.05,5.18,2.25,2.1,.26);b.box(gold,0,2.2,5.25,2.7,.28,.55)
  for(const x of [-6,6])b.beam(wood,new THREE.Vector3(x,.4,5.6),new THREE.Vector3(x,8.5,5.6),.16)
  prayerLine(b,new THREE.Vector3(-7,8.8,5.4),new THREE.Vector3(7,8.8,5.4),22)
}
function cairn(b:MeshBuilder,scale=1){
  for(let i=0;i<9;i++){const t=i/9;const r=(.63-.48*t)*scale;b.ball(i%2?0x8d8575:0x77736c,Math.sin(i*6)*.07*scale,(.12+i*.125)*scale,Math.cos(i*5)*.06*scale,r,1,.24,1)}
}
function stoneWall(b:MeshBuilder,len=8){
  for(let x=0;x<len;x+=.48)for(let y=0;y<3;y++)b.box(y%2?0x857d6e:stone,x-len/2+(y%2)*.14,.13+y*.24,Math.sin(x*3)*.02,.45,.22,.58)
  for(let x=0;x<len;x+=.75)b.box(0xa39a83,x-len/2,.79,0,.65,.15,.72)
}
function bench(b:MeshBuilder){for(const x of [-.65,.65])b.box(0x888179,x,.25,0,.18,.5,.43);b.box(0x72604a,0,.49,0,1.75,.115,.51);b.box(0x756049,0,.93,-.21,1.75,.14,.10);for(const x of [-.65,.65])b.box(0x57483b,x,.75,-.23,.07,.6,.075)}
function lamp(b:MeshBuilder){b.cyl(0x555954,0,1.74,0,.038,.06,3.5,8);b.beam(0x555954,new THREE.Vector3(0,3.45,0),new THREE.Vector3(.52,3.55,0),.035);b.box(0x4b514c,.55,3.51,0,.25,.11,.19);b.box(0xdbc695,.55,3.447,0,.2,.025,.14)}
function pottery(b:MeshBuilder){for(let i=0;i<9;i++){const x=(i%3-.9)*.52,z=(Math.floor(i/3)-1)*.53,r=.13+(i%3)*.025;b.cyl(0x9d684c,x,.13,z,r*.85,r,.23,14);b.cyl(0xbf8661,x,.27,z,r,r*.85,.055,14);b.cyl(0x5e4637,x,.302,z,r*.72,r*.72,.009,14)}}
export function landmarks(w:World){
  const group=new THREE.Group();group.name='Regional landmarks and street props'
  const material=detailMaterial()
  function place(x:number,z:number,model:(b:MeshBuilder)=>void,yaw=0){
    const b=new MeshBuilder();model(b)
    const m=new THREE.Mesh(b.done(),material);m.position.set(x,w.ground.height(x,z),z);m.rotation.y=yaw;m.castShadow=true;m.receiveShadow=true;group.add(m);return m
  }
  if(w.id==='bhaktapur'){
    place(56,32,pagoda);place(66,67,b=>{b.box(stone,0,.36,0,13,.72,9);b.box(brick,0,3.4,0,10,5.4,6.5);squareRoof(b,6.2,6.6,2.1);b.box(brick,0,8.25,0,5,2.9,3.8);squareRoof(b,9.7,4,1.7)})
    place(-2,-54,b=>stupa(b));place(-106,200,pottery)
    place(82,51,bench);place(85,46,lamp);place(96,40,pottery);place(98,47,lamp)
  } else if(w.id==='phewa'){
    place(-173,2379,b=>stupa(b,true));place(681,1667,b=>{b.box(stone,0,.3,0,11,.6,11);b.box(brick,0,2.9,0,6,4.5,6);squareRoof(b,5.2,4.1,1.35);b.box(brick,0,6.1,0,3,1.8,3);squareRoof(b,7.05,2.5,1.1)})
    place(220,-2603,b=>stoneWall(b,5),-.35);place(222,-2599,bench,.7);place(225,-2583,b=>{for(const x of [-2.8,2.8])b.cyl(wood,x,1.8,0,.055,.075,3.6,10);prayerLine(b,new THREE.Vector3(-2.8,3.5,0),new THREE.Vector3(2.8,3.5,0))});place(228,-2580,lamp)
  } else if(w.id==='kagbeni'){
    place(446,-848,gompa);place(480,-813,b=>stupa(b));place(738,-1193,b=>stupa(b));place(541,-847,b=>stoneWall(b,4),1.57)
    place(548,-850,b=>{for(const x of [-2.5,2.5])b.cyl(wood,x,1.6,0,.045,.06,3.2,8);prayerLine(b,new THREE.Vector3(-2.5,3.1,0),new THREE.Vector3(2.5,3.1,0))})
  } else if(w.id==='langtang'){
    place(183,-118,gompa);place(1163,-215,b=>{stoneWall(b,9);cairn(b,1.6)});place(1829,-264,b=>stoneWall(b,13))
    place(1398,-170,b=>stoneWall(b,4));place(1406,-170,bench)
  } else {
    for(const [x,z,s] of [[-62,-770,1.2],[-36,-724,.85],[-25,-699,.6],[-14,-672,.95]])place(x,z,b=>cairn(b,s))
    place(-57,-757,b=>{for(const [x,z] of [[-2,-2],[3,1]])b.cyl(wood,x,1,z,.028,.04,2,6);prayerLine(b,new THREE.Vector3(-2,2,-2),new THREE.Vector3(3,2,1),12)})
  }
  return {group,dispose(){group.traverse(o=>{if(o instanceof THREE.Mesh)o.geometry.dispose()});material.dispose()}}
}
