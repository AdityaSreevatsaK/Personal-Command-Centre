// The sounds of the workout timer. They are made of plain tones, so there is no file to load. The small speaker
// of a phone gives back little below 800 Hz and sounds shrill above 4000. So a low note has soft partials above that,
// and the ear still hears the low pitch they belong to.
export const END_SOUNDS={exercise:'End of an exercise',rest:'End of a rest'} as const;
export type EndSound=keyof typeof END_SOUNDS;
export type SoundName=EndSound|'step'|'half';
// Seconds and hertz. A struck note rises to its level and then dies away over its length.
type Note=Readonly<{after:number;pitch:number;level:number;lasts:number;rises:number}>;
type Overtone=readonly [ratio:number,level:number,share:number];
const strike=(after:number,pitch:number,lasts:number,partials:readonly Overtone[],rises=.006):Note[]=>partials.map(([ratio,level,share])=>({after,pitch:pitch*ratio,level,lasts:lasts*share,rises}));
// Two almost equal tones beat slowly against each other, which is the swell of a gong. Most of it lies between 350 and 700 Hz,
// which a phone still gives back softly. The little above that fades first and only hints at the low note under it.
const GONG:readonly Overtone[]=[[1,.15,1],[2,.45,1],[2.004,.25,1],[3.01,.6,.85],[3.016,.3,.85],[4.1,.12,.6],[5.4,.03,.4]];
const BELL:readonly Overtone[]=[[1,.8,1],[2.01,.12,.5]];
const LIGHT:readonly Overtone[]=[[.5,.12,1],[1,.8,1],[2,.2,.6]],BAR:readonly Overtone[]=[[.5,.15,1],[1,1,1],[2,.3,.7],[3,.1,.4]];
// `level` follows the limiter. It balances the sounds while no peak is cut off, so measure the peak again after a
// change of notes. A step is a little softer than an end of a rest, the gong is calmer than both, and the halfway chime is the softest.
const SOUNDS:Readonly<Record<SoundName,Readonly<{notes:readonly Note[];level:number}>>>={
 // One low, calm gong.
 exercise:{notes:strike(0,196,4.2,GONG,.14),level:1.2},
 // A quick ripple of three notes upwards.
 rest:{notes:[659.3,880,1108.7].flatMap((pitch,i)=>strike(i*.12,pitch,i===2?.9:.5,LIGHT,.012)),level:1},
 // Two soft taps on one small bell, the same note twice: neither the low gong nor the rising ripple.
 half:{notes:[0,.24].flatMap(after=>strike(after,740,after?.6:.4,BELL,.015)),level:.5},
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
 const tones=notes.map(({after,pitch,level,lasts,rises})=>{
  const from=now+after,to=from+lasts,tone=audio.createOscillator(),part=audio.createGain(),{gain}=part;
  tone.type='sine';tone.frequency.value=pitch;gain.setValueAtTime(0,from);gain.linearRampToValueAtTime(level,from+rises);
  gain.exponentialRampToValueAtTime(level*.01,to-FADE);
  gain.linearRampToValueAtTime(0,to);tone.connect(part).connect(into);tone.start(from);tone.stop(to);return tone;
 });
 return {lasts:Math.max(...notes.map(({after,lasts})=>after+lasts)),stop(){
  const at=audio.currentTime;out.gain.setValueAtTime(level,at);out.gain.linearRampToValueAtTime(0,at+FADE);for(const tone of tones)tone.stop(at+FADE);
 }};
}
