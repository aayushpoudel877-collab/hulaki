/** Original procedural sound effects: wind, footfalls and a small brass postal bell.
 * No third-party audio, no microphone, no network access. */
export class WorldSound {
  private context:AudioContext|null=null
  private master:GainNode|null=null
  private noise:AudioBuffer|null=null
  private foot=0
  private muted=false
  private motor:OscillatorNode|null=null
  private motorOvertone:OscillatorNode|null=null
  private motorGain:GainNode|null=null
  private tireGain:GainNode|null=null
  private rainGain:GainNode|null=null
  private tireFilter:BiquadFilterNode|null=null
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
      const engine=this.motor=c.createOscillator(),overtone=this.motorOvertone=c.createOscillator(),engineGain=this.motorGain=c.createGain(),low=c.createBiquadFilter()
      engine.type='triangle';engine.frequency.value=39;overtone.type='sawtooth';overtone.frequency.value=78
      low.type='lowpass';low.frequency.value=185;low.Q.value=.35;engineGain.gain.value=0
      const harmonic=c.createGain();harmonic.gain.value=.18
      engine.connect(low);overtone.connect(harmonic).connect(low);low.connect(engineGain).connect(m);engine.start();overtone.start()
      const tire=c.createBufferSource(),tireFilter=this.tireFilter=c.createBiquadFilter(),tireGain=this.tireGain=c.createGain()
      tire.buffer=b;tire.loop=true;tireFilter.type='bandpass';tireFilter.frequency.value=400;tireGain.gain.value=0;tire.connect(tireFilter).connect(tireGain).connect(m);tire.start()
      const rain=c.createBufferSource(),rainFilter=c.createBiquadFilter(),rainGain=this.rainGain=c.createGain()
      rain.buffer=b;rain.loop=true;rainFilter.type='highpass';rainFilter.frequency.value=950;rainGain.gain.value=0;rain.connect(rainFilter).connect(rainGain).connect(m);rain.start()
    }catch{}
  }
  vehicle(driving:boolean,speed:number,throttle:boolean,brake:boolean,engineRpm=850,slip=0){
    const c=this.context;if(!c||!this.motor||!this.motorOvertone||!this.motorGain||!this.tireGain||!this.tireFilter)return
    const v=Math.abs(speed),t=c.currentTime,rpm=engineRpm/30
    this.motor.frequency.setTargetAtTime(rpm,t,.15);this.motorOvertone.frequency.setTargetAtTime(rpm*2,t,.15)
    this.motorGain.gain.setTargetAtTime(driving?(.075+Math.min(.14,v*.008)+(throttle?.065:0)):0,t,.14)
    this.tireFilter.frequency.setTargetAtTime(280+v*32+slip*1250,t,.18)
    this.tireGain.gain.setTargetAtTime(driving?Math.min(.23,v*.012)+slip*.20+(brake?Math.min(.09,v*.01):0):0,t,.12)
  }
  climate(wet:number){if(this.rainGain&&this.context)this.rainGain.gain.setTargetAtTime(Math.max(0,wet-.25)*.33,this.context.currentTime,.3)}
  step(dt:number,speed:number,hard:boolean){
    if(speed<.15){this.foot=0;return}
    this.foot+=dt*(speed>1.6?3.4:1.8)
    if(this.foot<1)return;this.foot%=1
    const c=this.context,m=this.master,b=this.noise;if(!c||!m||!b||this.muted)return
    const t=c.currentTime,s=c.createBufferSource(),filter=c.createBiquadFilter(),g=c.createGain()
    s.buffer=b;s.playbackRate.value=.8+Math.random()*.4;filter.type='bandpass';filter.frequency.value=hard?1050:450;filter.Q.value=.7
    g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(.7,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+.19)
    s.connect(filter).connect(g).connect(m);s.start(t,Math.random()*1.5,.23)
    const thud=c.createOscillator(),low=c.createGain();thud.type='sine';thud.frequency.setValueAtTime(hard?91:70,t);thud.frequency.exponentialRampToValueAtTime(40,t+.10);low.gain.setValueAtTime(.001,t);low.gain.exponentialRampToValueAtTime(.23,t+.012);low.gain.exponentialRampToValueAtTime(.001,t+.13);thud.connect(low).connect(m);thud.start(t);thud.stop(t+.14)
  }
  bell(){this.enable();const c=this.context,m=this.master;if(!c||!m||this.muted)return
    const t=c.currentTime
    for(const [f,vol,d] of [[520,.17,1.7],[831,.08,1.3],[1241,.047,.75],[1983,.023,.37]]){
      const o=c.createOscillator(),g=c.createGain();o.type='sine';o.frequency.value=f;g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+d);o.connect(g).connect(m);o.start(t);o.stop(t+d+.03)
    }
  }
}
