import type { RegionId } from '../world/places'
import type { World } from '../world/world'
import type { Walk, Route } from '../world/walk'
import { Person } from '../world/person'

type Chapter={id:RegionId;title:string;recipient:string;cast:string|null;color:string;route:Route;intro:string;letter:string;reply:string;choices:string[]}
export const CHAPTERS:Chapter[]=[
 {id:'phewa',title:'The Boat',recipient:'Sani',cast:'sani',color:'#7d9a72',route:{start:[-300,1640.6],goal:[-342.1,1626.4],label:'Find Sani on the south shore',note:'Green thread · Phewa'},intro:'Nine days after Hajurba died, Nisha follows the green thread to the shore beneath the white stupa. The river washed the name off the envelope. The clue is a mountain standing on its head in the water.',letter:'Sani,\n\nThey say two months is long enough to be angry. It has been five. I was wrong about the boat. Not about who should row it; you never could hold it straight. I was wrong to take it without asking.\n\nFrom your door the fish-tail mountain is standing on its head in the water. Come across. Or hang a cloth out, any colour, and I’ll come.\n\nThe boat is yours. I only wanted to be asked.',reply:'“Thirty-four years. He stood right there holding a letter. He said, who is this for, sister, my eyes are bad. I said mine too.” She presses a green cloth into the bag. “Tell him it came.”',choices:['The river took your name off it.','I don’t know yet.','He was ashamed, I think.']},
 {id:'bhaktapur',title:'The Lamps',recipient:'Laxmi Prajapati',cast:'laxmi',color:'#b45d50',route:{start:[-63.3,206.3],goal:[-111.3,196.3],label:'Find the yard with the pottery wheels',note:'Red thread · Bhaktapur'},intro:'On Laxmi Puja, Nisha carries a red-thread letter addressed to the yard below the five roofs. The old potter is working among rows of clay lamps.',letter:'Miss Laxmi P—\n\nWe have looked at the six pieces you sent. The committee does not usually agree about anything. It agreed about these.\n\nA place is held for you in the ceramics course, with the fee paid and a bed in the hostel. Term begins on the first of Magh. Please send one line to say you are coming.\n\nOne of us wishes to know how you got that black without a second firing.\n\nWith respect, The Registrar',reply:'“Twenty-six years I thought they said no. They said yes. It’s rice husk. You smother it with rice husk.” She gives Nisha a black lamp. “Tell him I said later. I’m sorry I said later.”',choices:['Yes, this is the letter he carried.','I wish I knew why.','I think he could not read the address.']},
 {id:'kagbeni',title:'The Kitchen',recipient:'Pema',cast:'pema',color:'#ede5cc',route:{start:[426.9,-835.6],goal:[460.5,-838.9],label:'Find Pema near the old gompa',note:'White thread · Mustang'},intro:'The wind pushes dust down the alleys. Nisha has read the white-thread letter twice. It was written by a retired teacher to someone who used to wait out the wind in her kitchen.',letter:'To the one who waits out the wind in my kitchen,\n\nEvery month you bring the bag, and every month you ask me to read the letters because your eyes are tired. I’ve watched those eyes find a lost goat on the Thorong side.\n\nI teach thirty children. In two winters they can read. There’s no shame in it; it’s only a road nobody took you down.\n\nWe’ll start with your name. It has only three letters. I have told no one. If you’d rather not, there will still be tea.\n\nP.',reply:'“That’s my hand. I wrote a letter to a man who couldn’t read, to tell him I knew he couldn’t read.” She writes his name, आइते, on the envelope. “Take it to him.”',choices:['No, he never learned as far as I know.','I don’t know.','Maybe he found someone to teach him.']},
 {id:'langtang',title:'The Village',recipient:'Tenzing',cast:'tenzing',color:'#d5b66a',route:{start:[1368.2,-197.9],goal:[1403.6,-168.9],label:'Find Tenzing in the new village',note:'Yellow thread · Langtang'},intro:'The fourth letter belongs to a home that no longer stands. Nisha follows the valley trail to the new village. Tenzing is building a wall.',letter:'Tenzing,\n\nThe teacher is writing this for me and he says to speak slowly. Your aunt’s roof is mended. The dzomo had her calf, a white one. It shouts all night, so your father has named it Radio.\n\nAre you eating? Say yes. I put your coat in the big chest with the walnut leaves. It has years left in it and so have your arms.\n\nWhen the rhododendrons are finished, the path is safe. Come then. I’ll see you from the roof before you see me. I always do.\n\nYour mother',reply:'“If it had come on time, I would have put it in the tin with the rest. And the tin was in the house. Your grandfather lost one letter. It’s the only one I’ve got.” He writes: It came.',choices:['He was sorry.','He never knew what it meant.','I will tell him.']},
 {id:'khumbu',title:'The Bag',recipient:'Hajurba',cast:null,color:'#7691b8',route:{start:[-36.6,-724.5],goal:[-55,-753.6],label:'Carry the last letter to Kala Patthar',note:'Blue thread · Khumbu'},intro:'On the forty-ninth day, Nisha climbs with four replies. One letter remains. Its address is the nickname only Hajurba used for her: Junkiri.',letter:'Junkiri,\n\nYou are two years old today. You cannot read this. Until this winter, neither could I. So we are starting level.\n\nI learned it up here, where only the crows could see me get it wrong. I have carried the mail for thirty-four years. I know the weight of a wedding and the weight of a death; they weigh the same.\n\nThere are four I could not bring. The threads came off. I should have said the true thing at the doors, and I said the thing about my eyes. When you can read, take them round for me. You will not mind asking.\n\nAnd then the bag is empty. Don’t keep it. It was only ever heavy because I didn’t say.\n\nआइते',reply:'Nisha sets the four replies beside the cairn. The bag is empty.\n\n“I went back to work on Thursday. I tied the bell to the scooter.”\n\n“What’s that noise?”\n\n“Post.”',choices:['Leave the replies and ring the bell.']}
]
export const PROLOGUE='My grandfather carried the mail on foot for thirty-four years. He died on a Tuesday, in the dry weeks after the rains. The lama counted on his beads and said forty-nine days. In the rice chest I found his old mailbag: five undelivered letters, each tied with a different coloured thread. A man can’t cross with a full bag. So I took leave from work.'
const SAVE='hulaki-campaign-v1'
type Save={completed:number;choices:string[]}
export function progress():Save{try{const x=JSON.parse(localStorage.getItem(SAVE)??'null');if(x&&Number.isInteger(x.completed)&&x.completed>=0&&x.completed<=5&&Array.isArray(x.choices))return x}catch{}return {completed:0,choices:[]}}
export function resetCampaign(){try{localStorage.removeItem(SAVE)}catch{}}
export function chapterURL(index:number,q:string){
  const url=new URL(location.href);url.search='';url.searchParams.set('fly',CHAPTERS[Math.max(0,Math.min(4,index))].id);url.searchParams.set('mode','story');url.searchParams.set('q',q);return url.href
}
export class Campaign {
  readonly chapter:Chapter;readonly index:number
  private npc:Person|null=null
  private panel=document.getElementById('dialogue')!
  private title=document.getElementById('dialogue-title')!
  private speaker=document.getElementById('dialogue-speaker')!
  private body=document.getElementById('dialogue-body')!
  private buttons=document.getElementById('dialogue-actions')!
  private hint=document.getElementById('interact') as HTMLButtonElement
  private compass=document.getElementById('compass')!
  private journal=document.getElementById('journal')!
  private completed=false
  paused=false
  private constructor(private w:World,private walk:Walk,private quality:string){
    this.index=CHAPTERS.findIndex(c=>c.id===w.id);this.chapter=CHAPTERS[this.index]
    document.getElementById('mode-label')!.textContent='Chapter '+(this.index+1)+' · '+this.chapter.title
    document.getElementById('route-thread')!.style.background=this.chapter.color
    document.getElementById('route-thread')!.hidden=false
    this.hint.onclick=()=>this.interact()
    window.addEventListener('keydown',e=>{if(e.code==='KeyE'&&!e.repeat)this.interact();if(e.code==='Escape'&&this.paused&&!this.completed)this.close()})
  }
  static async create(w:World,walk:Walk,base:string,quality:string,skipIntro=false){
    const c=new Campaign(w,walk,quality)
    if(c.chapter.cast){
      c.npc=await Person.load(base,c.chapter.cast)
      const [x,z]=c.chapter.route.goal
      c.npc.group.position.set(x,w.ground.height(x,z)+.015,z)
      w.group.add(c.npc.group)
    }
    if(!skipIntro)c.show('Chapter '+(c.index+1)+' · '+c.chapter.title,'Nisha',(c.index===0?PROLOGUE+'\n\n':'')+c.chapter.intro,[['Continue',()=>c.close()]])
    return c
  }
  private show(title:string,speaker:string,body:string,actions:[string,()=>void][]){
    this.paused=true;this.panel.hidden=false;this.title.textContent=title;this.speaker.textContent=speaker;this.body.textContent=body;this.buttons.replaceChildren()
    for(const [label,action] of actions){const b=document.createElement('button');b.textContent=label;b.onclick=action;this.buttons.append(b)}
  }
  private close(){this.paused=false;this.panel.hidden=true}
  private interact(){
    if(this.paused||this.completed||this.walk.distanceToGoal>4.5)return
    this.show('The '+['green','red','white','yellow','blue'][this.index]+' letter',this.chapter.recipient,this.chapter.letter,[['Continue',()=>this.choose()]])
  }
  private choose(){
    this.show(this.chapter.title,this.chapter.recipient,this.chapter.reply,this.chapter.choices.map((choice)=>[choice,()=>this.finish(choice)]))
  }
  private finish(choice:string){
    const saved=progress(),choices=saved.choices.slice();choices[this.index]=choice
    try{localStorage.setItem(SAVE,JSON.stringify({completed:Math.max(saved.completed,this.index+1),choices}))}catch{}
    this.completed=true
    this.show(this.index===4?'The journey is complete':'Letter delivered',this.index===4?'Hulaki':'Nisha',this.index===4?'Five letters. Five roads. The bag is empty.':'A reply has been placed in the mailbag. Continue to the next posting.',[
      [this.index===4?'Return to title':'Continue the journey',()=>{if(this.index===4){const u=new URL(location.href);u.search='';location.assign(u.href)}else location.assign(chapterURL(this.index+1,this.quality))}],
      ['Keep exploring',()=>this.close()]
    ])
  }
  update(dt:number,yaw:number){
    const d=this.walk.distanceToGoal,[gx,gz]=this.chapter.route.goal
    const angle=Math.atan2(gx-this.walk.pos.x,-(gz-this.walk.pos.z))-yaw
    this.compass.style.transform='rotate('+angle+'rad)'
    this.compass.hidden=this.completed
    this.hint.hidden=this.completed||this.paused||d>4.5
    this.hint.textContent=this.index===4?'Open last letter [E]':'Deliver letter [E]'
    this.journal.textContent=this.completed?'Letter delivered':d<4.5?'Press E to read the letter':this.chapter.route.note
    if(this.npc){
      const pos=this.npc.group.position
      this.npc.group.rotation.y=Math.atan2(this.walk.pos.x-pos.x,this.walk.pos.z-pos.z)
      this.npc.animate(dt,this.paused&&!this.completed?'talk':'idle',0)
    }
  }
}
