// Metre/second arcade vehicle dynamics. No rendering or frame-rate dependency.
export type DriveState={speed:number;side:number;yaw:number;yawRate:number;steer:number;rpm:number;gear:number;slip:number;accel:number}
export type DriveInput={throttle:number;turn:number;brake:boolean;handbrake:boolean;wet:number}
export const initialDrive=(yaw=0):DriveState=>({speed:0,side:0,yaw,yawRate:0,steer:0,rpm:850,gear:1,slip:0,accel:0})
const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v))
const move=(a:number,b:number,d:number)=>a+clamp(b-a,-d,d)
const ratios=[3.4,2.15,1.52,1.13,.88,.69]
export function advanceDrive(s:DriveState,i:DriveInput,dt:number){
  dt=clamp(dt,0,1/30)
  const old=s.speed,v=Math.abs(old),grip=(1-clamp(i.wet,0,1)*.28)*(i.handbrake?.34:1)
  const maxSteer=.57/(1+v*v*.012)
  s.steer=move(s.steer,clamp(i.turn,-1,1)*maxSteer,dt*2.8)
  const opposite=i.throttle*old<-.15
  if(i.brake||opposite||i.handbrake){
    s.speed=move(old,0,dt*(i.brake?12.5:opposite?9:5.5)*Math.max(.65,grip))
  }else if(i.throttle){
    const forward=i.throttle>0
    const power=(forward?8.2:3.8)*(.87+.13*Math.sin(clamp(s.rpm/6500,0,1)*Math.PI))
    s.speed=clamp(old+i.throttle*power*dt-(old*.055+old*v*.0024)*dt,-7,37)
  }else s.speed=move(old,0,dt*(.65+v*.07+v*v*.0014))
  if(Math.abs(s.speed)<.035&&(!i.throttle||i.brake||i.handbrake||opposite))s.speed=0
  const safeYaw=s.speed*Math.tan(s.steer)/2.65
  const lateralLimit=9.81*grip/Math.max(1,v)
  const desired=clamp(safeYaw,-lateralLimit,lateralLimit)
  s.yawRate+=(desired-s.yawRate)*(1-Math.exp(-dt*(i.handbrake?3.5:8.2)))
  if(v<.2)s.yawRate*=Math.exp(-dt*12)
  const lateralTarget=-s.yawRate*s.speed*(i.handbrake?.52:.12)
  s.side+=(lateralTarget-s.side)*(1-Math.exp(-dt*(i.handbrake?2.4:8*grip)))
  s.slip=clamp(Math.abs(s.side)/3+Math.abs(safeYaw-desired)*.55+(i.handbrake?v/17:0),0,1)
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
