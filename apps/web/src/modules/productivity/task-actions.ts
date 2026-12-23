import {createStore,type Store} from '../workspace/resilient-read';
import type {FeatureSession} from '../workspace/feature-read';
import type {Detail} from '../../../../api/src/modules/productivity/handler';
import type {ProductivityClient,ReceiptLookup} from './client';
import {createHomeProductivityClient} from './quick-add';
// Tick-off and undo on the homepage, through the planner's own guarded write.
export type TickTarget=Readonly<{id:string;title:string;revision:number}>;
// The task as it stands after a confirmed write, which is what an undo acts on.
export type TickResult=TickTarget&Readonly<{done:boolean}>;
// refused: nothing was sent. unconfirmed: it was sent and no receipt came back.
// `changed` rises whenever the saved list may differ, so views reread it.
export type TaskActionState=Readonly<{phase:'idle'|'saving'|'refused'|'unconfirmed'|'checking';changed:number;title:string;last:TickResult|null;unknown:boolean}>;
export type TaskActions=Store<TaskActionState>&Readonly<{tick:(target:TickTarget,done:boolean)=>void;check:()=>void;dismiss:()=>void}>;
export function createTaskActions(open:(onSend:()=>void)=>ProductivityClient,newKey:()=>string=()=>crypto.randomUUID()):TaskActions{
 const store=createStore<TaskActionState>({phase:'idle',changed:0,title:'',last:null,unknown:false});
 let sent=false,original:ReceiptLookup|null=null,attempted:TickResult|null=null;
 // The newest revision this page has written; an older copy is never sent again.
 const written=new Map<string,number>();
 const client=open(()=>{sent=true;}),set=(change:Partial<TaskActionState>)=>store.set({...store.getSnapshot(),...change});
 const confirmed=(result:TickResult)=>{written.set(result.id,result.revision);original=null;set({phase:'idle',changed:store.getSnapshot().changed+1,last:result,unknown:false});};
 async function tick({id,title,revision}:TickTarget,done:boolean){
  const {phase}=store.getSnapshot();if(phase!=='idle'&&phase!=='refused'||revision<(written.get(id)??0))return;
  sent=false;attempted={id,title,done,revision:revision+1};set({phase:'saving',title,last:null,unknown:false});
  try{
   const key=newKey();original={key,kind:'task',method:'PATCH',id,expectedRevision:revision+1};
   const receipt=await client.change({id,kind:'task',revision} as Detail,{op:done?'complete':'reopen'},{key,signal:new AbortController().signal});
   if(receipt?.kind!=='task'||receipt.id!==id||receipt.revision!==revision+1)throw Error('UNAVAILABLE');
   confirmed(attempted);
  }catch{set(sent?{phase:'unconfirmed',changed:store.getSnapshot().changed+1}:{phase:'refused'});}
 }
 async function check(){
  if(!original||!attempted||!client.reconcile||store.getSnapshot().phase!=='unconfirmed')return;
  set({phase:'checking'});
  try{await client.reconcile(original,AbortSignal.timeout(20000));confirmed(attempted);}
  // No receipt: say so and reread. Any further tick is checked against the revision just read.
  catch{original=null;set({phase:'idle',changed:store.getSnapshot().changed+1,unknown:true});}
 }
 return Object.freeze({getSnapshot:store.getSnapshot,subscribe:store.subscribe,tick:(target:TickTarget,done:boolean)=>{void tick(target,done);},check:()=>{void check();},dismiss:()=>set({last:null,unknown:false,...(store.getSnapshot().phase==='refused'?{phase:'idle' as const}:{})})});
}
export function createHomeTaskActions(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch):TaskActions{
 return createTaskActions(onSend=>createHomeProductivityClient(session,instanceKey,onSend,transport));
}
