// The pictures of exercises in the browser. They live in memory only, until the page is left or the
// session ends: never in storage, a cache or an address that anyone could open again.
import {decodePictures} from '../../../../api/src/modules/health/workout-pictures';
import {exact} from '../../../../api/src/modules/health/wellness';
import {revision} from '../../../../api/src/modules/health/domain';
import type {PictureStamp,WaitingPictures,WorkoutCommand} from '../../../../api/src/modules/health/workouts';
import {ReadError} from '../../core/scoped-read';
import {createStore,type Store} from '../workspace/resilient-read';
import type {Answer} from './workout-keeper';
// `src` is a data: address, because the page's Content-Security-Policy allows those and not blob: ones.
export type PictureFrame=Readonly<{src:string;width:number;height:number;alt:string;animated:boolean}>;
export type ExercisePictures=Readonly<{phase:'none'|'loading'|'failed'}>|Readonly<{phase:'ready';frames:readonly PictureFrame[]}>;
export type PicturesClient=Store<number>&Readonly<{
 // Never starts a read. `loading` also stands for pictures that nobody opened yet.
 of(profileId:string,exerciseId:string):ExercisePictures;
 // Reads them once. After a failure it tries again.
 open(profileId:string,exerciseId:string):void;
 // Forgets every picture and stops what is being read.
 release():void;
}>;
type Port=Readonly<{
 read(profileId:string,exerciseId:string,signal:AbortSignal):Promise<unknown>;
 put(command:WorkoutCommand,key:string):Promise<Answer>;
 check(key:string):Promise<boolean|null>;
 active():boolean;
}>;
type Listed=Readonly<{pictures?:readonly PictureStamp[];waitingPictures?:readonly WaitingPictures[]}>;
type Held={readonly profileId:string;readonly exerciseId:string;view:ExercisePictures;revision:number;reading:boolean};
const NONE:ExercisePictures={phase:'none'},LOADING:ExercisePictures={phase:'loading'},FAILED:ExercisePictures={phase:'failed'};
const AT_ONCE=2;
function decode(v:unknown,profileId:string,exerciseId:string):Readonly<{revision:number;frames:readonly PictureFrame[]}>{
 const found=exact(v,['profileId','exerciseId','revision','frames'])&&v.profileId===profileId&&v.exerciseId===exerciseId&&revision(v.revision)?decodePictures({frames:v.frames}):null;
 if(!found)throw Error('UNAVAILABLE');
 return {revision:(v as {revision:number}).revision,frames:found.frames.map(({data,...about})=>Object.freeze({src:'data:image/webp;base64,'+data,...about}))};
}
// `learn` takes the lists of a read of the page data. It also stores the pictures that wait, in the
// background: nothing waits for that, and whatever is cut off is taken up after the next read.
export function createPictures({read,put,check,active}:Port):Readonly<{client:PicturesClient;learn(profileId:string,listed:Listed):void}>{
 const store=createStore(0),known=new Map<string,Map<string,number>>(),held=new Map<string,Held>(),queue:Held[]=[];let running=0,stop=new AbortController();
 const nameOf=(profileId:string,exerciseId:string)=>profileId+' '+exerciseId,changed=()=>store.set(store.getSnapshot()+1);
 async function readOne(item:Held){
  const {profileId,exerciseId}=item,name=nameOf(profileId,exerciseId),current=()=>held.get(name)===item,newest=()=>known.get(profileId)?.get(exerciseId)??0,before=newest();
  try{
   const found=decode(await read(profileId,exerciseId,stop.signal),profileId,exerciseId);
   if(current()){item.revision=found.revision;item.view={phase:'ready',frames:found.frames};}
  }catch(error){
   // They were removed meanwhile. A newer version that cannot be read leaves the one on the screen.
   if(current()&&error instanceof ReadError&&error.missing){held.delete(name);known.get(profileId)?.delete(exerciseId);}
   else if(item.view.phase!=='ready')item.view=FAILED;
  }
  item.reading=false;
  // Newer ones were stored during this read. Only news of that time counts, so that it cannot go round.
  if(current()&&item.view.phase==='ready'&&newest()>Math.max(before,item.revision))start(profileId,exerciseId);
 }
 function pump(){
  while(running<AT_ONCE&&queue.length){running++;void readOne(queue.shift()!).then(()=>{running--;changed();pump();});}
 }
 function start(profileId:string,exerciseId:string){
  const name=nameOf(profileId,exerciseId),old=held.get(name),item:Held=old??{profileId,exerciseId,view:LOADING,revision:0,reading:false};
  if(item.view.phase==='failed')item.view=LOADING;
  item.reading=true;held.set(name,item);queue.push(item);changed();pump();
 }
 const refresh=(profileId:string,exerciseId:string,now:number)=>{const item=held.get(nameOf(profileId,exerciseId));if(item?.view.phase==='ready'&&!item.reading&&item.revision!==now)start(profileId,exerciseId);};
 const stored=new Map<string,number>(),refused=new Set<string>(),storing=new Set<string>();
 async function take(profileId:string,waiting:readonly WaitingPictures[]){
  if(storing.has(profileId))return;
  const left=waiting.filter(({id})=>!stored.has(id)&&!refused.has(id));let on=true;
  const next=async()=>{
   for(let x=left.shift();x&&on&&active();x=left.shift()){
    const {id,exerciseId}=x,expected=known.get(profileId)?.get(exerciseId)??0,key=crypto.randomUUID();
    let answer=await put({command:'take-waiting-pictures',profileId,id,exerciseId,expected},key);
    // A lost reply is asked about by its key. It is never sent again here.
    if(answer==='unknown'&&await check(key))answer='saved';
    if(answer==='saved'){stored.set(id,expected+1);known.get(profileId)?.set(exerciseId,expected+1);changed();refresh(profileId,exerciseId,expected+1);}
    // Too many, or a file that is wrong, stays so. Anything else is right again after the next read.
    else if(typeof answer==='object'){if([400,409].includes(answer.refused))refused.add(id);}
    else on=false;
   }
  };
  storing.add(profileId);
  try{await Promise.all(Array.from({length:AT_ONCE},next));}finally{storing.delete(profileId);}
 }
 function learn(profileId:string,{pictures=[],waitingPictures=[]}:Listed){
  const list=new Map(pictures.map(({exerciseId,revision:at})=>[exerciseId,at]));
  // A read that began before these were stored still lists them as waiting.
  for(const {id,exerciseId} of waitingPictures){const at=stored.get(id);if(at)list.set(exerciseId,Math.max(at,list.get(exerciseId)??0));}
  known.set(profileId,list);
  for(const [name,item] of held)if(item.profileId===profileId&&!list.has(item.exerciseId))held.delete(name);
  changed();for(const [exerciseId,at] of list)refresh(profileId,exerciseId,at);
  void take(profileId,waitingPictures);
 }
 return Object.freeze({learn,client:Object.freeze({getSnapshot:store.getSnapshot,subscribe:store.subscribe,
  of:(profileId:string,exerciseId:string)=>known.get(profileId)?.has(exerciseId)?held.get(nameOf(profileId,exerciseId))?.view??LOADING:NONE,
  open(profileId:string,exerciseId:string){
   const item=held.get(nameOf(profileId,exerciseId));
   if(active()&&known.get(profileId)?.has(exerciseId)&&!item?.reading&&item?.view.phase!=='ready')start(profileId,exerciseId);
  },
  release(){stop.abort();stop=new AbortController();queue.length=0;held.clear();changed();}
 })});
}
