import * as THREE from 'three'
import { Engine, QUALITY, type Quality } from './core/engine'
import { loadTextures } from './gfx/textures'
import type { RegionId } from './world/places'
import { World } from './world/world'
import { lensName, setLens } from './gfx/cinema'
import { Weather, weatherName } from './gfx/weather'
import { Person } from './world/person'
import { Walk } from './world/walk'
import { Campaign,CHAPTERS } from './story/campaign'
import { WorldSound } from './gfx/sound'
import { City } from './world/city'

/** Free camera for looking at the land: ?fly=phewa&at=x,z,up,yaw,pitch&t=2026-10-29T06:20 (Nepal time). */
export async function fly(q: URLSearchParams, step: (s: string, k: number) => void = () => {}, developer = true) {
  const quality = q.get('q') as Quality
  const e = new Engine(document.getElementById('view') as HTMLCanvasElement, Object.hasOwn(QUALITY, quality) ? quality : 'medium')
  e.steady = q.has('steady')
  const date = Date.parse(q.get('t') + ':00+05:45')
  if (Number.isFinite(date)) e.now = date
  const base = import.meta.env.BASE_URL
  const t0 = performance.now()
  const [tex] = await Promise.all([loadTextures(base, 4), e.sky.loadStars(base + 'data/stars/stars.bin')])
  const w = await World.load(e, q.get('fly') as RegionId, tex, step)
  const load = performance.now() - t0
  const coords = (q.get('at') ?? '0,0,60,0,-10').split(',').map(Number)
  const [x, z, up, yaw, pitch] = coords.length === 5 && coords.every(Number.isFinite) ? coords : [0,0,60,0,-10]
  const keys = new Set<string>()
  let a = (yaw * Math.PI) / 180, b = (pitch * Math.PI) / 180
  const cam = e.cam
  const urban=q.get('mode')==='city'
  if(urban&&!Number.isFinite(date))e.now=Date.UTC(2026,9,29,3,45)
  let city:City|null=null
  const story=q.get('mode')==='story'
  const walking=story||q.get('mode')==='walk'
  let campaign:Campaign|null=null
  const pausedKeys=new Set<string>()
  let walker:Walk|null=null
  if(walking){
    step('Preparing Nisha',.96)
    walker=new Walk(w,await Person.load(base),cam,story?CHAPTERS.find(c=>c.id===w.id)?.route:undefined)
    a=walker.startYaw;b=-.10
    document.getElementById('walk-objective')!.hidden=false
    document.getElementById('desktop-hint')!.textContent='WASD walk · Shift jog · B bell · drag to orbit'
    document.getElementById('mode-label')!.textContent='Walking preview'
    document.getElementById('flight-controls')!.hidden=true
    document.getElementById('run-control')!.hidden=false
    if(story){step('Opening the letter',.98);campaign=await Campaign.create(w,walker,base,e.quality,q.has('skipintro'))}
  }
  if(urban){step('Opening the city',.96);city=await City.create(w,base);a=0;b=0;document.getElementById('mode-label')!.textContent='Urban free roam';document.getElementById('desktop-hint')!.textContent='Drag to orbit · F enter or exit · M weather';document.getElementById('flight-controls')!.hidden=true;document.getElementById('run-control')!.hidden=true;document.getElementById('drive-control')!.hidden=false}
  const lens=setLens(cam,urban?'cinema':walking?'cinema':lensName(q.get('lens')))
  const fov = Number(q.get('fov'))
  if (q.has('fov') && Number.isFinite(fov)) cam.fov=THREE.MathUtils.clamp(fov,12,100)
  e.post.focalMm=lens.mm;e.post.aperture=lens.aperture;e.post.focus=lens.focus;e.post.grain=lens.grain;e.post.warp=lens.warp;e.post.sharpness=lens.sharp
  const f=Number(q.get('focus')??12);e.post.focusAt=walking?4:Number.isFinite(f)?THREE.MathUtils.clamp(f,.8,500):12
  e.post.aces=q.get('grade')==='aces'||urban
  if(urban){e.post.optics=.18;e.post.grain=.003;e.post.grade.bloom=.015;e.post.grade.vignette=.045}
  if(walking||urban){e.post.focus=0;e.post.sharpness=urban?.16:.34;e.post.aoK=urban?1.48:1.25;e.post.grain=urban?.003:.004;e.post.grade.exposure=urban?1.03:1.13;e.post.grade.sat=urban?1.04:1.10}
  e.resize()
  cam.position.set(x, w.ground.height(x, z) + up, z)
  const climate=q.get('weather')||((urban||story&&w.id==='phewa')?'clear':null)
  const weather=new Weather(e,w.terrain,weatherName(climate,w.id),city?.pos.y??walker?.pos.y??w.ground.height(x,z))
  const weatherButton=document.getElementById('weather-cycle')
  const cycleWeather=()=>{const current=weather.cycle();if(weatherButton)weatherButton.textContent='Weather · '+current}
  if(weatherButton){weatherButton.textContent='Weather · '+weatherName(climate,w.id);weatherButton.onclick=cycleWeather}
  const lightButton=document.getElementById('light-cycle')!
  const lighting=[['Morning',9,30],['Golden hour',16,45],['Twilight',18,15],['Midday',12,0]] as const
  let lightIndex=0
  if(urban){lightButton.hidden=false;lightButton.onclick=()=>{lightIndex=(lightIndex+1)%lighting.length;const [name,h,m]=lighting[lightIndex];e.now=Date.UTC(2026,9,29,h-5,m-45);e.post.settle=true;lightButton.textContent=name}}
  const clean=document.getElementById('clean-view')!
  const capture=()=>{const active=document.body.classList.toggle('clean-view');clean.textContent=active?'Show HUD':'Hide HUD'}
  clean.onclick=capture;window.addEventListener('keydown',ev=>{if(ev.code==='KeyH'&&!ev.repeat)capture()})
  const sound=new WorldSound()
  window.addEventListener('keydown',ev=>{if(ev.code==='KeyB'&&!ev.repeat)sound.bell()})
  window.addEventListener('keydown',ev=>{if(ev.code==='KeyM'&&!ev.repeat)cycleWeather()})
  window.addEventListener('keydown', (k) => keys.add(k.code)); window.addEventListener('keyup', (k) => keys.delete(k.code))
  const lookDelta = (dx:number,dy:number) => {a -= dx*.003; b = THREE.MathUtils.clamp(b-dy*.003,urban?-.48:-1.48,urban?.48:1.48)}
  let drag: {id:number;x:number;y:number}|null = null
  e.canvas.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return
    drag = {id:ev.pointerId,x:ev.clientX,y:ev.clientY}
    e.canvas.setPointerCapture(ev.pointerId)
  })
  e.canvas.addEventListener('pointermove', ev => {
    if (!drag || drag.id !== ev.pointerId) return
    lookDelta(ev.clientX-drag.x,ev.clientY-drag.y)
    drag.x=ev.clientX;drag.y=ev.clientY
  })
  const stopDrag = () => {drag=null}
  e.canvas.addEventListener('pointerup',stopDrag)
  e.canvas.addEventListener('pointercancel',stopDrag)
  e.canvas.addEventListener('lostpointercapture',stopDrag)
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-key]')) {
    const key = button.dataset.key!
    button.addEventListener('pointerdown', ev => {ev.preventDefault();button.setPointerCapture(ev.pointerId);keys.add(key)})
    for (const event of ['pointerup','pointercancel','lostpointercapture']) button.addEventListener(event,()=>keys.delete(key))
  }
  const clear = () => {keys.clear();drag=null}
  window.addEventListener('blur',clear)
  document.addEventListener('visibilitychange',clear)
  let last = performance.now()
  const dir = new THREE.Vector3(),move = new THREE.Vector3(),right = new THREE.Vector3()
  const one = (dt: number) => {
    if(city){city.update(dt,keys,cam,a,b,weather.wetness);sound.vehicle(city.driving,city.speed,keys.has('KeyW')||keys.has('ArrowUp'),keys.has('Space'),city.rpm,city.slip);sound.step(dt,city.driving?0:city.footSpeed,true);sound.climate(weather.wetness);cam.updateMatrixWorld();weather.update(dt);w.update(dt,cam);e.draw(dt);return}
    if(walker){
      const ox=walker.pos.x,oz=walker.pos.z
      walker.update(dt,campaign?.paused?pausedKeys:keys,a,b);campaign?.update(dt,a);
      sound.step(dt,dt?Math.hypot(walker.pos.x-ox,walker.pos.z-oz)/dt:0,w.id==='bhaktapur'||w.ground.at(walker.pos.x,walker.pos.z,1)>.2);cam.updateMatrixWorld();weather.update(dt);w.update(dt,cam);e.draw(dt);return
    }
    // yaw 0 looks north, 90 looks east
    dir.set(Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b))
    const v = (keys.has('ShiftLeft') ? 220 : 30) * dt
    move.set(0,0,0)
    if (keys.has('KeyW')) move.add(dir)
    if (keys.has('KeyS')) move.sub(dir)
    right.set(Math.cos(a),0,Math.sin(a))
    if (keys.has('KeyA')) move.sub(right)
    if (keys.has('KeyD')) move.add(right)
    if (keys.has('KeyE')) move.y++
    if (keys.has('KeyQ')) move.y--
    if (move.lengthSq()) cam.position.addScaledVector(move.normalize(),v)
    const limit = w.data.meta.near/2 - 5
    cam.position.x = THREE.MathUtils.clamp(cam.position.x,-limit,limit)
    cam.position.z = THREE.MathUtils.clamp(cam.position.z,-limit,limit)
    cam.position.y = THREE.MathUtils.clamp(cam.position.y,w.ground.height(cam.position.x,cam.position.z)+1.8,10000)
    cam.lookAt(dir.add(cam.position))
    cam.updateMatrixWorld()
    weather.update(dt)
    w.update(dt, cam)
    e.draw(dt)
  }
  if(city)city.update(0,keys,cam,a,b)
  if(walker) walker.update(0,keys,a,b)
  w.terrain.settleShadows()
  if (developer) Object.assign(window, { e, w, THREE, load, weather, walker, campaign, city, look(nx: number, nz: number, nup: number, ny: number, np: number, t?: string) {
    cam.position.set(nx, w.ground.height(nx, nz) + nup, nz); a = (ny * Math.PI) / 180; b = (np * Math.PI) / 180
    if (t) e.now = Date.parse(t + ':00+05:45')
    e.post.cut(); e.post.settle = true
    one(0.016); w.terrain.settleShadows()
    for (let i = 0; i < 24; i++) one(0.016)
  } })
  const loop = () => { const n = performance.now(), dt = Math.min((n - last) / 1000, 0.1); last = n; if (!document.hidden) one(dt); requestAnimationFrame(loop) }
  loop()
}
