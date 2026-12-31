/** Original procedural sound effects: wind, footfalls and a small brass postal bell.
 * No third-party audio, no microphone, no network access. */
export class WorldSound {
  private context:AudioContext|null=null
  private master:GainNode|null=null
  private noise:AudioBuffer|null=null
  private foot=0
  private muted=false
  constructor(){
    const begin=()=>this.enable()
    window.addEventListener('pointerdown',begin,{once:true})
    window.addEventListener('keydown',begin,{once:true})
    const toggle=document.getElementById('sound-toggle')
    if(toggle)toggle.onclick=()=>{this.enable();this.muted=!this.muted;if(this.master&&this.context)this.master.gain.setTargetAtTime(this.muted?0:.28,this.context.currentTime,.08);toggle.textContent=this.muted?'Sound off':'Sound on'}
  }
  private enable(){
    try{
      if(this.context){void this.context.resume().catch(()=>{});return}
      const c=this.context=new AudioContext(),m=this.master=c.createGain()
      m.gain.value=.28;m.connect(c.destination)
      const b=this.noise=c.createBuffer(1,c.sampleRate*2,c.sampleRate),data=b.getChannelData(0)
      let last=0
      for(let i=0;i<data.length;i++){last=(last+.16*(Math.random()*2-1))*.94;data[i]=last}
      const wind=c.createBufferSource();wind.buffer=b;wind.loop=true
      const filter=c.createBiquadFilter();filter.type='lowpass';filter.frequency.value=420
      const gain=c.createGain();gain.gain.value=.095
      wind.connect(filter).connect(gain).connect(m);wind.start()
    }catch{}
  }
  step(dt:number,speed:number,hard:boolean){
    if(speed<.15){this.foot=0;return}
    this.foot+=dt*(speed>1.6?3.4:1.8)
    if(this.foot<1)return;this.foot%=1
    const c=this.context,m=this.master,b=this.noise;if(!c||!m||!b||this.muted)return
    const t=c.currentTime,s=c.createBufferSource(),filter=c.createBiquadFilter(),g=c.createGain()
    s.buffer=b;s.playbackRate.value=.8+Math.random()*.4;filter.type='bandpass';filter.frequency.value=hard?1050:450;filter.Q.value=.7
    g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(.7,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+.19)
    s.connect(filter).connect(g).connect(m);s.start(t,Math.random()*1.5,.23)
  }
  bell(){this.enable();const c=this.context,m=this.master;if(!c||!m||this.muted)return
    const t=c.currentTime
    for(const [f,vol,d] of [[520,.17,1.7],[831,.08,1.3],[1241,.047,.75],[1983,.023,.37]]){
      const o=c.createOscillator(),g=c.createGain();o.type='sine';o.frequency.value=f;g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+d);o.connect(g).connect(m);o.start(t);o.stop(t+d+.03)
    }
  }
}
