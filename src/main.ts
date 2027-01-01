import './ui/preview.css'
import type { RegionId } from './world/places'
import type { Quality } from './core/engine'
import { CHAPTERS, progress as campaignProgress, resetCampaign } from './story/campaign'

const destinations: Record<RegionId, {name:string; at:string; t:string}> = {
  phewa: {name:'Pokhara · Sarangkot',at:'226,-2632,5,180,-8',t:'2026-10-29T08:30'},
  bhaktapur: {name:'Bhaktapur · Nyatapola',at:'60,48,12,0,-12',t:'2026-11-08T16:30'},
  kagbeni: {name:'Kagbeni · Mustang',at:'518,-860,25,180,-12',t:'2026-11-17T10:40'},
  langtang: {name:'Langtang · Valley',at:'1372,-195,20,270,-8',t:'2026-11-27T15:45'},
  khumbu: {name:'Khumbu · Kala Patthar',at:'-55,-754,7,95,-5',t:'2026-12-08T07:30'},
}
const id = <T extends HTMLElement>(key:string) => document.getElementById(key) as T
const menu = id<HTMLElement>('menu'), loading = id<HTMLElement>('loading'), hud = id<HTMLElement>('hud')
const loadingText = id<HTMLElement>('loading-text'), progress = id<HTMLProgressElement>('progress'), retry = id<HTMLButtonElement>('retry')
const status = (message:string, amount:number) => {loadingText.textContent = message; progress.value = Math.max(0,Math.min(1,amount))}
const returnToMenu = () => { const url = new URL(location.href); url.search = ''; url.hash = ''; location.assign(url.href) }
retry.onclick = returnToMenu
id('back').onclick = returnToMenu

async function launch(q:URLSearchParams, developer=false) {
  const place = q.get('fly')
  if (!place || !Object.hasOwn(destinations,place)) return
  const destination = destinations[place as RegionId]
  const urban=q.get('mode')==='city'
  if (!q.has('at')) q.set('at',destination.at)
  if (!q.has('t')) q.set('t',destination.t)
  const quality = q.get('q')
  if (!quality || !['low','medium','high'].includes(quality)) q.set('q','medium' satisfies Quality)
  menu.hidden = true; loading.hidden = false
  try {
    const {fly} = await import('./dev')
    await fly(q,status,developer)
    status('Ready',1)
    loading.hidden = true
    id('destination').textContent = urban?'Pokhara · Lakeside':destination.name
    hud.hidden = false; id('touch').hidden = false
  } catch (error) {
    console.error('World load failed',error)
    id('loading-title').textContent = 'Landscape unavailable'
    status('The landscape could not load. Check your connection, WebGL support or try a lower graphics setting.',0)
    retry.hidden = false
  }
}
const mode=id<HTMLSelectElement>('mode'),placeSelect=id<HTMLSelectElement>('place'),begin=id<HTMLButtonElement>('begin'),restart=id<HTMLButtonElement>('restart-story')
function menuState(){
  const saved=campaignProgress(),story=mode.value==='story',urban=mode.value==='city'
  placeSelect.disabled=story||urban
  if(urban)placeSelect.value='phewa'
  if(story)placeSelect.value=CHAPTERS[Math.min(4,saved.completed===5?0:saved.completed)].id
  begin.textContent=story?(saved.completed>0&&saved.completed<5?'Resume chapter '+(saved.completed+1):'Begin the journey'):urban?'Drive through Pokhara':'Explore Nepal'
  restart.hidden=!story||saved.completed===0
}
restart.onclick=()=>{if(confirm('Start the story again? Saved progress will be cleared.')){resetCampaign();menuState()}}
mode.onchange=menuState;menuState()
id<HTMLFormElement>('launch').onsubmit = event => {
  event.preventDefault()
  if(mode.value==='story'&&campaignProgress().completed===5)resetCampaign()
  void launch(new URLSearchParams({fly:id<HTMLSelectElement>('place').value,q:id<HTMLSelectElement>('quality').value,lens:id<HTMLSelectElement>('lens').value,weather:id<HTMLSelectElement>('weather').value,mode:id<HTMLSelectElement>('mode').value}))
}
const q = new URLSearchParams(location.search)
if (q.has('fly')) void launch(q,true)
