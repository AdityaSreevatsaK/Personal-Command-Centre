// What a timer asks of the device: a tone, a short vibration, a screen that stays on, and two
// settings kept on this device only. Each is a help: without it the timer on the screen still works.
import {REST_LENGTHS} from './workout-timer';
export type TimerSettings=Readonly<{rest:typeof REST_LENGTHS[number];sound:boolean}>;
const KEY='pcc.workouts.timer.v1';
export function readSettings():TimerSettings{
 try{
  const kept=JSON.parse(localStorage.getItem(KEY)??'{}') as Readonly<Record<string,unknown>>|null;
  return {rest:REST_LENGTHS.find(length=>length===kept?.rest)??REST_LENGTHS[0],sound:kept?.sound!==false};
 }catch{return {rest:REST_LENGTHS[0],sound:true};}
}
export function keepSettings(settings:TimerSettings):void{try{localStorage.setItem(KEY,JSON.stringify(settings));}catch{/* kept while the workout is open */}}
// The notes of a tone, when each starts and its pitch, and how loud and long each is. A step is soft. An end is
// three rising notes that are heard across a room.
type Tone=Readonly<{notes:readonly (readonly [after:number,pitch:number])[];level:number;lasts:number;wave:OscillatorType}>;
const STEP:Tone={notes:[[0,523]],level:.16,lasts:.5,wave:'sine'},END:Tone={notes:[[0,784],[.3,1047],[.6,1568]],level:.7,lasts:.9,wave:'triangle'};
// The device may hold a tone back for a while. One that comes later than this would only confuse.
const HELD_BACK=1500;
// The silent switch of an iPhone mutes a page, unless the page says that it plays something. That can stop music from
// another app, so it is said only while a tone sounds.
function createLoud(){
 const session=(navigator as Navigator&{audioSession?:{type:string}}).audioSession;let before:string|null=null,end=0;
 const calm=()=>{clearTimeout(end);if(session&&before!==null)session.type=before;before=null;};
 return {calm,loud(ms:number){if(!session)return;before??=session.type;session.type='playback';clearTimeout(end);end=window.setTimeout(calm,ms);}};
}
export function createTone(){
 let audio:AudioContext|null=null;const quiet=()=>{},{loud,calm}=createLoud();
 return Object.freeze({
  // A browser lets a page sound only after a press, so this is called during one.
  ready(){try{audio??=new AudioContext();void audio.resume().catch(quiet);}catch{/* no sound here */}},
  play(end:boolean){
   const here=audio;if(!here)return;const asked=performance.now(),{notes,level:most,lasts,wave}=end?END:STEP;loud(HELD_BACK);
   void here.resume().then(()=>{
    if(performance.now()-asked>HELD_BACK)return;
    loud((notes.at(-1)![0]+lasts)*1000+200);
    for(const [after,pitch] of notes){
     const from=here.currentTime+after,note=here.createOscillator(),level=here.createGain();
     note.type=wave;note.frequency.value=pitch;level.gain.setValueAtTime(0,from);level.gain.linearRampToValueAtTime(most,from+.03);level.gain.exponentialRampToValueAtTime(.0001,from+lasts);
     note.connect(level).connect(here.destination);note.start(from);note.stop(from+lasts+.02);
    }
   }).catch(quiet);
  },
  rest(){calm();void audio?.suspend().catch(quiet);},
  close(){calm();void audio?.close().catch(quiet);audio=null;}
 });
}
export function vibrate(pattern:number[]):void{if('vibrate' in navigator)navigator.vibrate(pattern);}
// Keeps the screen on while it is wanted and the page is seen. The browser itself lets go when the page is hidden.
export function createAwake(){
 let wanted=false,held:WakeLockSentinel|null=null,asking=false;
 async function update():Promise<void>{
  if(!wanted){const old=held;held=null;await old?.release().catch(()=>{});return;}
  if(asking||held&&!held.released||document.visibilityState!=='visible'||!('wakeLock' in navigator))return;
  asking=true;try{held=await navigator.wakeLock.request('screen');}catch{/* the device decides, for example on a low battery */}
  asking=false;if(!wanted)void update();
 }
 return Object.freeze({want(on:boolean){wanted=on;void update();}});
}
