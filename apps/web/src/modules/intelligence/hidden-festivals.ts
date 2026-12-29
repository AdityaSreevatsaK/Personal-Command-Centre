import {decodeHiddenFestivals,festivalKey,HIDDEN_FESTIVALS_PATH,type HiddenFestivalsReply} from '../../../../../packages/shared-core/hidden-festivals';
import {noAnswer,ReadError} from '../../core/scoped-read';
import {featureTransport,object,readData,type FeatureSession} from '../workspace/feature-read';
import {createResilientRead,createStore,type Store} from '../workspace/resilient-read';
// loading: no answer yet. retrying: the first read failed and another follows. unavailable:
// this site has nowhere to save it. hidden and failed hold festival keys, not dated ids.
export type HiddenFestivalsView=Readonly<{state:'loading'|'retrying'|'failed'|'ready'|'unavailable';hidden:ReadonlySet<string>;failed:ReadonlyMap<string,string>}>;
export type HiddenFestivals=Store<HiddenFestivalsView>&Readonly<{load:()=>void;set:(id:string,hide:boolean)=>void}>;
export const nothingHidden:HiddenFestivalsView=Object.freeze({state:'unavailable',hidden:new Set<string>(),failed:new Map<string,string>()});
const WRITE_TIMEOUT=20000,MAX_CONFLICTS=3;
const REFUSED='Not saved. Try again.',UNREACHED='Not saved: the server could not be reached. Try again.',UNSURE='This may not be saved. Try again.';
// One per session, shared by the homepage and the Festivals page. A change shows at once and is
// saved behind it, one save at a time. Changes made meanwhile wait and go into the next save.
export function createHiddenFestivals(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch):HiddenFestivals{
 const current=()=>session.canAccess(instanceKey,'notes'),read=featureTransport(session,instanceKey,'notes',path=>path===HIDDEN_FESTIVALS_PATH,transport);
 const fetchSaved=async(signal:AbortSignal):Promise<HiddenFestivalsReply>=>{const reply=decodeHiddenFestivals(await readData(read,HIDDEN_FESTIVALS_PATH,signal));if(!reply||signal.aborted||!current())throw new ReadError('failed');return reply;};
 const reading=createResilientRead<HiddenFestivalsReply>(fetchSaved,current);
 // What the owner asked for and is not known to be saved, by festival.
 const wanted=new Map<string,boolean>(),failed=new Map<string,string>();let saving=false;
 // Wishes sent without a known outcome, with the revision that save named. Until the list has a later one, they may be stored.
 const unanswered=new Map<string,Readonly<{hide:boolean;revision:number}>>();
 const saved=()=>{const {data}=reading.getSnapshot();return data?.available?data:null;};
 function shown():Set<string>{const keys=new Set(saved()?.hidden);for(const [key,hide] of wanted)if(hide)keys.add(key);else keys.delete(key);return keys;}
 function derive():HiddenFestivalsView{
  const {data,pending,failure}=reading.getSnapshot();
  return Object.freeze({state:data?data.available?'ready':'unavailable':!failure?'loading':pending?'retrying':'failed',hidden:shown(),failed:new Map(failed)});
 }
 const store=createStore<HiddenFestivalsView>(derive()),publish=()=>store.set(derive());
 // Once a later list is here, what is still said about such a wish is either no longer true or certain.
 function settled(){
  const base=saved();if(!base)return;
  for(const [key,{hide,revision}] of unanswered)if((base.revision??0)>revision){
   unanswered.delete(key);if(!failed.has(key))continue;
   if(base.hidden.includes(key)===hide)failed.delete(key);else failed.set(key,REFUSED);
  }
 }
 reading.subscribe(()=>{settled();publish();});
 // A festival changed again since `sent` keeps its newer wish.
 function drop(sent:ReadonlyMap<string,boolean>,problem?:string){for(const [key,hide] of sent)if(wanted.get(key)===hide){wanted.delete(key);if(problem)failed.set(key,unanswered.has(key)?UNSURE:problem);}}
 async function send(revision:number|null,hidden:readonly string[]):Promise<number|'refused'|'unreached'|'changed'|'lost'>{
  let sent=false;
  try{
   const signal=AbortSignal.timeout(WRITE_TIMEOUT);
   if(!await session.verifyFeature(instanceKey,'notes',signal)||signal.aborted)return 'refused';
   const csrf=session.csrfFor(instanceKey);if(!csrf)return 'refused';
   sent=true;
   const r=await transport(HIDDEN_FESTIVALS_PATH,{method:revision===null?'POST':'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,'Idempotency-Key':crypto.randomUUID(),...(revision===null?{}:{'If-Match':'"'+revision+'"'})},body:JSON.stringify({hidden}),credentials:'same-origin',cache:'no-store',redirect:'error',signal});
   if(r.status===401||r.status===403)session.invalidate(instanceKey);
   if(r.status===412)return 'changed';if(r.status>=400&&r.status<500)return 'refused';
   const reply:unknown=r.ok?await r.json():null,next=object(reply)&&object(reply.data)?reply.data.revision:null;
   return next===(revision??0)+1?next:'lost';
  }catch(error){return sent?'lost':noAnswer(error)?'unreached':'refused';}
 }
 async function save(){
  if(saving)return;saving=true;
  for(let conflicts=0;wanted.size>0;){
   const base=saved(),sent=new Map(wanted);
   if(!base||!current()){drop(sent,REFUSED);break;}
   const hidden=[...shown()].sort();
   if(hidden.join()===base.hidden.join()){drop(sent);continue;}
   const result=await send(base.revision,hidden);
   if(typeof result==='number'){
    drop(sent);conflicts=0;
    // Another device may have saved, and been read here, while this answer was on its way.
    if(result>(saved()?.revision??0))reading.accept({available:true,revision:result,hidden});else publish();
    continue;
   }
   if(result==='refused'||result==='unreached'){drop(sent,result==='unreached'?UNREACHED:REFUSED);publish();continue;}
   // Another device saved first, or no answer came back: read what is stored. A refused revision
   // proves that nothing was written, so the change goes on top of the newer list. A save without
   // an answer is only looked for, never sent again by itself.
   const unsure=()=>{for(const [key,hide] of sent)unanswered.set(key,{hide,revision:base.revision??0});};
   if(result==='lost')unsure();
   try{
    const reply=await fetchSaved(AbortSignal.timeout(WRITE_TIMEOUT)),stored=new Set(reply.available?reply.hidden:[]);
    if(result==='lost'&&[...sent].some(([key,hide])=>stored.has(key)!==hide))drop(sent,UNSURE);
    else if(result==='changed'&&++conflicts>MAX_CONFLICTS)drop(sent,REFUSED);
    reading.accept(reply);
   }catch{unsure();drop(sent,UNSURE);publish();}
  }
  saving=false;publish();
 }
 return Object.freeze({getSnapshot:store.getSnapshot,subscribe:store.subscribe,load:reading.load,
  set(id:string,hide:boolean){
   const key=festivalKey(id);if(!saved()||!current()||shown().has(key)===hide)return;
   failed.delete(key);wanted.set(key,hide);publish();void save();
  }
 });
}
