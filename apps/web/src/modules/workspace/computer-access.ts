import {ACCESS_CANCEL_PATH,ACCESS_CREATE_PATH,ACCESS_DISMISS_PATH,ACCESS_PATH,decodeAccess,decodeAccessLink,type AccessLink,type AccessReply} from '../../../../../packages/shared-core/computer-access';
import {createScopedReadTransport} from '../../core/scoped-read';
import {object,readData} from './feature-read';
import {createStore,type Store} from './resilient-read';
import type {SessionClient} from './session-client';
// `link` is shown until it is put away or the page is left; it cannot be read again.
export type AccessView=Readonly<{reply:AccessReply|null;failed:boolean;busy:boolean;link:(AccessLink&Readonly<{name:string}>)|null;notice:string}>;
export type ComputerAccess=Store<AccessView>&Readonly<{load:(always?:boolean)=>Promise<void>;create:(name:string)=>Promise<boolean>;cancel:(id:string)=>Promise<void>;dismiss:(id:string)=>Promise<void>;putAway:()=>void}>;
type AccessSession=Pick<SessionClient,'verifyCurrent'|'invalidate'|'csrfFor'|'current'>;
const TIMEOUT_MS=20000,FRESH_MS=60000;
const UNSURE='No answer came back, so it is not clear whether that worked. Look at the list below before you try again.';
// Owner only: one per session, and never made for a remembered computer.
export function createComputerAccess(session:AccessSession,instanceKey:string,transport:typeof fetch=fetch,clock:()=>number=Date.now,origin:()=>string=()=>window.location.origin):ComputerAccess{
 const store=createStore<AccessView>(Object.freeze({reply:null,failed:false,busy:false,link:null,notice:''}));
 const set=(change:Partial<AccessView>)=>store.set(Object.freeze({...store.getSnapshot(),...change}));
 const read=createScopedReadTransport({verify:signal=>session.verifyCurrent(instanceKey,signal),invalidate:()=>session.invalidate(instanceKey)},path=>path===ACCESS_PATH,transport);
 let readAt:number|null=null,reading:Promise<void>|null=null;
 async function fetchList(){
  try{const reply=decodeAccess(await readData(read,ACCESS_PATH,AbortSignal.timeout(TIMEOUT_MS)));if(!reply||!session.current(instanceKey))throw Error('UNAVAILABLE');readAt=clock();set({reply,failed:false});}
  catch{set({failed:true});}
 }
 function load(always=false):Promise<void>{
  if(reading)return reading;
  if(!always&&readAt!==null&&clock()-readAt<FRESH_MS)return Promise.resolve();
  const pending=fetchList().finally(()=>{reading=null;});reading=pending;return pending;
 }
 // Never sent twice: without an answer the list says what happened.
 async function send(path:string,body:object):Promise<Readonly<{data:unknown}>|Readonly<{refused:string}>|'unsure'>{
  let sent=false;
  try{
   const signal=AbortSignal.timeout(TIMEOUT_MS),csrf=await session.verifyCurrent(instanceKey,signal)?session.csrfFor(instanceKey):null;
   if(!csrf||signal.aborted)return {refused:'UNAUTHENTICATED'};
   sent=true;
   const r=await transport(path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body),credentials:'same-origin',cache:'no-store',redirect:'error',signal}),reply:unknown=await r.json();
   if(r.status===401)session.invalidate(instanceKey);
   if(r.ok&&object(reply)&&reply.ok===true)return {data:reply.data};
   const code=object(reply)&&object(reply.error)?reply.error.code:null;
   return r.status<500&&typeof code==='string'?{refused:code}:'unsure';
  }catch{return sent?'unsure':{refused:'UNAUTHENTICATED'};}
 }
 async function change<T>(work:()=>Promise<T>):Promise<T|null>{
  if(store.getSnapshot().busy)return null;
  set({busy:true,notice:''});try{return await work();}finally{await load(true);set({busy:false});}
 }
 // The link still on the screen is put away together with its computer.
 const linkWithout=(id:string)=>{const {reply,link}=store.getSnapshot(),target=reply?.available?reply.computers.find(computer=>computer.id===id):undefined;return link?.expiresAtMs===target?.expiresAtMs?null:link;};
 return Object.freeze({getSnapshot:store.getSnapshot,subscribe:store.subscribe,load,
  create:async(name:string)=>await change(async()=>{
   const answer=await send(ACCESS_CREATE_PATH,{name});
   if(answer==='unsure'){set({notice:UNSURE});return false;}
   if('data' in answer){const made=decodeAccessLink(answer.data,origin());set(made?{link:{...made,name}}:{notice:UNSURE});return made!==null;}
   // The list, read again next, says that a new sign-in is needed.
   set({notice:answer.refused==='STEP_UP_REQUIRED'?'':answer.refused==='CONFLICT'?'Five computers is the most there can be. Cancel one first.':answer.refused==='INVALID_INPUT'?'Use a name of up to 40 letters.':'The link was not made. Try again.'});return false;
  })===true,
  cancel:async(id:string)=>{await change(async()=>{
   const answer=await send(ACCESS_CANCEL_PATH,{id});
   set(answer==='unsure'?{notice:UNSURE}:'data' in answer?{link:linkWithout(id),notice:'Access cancelled.'}:{notice:'That was not cancelled. Try again.'});
  });},
  dismiss:async(id:string)=>{await change(async()=>{
   const answer=await send(ACCESS_DISMISS_PATH,{id});
   set(answer==='unsure'?{notice:UNSURE}:'data' in answer?{link:linkWithout(id),notice:'Removed from the list.'}:{notice:answer.refused==='CONFLICT'?'That computer can still be used, so it stays in the list.':'That was not removed. Try again.'});
  });},
  putAway:()=>set({link:null})
 });
}
