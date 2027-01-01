// Metre/second arcade vehicle dynamics. No rendering or frame-rate dependency.
export type DriveState={speed:number;side:number;yaw:number;yawRate:number;steer:number;rpm:number;gear:number;slip:number;accel:number}
export type DriveInput={throttle:number;turn:number;brake:boolean;handbrake:boolean;wet:number;surface?:number;grade?:number}
export const initialDrive=(yaw=0):DriveState=>({speed:0,side:0,yaw,yawRate:0,steer:0,rpm:850,gear:1,slip:0,accel:0})
const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v))
const move=(a:number,b:number,d:number)=>a+clamp(b-a,-d,d)
const ratios=[3.4,2.15,1.52,1.13,.88,.69]
export function advanceDrive(s:DriveState,i:DriveInput,dt:number){
  dt=clamp(dt,0,1/30)
  const old=s.speed,v=Math.abs(old),grip=(1-clamp(i.wet,0,1)*.28)*clamp(i.surface??1,.42,1)
  const maxSteer=.59/(1+v*v*.0075)
  s.steer=move(s.steer,clamp(i.turn,-1,1)*maxSteer,dt*2.8)
  const opposite=i.throttle*old<-.15
  if(i.brake||opposite||i.handbrake){
    s.speed=move(old,0,dt*(i.brake?11.2:opposite?9:3.2)*Math.max(.5,grip))
  }else if(i.throttle){
    const forward=i.throttle>0
    const power=(forward?8.0:3.8)*(.87+.13*Math.sin(clamp(s.rpm/6500,0,1)*Math.PI))*Math.sqrt(grip)
    s.speed=clamp(old+i.throttle*power*dt-(old*.055+old*v*.0024)*dt,-7,37)
  }else s.speed=move(old,0,dt*(.65+v*.07+v*v*.0014))
  // Grade acts on the longitudinal velocity; loose surfaces add rolling resistance.
  if(Math.abs(s.speed)>.06){
    const grade=clamp(i.grade??0,-.36,.36)
    s.speed-=9.81*grade*dt
    s.speed=move(s.speed,0,(1-clamp(i.surface??1,.42,1))*2.8*dt)
    if((i.surface??1)<.75)s.speed=clamp(s.speed,-5,19)
  }
  if(Math.abs(s.speed)<.035&&(!i.throttle||i.brake||i.handbrake||opposite))s.speed=0
  // Two-axle dynamic bicycle model. Lateral slip generates tyre force, and
  // force at each axle generates yaw torque around the centre of mass.
  const mass=1450, inertia=2350, front=1.27,rear=1.38
  const kinematic=s.speed*Math.tan(s.steer)/(front+rear)
  const dynamic=clamp((s.speed-2.0)/4,0,1)
  const frontSlip=s.steer-Math.atan2(s.side+front*s.yawRate,Math.max(v,2))
  const rearSlip=-Math.atan2(s.side-rear*s.yawRate,Math.max(v,2))
  const frontLoad=mass*9.81*rear/(front+rear),rearLoad=mass*9.81*front/(front+rear)
  const rearGrip=grip*(i.handbrake?.22:1)
  const ff=clamp(frontSlip*69000,-frontLoad*grip,frontLoad*grip)
  const fr=clamp(rearSlip*73000,-rearLoad*rearGrip,rearLoad*rearGrip)
  const yawAccel=(front*ff-rear*fr)/inertia
  const latAccel=(ff+fr)/mass-s.yawRate*s.speed
  s.yawRate+=yawAccel*dt*dynamic
  s.side+=latAccel*dt*dynamic
  s.yawRate+=(kinematic-s.yawRate)*(1-Math.exp(-dt*9*(1-dynamic)))
  s.side+=(0-s.side)*(1-Math.exp(-dt*10*(1-dynamic)))
  s.yawRate=clamp(s.yawRate,-1.8,1.8);s.side=clamp(s.side,-9,9)
  s.slip=clamp((Math.abs(frontSlip)+Math.abs(rearSlip))*.9*dynamic+Math.abs(s.side)/8+(i.handbrake?v/26:0),0,1)
  s.yaw+=s.yawRate*dt
  s.accel+=( (s.speed-old)/Math.max(dt,.000001)-s.accel)*(1-Math.exp(-dt*12))
  const wheelRpm=Math.abs(s.speed)/(.335*2*Math.PI)*60
  if(s.speed<-.1)s.gear=-1
  else{
    if(s.gear<1)s.gear=1
    const rpm=wheelRpm*ratios[s.gear-1]*3.65
    if(rpm>6250&&s.gear<6)s.gear++
    else if(rpm<2350&&s.gear>1)s.gear--
  }
  const targetRpm=clamp(wheelRpm*(s.gear<0?3.3:ratios[s.gear-1])*3.65+Math.abs(i.throttle)*450,850,6900)
  s.rpm+=(targetRpm-s.rpm)*(1-Math.exp(-dt*9))
  return {dx:(Math.sin(s.yaw)*s.speed+Math.cos(s.yaw)*s.side)*dt,dz:(Math.cos(s.yaw)*s.speed-Math.sin(s.yaw)*s.side)*dt}
}
