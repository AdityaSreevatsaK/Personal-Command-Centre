// The sounds of the workout timer. They are made of plain tones, so there is no file to load. The small speaker
// of a phone gives back little below 800 Hz and sounds shrill above 4000, so their strength lies between.
export const END_SOUNDS={bell:'Bell',chime:'Chime',buzzer:'Buzzer'} as const;
export type EndSound=keyof typeof END_SOUNDS;
export type SoundName=EndSound|'step';
// Seconds and hertz. A struck note dies away over its length, and a held one keeps its strength.
type Note=Readonly<{after:number;pitch:number;level:number;lasts:number;wave:OscillatorType;held:boolean}>;
type Overtone=readonly [ratio:number,level:number,share:number];
const strike=(after:number,pitch:number,lasts:number,partials:readonly Overtone[]):Note[]=>partials.map(([ratio,level,share])=>({after,pitch:pitch*ratio,level,lasts:lasts*share,wave:'sine',held:false}));
// What a cast bell sounds at once, from its hum to its high partials, which die away first.
const BELL:readonly Overtone[]=[[.5,.15,1],[1,.5,1],[1.2,.18,.8],[1.5,.18,.7],[2,1,1],[3,.3,.5],[4,.12,.3]],BAR:readonly Overtone[]=[[.5,.15,1],[1,1,1],[2,.3,.7],[3,.1,.4]];
const horn=(after:number,lasts:number):Note[]=>([[830.6,1],[1046.5,.8],[415.3,.3]] as const).map(([pitch,level])=>({after,pitch,level,lasts,wave:'square',held:true}));
// `level` follows the limiter. It is set so that the highest peak stays about 1 dB below the point where it would be
// cut off, so measure the peak again after a change of notes. A step is a little softer than an end.
const SOUNDS:Readonly<Record<SoundName,Readonly<{notes:readonly Note[];level:number}>>>={
 bell:{notes:[0,.5,1].flatMap(after=>strike(after,880,1.8,BELL)),level:1.09},
 chime:{notes:[0,.95].flatMap(from=>[1046.5,1318.5,1568,2093].flatMap((pitch,i)=>strike(from+i*.15,pitch,1.3,BAR))),level:.98},
 buzzer:{notes:[...horn(0,.35),...horn(.5,.35),...horn(1,1.2)],level:1.05},
 step:{notes:strike(0,1318.5,.4,BAR),level:1}
};
// Seconds.
export const FADE=.04;
export type Playing=Readonly<{lasts:number;stop():void}>;
// Starts a sound at once. `stop` fades it out, because one that is cut off clicks.
export function startSound(audio:BaseAudioContext,name:SoundName):Playing{
 const {notes,level}=SOUNDS[name],now=audio.currentTime,into=audio.createGain(),soft=audio.createBiquadFilter(),limit=audio.createDynamicsCompressor(),out=audio.createGain();
 into.gain.value=3;soft.type='lowpass';soft.frequency.value=4500;out.gain.value=level;
 // Strong notes pressed together by a limiter are louder at the same peak.
 limit.threshold.value=-12;limit.knee.value=3;limit.ratio.value=20;limit.attack.value=.001;limit.release.value=.12;
 into.connect(soft).connect(limit).connect(out).connect(audio.destination);
 const tones=notes.map(({after,pitch,level,lasts,wave,held})=>{
  const from=now+after,to=from+lasts,tone=audio.createOscillator(),part=audio.createGain(),{gain}=part;
  tone.type=wave;tone.frequency.value=pitch;gain.setValueAtTime(0,from);gain.linearRampToValueAtTime(level,from+(held?.015:.006));
  if(held)gain.setValueAtTime(level,to-FADE);else gain.exponentialRampToValueAtTime(level*.01,to-FADE);
  gain.linearRampToValueAtTime(0,to);tone.connect(part).connect(into);tone.start(from);tone.stop(to);return tone;
 });
 return {lasts:Math.max(...notes.map(({after,lasts})=>after+lasts)),stop(){
  const at=audio.currentTime;out.gain.setValueAtTime(level,at);out.gain.linearRampToValueAtTime(0,at+FADE);for(const tone of tones)tone.stop(at+FADE);
 }};
}
