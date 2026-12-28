// What a timer asks of the device: a soft tone, a short vibration, a screen that stays on, and two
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
// The notes of a tone: when it starts and its pitch.
const ONE=[[0,523]] as const,TWO=[[0,523],[.24,698]] as const;
export function createTone(){
 let audio:AudioContext|null=null;const quiet=()=>{};
 return Object.freeze({
  // A browser lets a page sound only after a press, so this is called during one.
  ready(){try{audio??=new AudioContext();void audio.resume().catch(quiet);}catch{/* no sound here */}},
  play(twice:boolean){
   const here=audio;if(!here)return;const asked=performance.now();
   // The device may hold the sound back for a while. A tone that comes late would only confuse.
   void here.resume().then(()=>{
    if(performance.now()-asked>1500)return;
    for(const [after,pitch] of twice?TWO:ONE){
     const from=here.currentTime+after,note=here.createOscillator(),level=here.createGain();
     note.frequency.value=pitch;level.gain.setValueAtTime(0,from);level.gain.linearRampToValueAtTime(.16,from+.03);level.gain.exponentialRampToValueAtTime(.0001,from+.5);
     note.connect(level).connect(here.destination);note.start(from);note.stop(from+.52);
    }
   }).catch(quiet);
  },
  rest(){void audio?.suspend().catch(quiet);},
  close(){void audio?.close().catch(quiet);audio=null;}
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
