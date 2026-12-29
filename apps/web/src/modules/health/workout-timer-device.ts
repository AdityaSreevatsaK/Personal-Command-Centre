// What a timer asks of the device: a sound, a short vibration, a screen that stays on, and its
// settings, kept on this device only. Each is a help: without it the timer on the screen still works.
import {REST_LENGTHS} from './workout-timer';
import {END_SOUNDS,FADE,startSound,type EndSound,type SoundName} from './workout-sounds';
export type TimerSettings=Readonly<{rest:typeof REST_LENGTHS[number];sound:boolean;end:EndSound}>;
const KEY='pcc.workouts.timer.v1';
export function readSettings():TimerSettings{
 try{
  const kept=JSON.parse(localStorage.getItem(KEY)??'{}') as Readonly<Record<string,unknown>>|null;
  return {rest:REST_LENGTHS.find(length=>length===kept?.rest)??REST_LENGTHS[0],sound:kept?.sound!==false,end:(Object.keys(END_SOUNDS) as EndSound[]).find(name=>name===kept?.end)??'bell'};
 }catch{return {rest:REST_LENGTHS[0],sound:true,end:'bell'};}
}
export function keepSettings(settings:TimerSettings):void{try{localStorage.setItem(KEY,JSON.stringify(settings));}catch{/* kept while the workout is open */}}
// The device may hold a sound back for a while. A step that comes later than this would only confuse, but an end is
// still news. After QUIET, which is longer than the longest wait and sound together, the audio rests.
const HELD_BACK={step:1500,end:4000},QUIET=8000,FADED=FADE*1000+60;
// The silent switch of an iPhone mutes a page, unless the page says that it plays something. That can stop music from
// another app, so it is said only while a sound is heard.
function createLoud(){
 const session=(navigator as Navigator&{audioSession?:{type:string}}).audioSession;let before:string|null=null,end=0;
 const calm=(ms:number)=>{clearTimeout(end);end=window.setTimeout(()=>{if(session&&before!==null)session.type=before;before=null;},ms);};
 return {calm,loud(ms:number){if(!session)return;before??=session.type;session.type='playback';calm(ms);}};
}
export function createTone(){
 const none=()=>{},{loud,calm}=createLoud();let audio:AudioContext|null=null,fade=none,asked=0,wanted=false,idle=0;
 const wake=()=>void audio?.resume().catch(none);
 const settle=()=>{clearTimeout(idle);if(!wanted)idle=window.setTimeout(()=>void audio?.suspend().catch(none),QUIET);};
 // Ends what is heard, and what the device still holds back.
 const hush=()=>{asked++;fade();fade=none;calm(FADED);};
 return Object.freeze({hush,
  // A browser lets a page sound only after a press, so this is called during one.
  ready(){try{audio??=new AudioContext();wake();settle();}catch{/* no sound here */}},
  // While a timer runs this is called each second. So audio that the device has stopped meanwhile, for example for a
  // call, is awake again before the end and not only asked for then.
  keep(on:boolean){wanted=on;settle();if(on&&audio&&audio.state!=='running')wake();},
  play(name:SoundName){
   const here=audio;if(!here)return;hush();settle();
   const mine=asked,since=performance.now(),longest=name==='step'?HELD_BACK.step:HELD_BACK.end;loud(longest);
   void here.resume().then(()=>{
    if(mine!==asked||performance.now()-since>longest)return;
    const {lasts,stop}=startSound(here,name);fade=stop;loud(lasts*1000+200);
   }).catch(none);
  },
  close(){hush();clearTimeout(idle);const old=audio;audio=null;setTimeout(()=>void old?.close().catch(none),FADED);}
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
