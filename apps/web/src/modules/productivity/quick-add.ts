import {createScopedProductivityWrite,WriteRefused} from '../../core/scoped-write';
import {featureTransport,type FeatureSession} from '../workspace/feature-read';
import {createStore,type Store} from '../workspace/resilient-read';
import {createProductivityClient,type FormData,type ProductivityClient,type ReceiptLookup} from './client';
import {plannerDue,plannerToday} from './planner-fields';
import {quickCaptureCommand} from './quick-capture';
import {createAddKeys,lookUpSave} from './save-lookup';
import {steadyNow} from '../../core/settle-write';
export type QuickAddDue='none'|'today'|'tomorrow'|'pick';
// The planner's own title rule, plus an IST day that has not already passed. A picked day may have a time.
// `chosen` is when the day was chosen, so that "tomorrow" does not move on at midnight.
export function quickAddCommand(title:unknown,choice:QuickAddDue,picked:string,now:number,time:string|null=null,chosen=now):FormData|null{
 const command=quickCaptureCommand(title);if(!command||choice==='none')return command;
 const today=plannerToday(now),next=plannerToday(chosen+86400000),date=choice==='today'?today:choice==='tomorrow'?next<today?today:next:picked;
 const due=date<today?null:plannerDue(date,choice==='pick'?time:null);return due===null?null:{...command,due};
}
// refused: nothing was saved. unconfirmed: it was sent and no receipt came back, so
// only a receipt check may follow. checked: such a check has answered. The page never sends the task a second time by itself.
export type QuickAddState=Readonly<{phase:'idle'|'saving'|'refused'|'unconfirmed'|'checking';saved:number;last:FormData|null;checked:boolean;
 // Refused only because the server could not be reached.
 unreached?:boolean;
 // Refused because the planner holds as many tasks as it can.
 full?:boolean}>;
export type QuickAdd=Store<QuickAddState>&Readonly<{submit:(form:FormData)=>void;check:()=>void}>;
export function createQuickAdd(open:(onSend:()=>void)=>ProductivityClient,newKey:()=>string=()=>crypto.randomUUID()):QuickAdd{
 const store=createStore<QuickAddState>({phase:'idle',saved:0,last:null,checked:false});let sent=false,original:ReceiptLookup|null=null,lostAt=0;const keys=createAddKeys(newKey);
 const client=open(()=>{sent=true;}),set=(change:Partial<QuickAddState>)=>store.set({...store.getSnapshot(),...change});
 const saved=()=>{original=null;keys.saved();set({phase:'idle',saved:store.getSnapshot().saved+1});};
 async function submit(form:FormData){
  const {phase}=store.getSnapshot();if(phase!=='idle'&&phase!=='refused')return;
  sent=false;set({phase:'saving',last:form,checked:false});
  try{
   const key=keys.keyFor(form);original={key,kind:'task',method:'POST',id:null,expectedRevision:1};
   const receipt=await client.create('task',form,{key,signal:new AbortController().signal});
   if(receipt?.kind!=='task'||receipt.revision!==1||typeof receipt.id!=='string'||!receipt.id)throw Error('UNAVAILABLE');
   saved();
  }catch(error){const refused=error instanceof WriteRefused;lostAt=steadyNow();set({phase:sent&&!refused?'unconfirmed':'refused',unreached:refused&&error.reason==='unreached',full:refused&&error.reason==='full'});}
 }
 async function check(){
  const {phase,last}=store.getSnapshot();if(!original||!last||phase!=='unconfirmed')return;
  set({phase:'checking'});
  const found=await lookUpSave(client,original,lostAt,AbortSignal.timeout(60000));
  if(found.state==='saved')saved();
  else if(found.state==='not-saved'){keys.notSaved(original.key,last,found.reserved);original=null;set({phase:'refused',checked:true,unreached:false,full:false});}
  else set({phase:'unconfirmed',checked:true});
 }
 return Object.freeze({getSnapshot:store.getSnapshot,subscribe:store.subscribe,submit:(form:FormData)=>{void submit(form);},check:()=>{void check();}});
}
// The planner's client and scoped transports. The server decides admission with each save.
// Nothing is requested until the owner makes a change. `reads` admits further planner reads.
export function createHomeProductivityClient(session:FeatureSession,instanceKey:string,onSend:()=>void,transport:typeof fetch=fetch,reads:(path:string)=>boolean=()=>false):ProductivityClient{
 const read=featureTransport(session,instanceKey,'productivity',reads,transport);
 const csrf=()=>session.canAccess(instanceKey,'productivity')?session.csrfFor(instanceKey):null;
 const write=createScopedProductivityWrite({verify:signal=>session.verifyFeature(instanceKey,'productivity',signal),csrf,invalidate:()=>session.invalidate(instanceKey)},(input,init)=>{onSend();return transport(input,init);});
 return createProductivityClient(()=>csrf()??'',(input,init)=>init?.method==='GET'?read(input,init):write(input,init),()=>csrf()??'');
}
export function createHomeQuickAdd(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch):QuickAdd{
 return createQuickAdd(onSend=>createHomeProductivityClient(session,instanceKey,onSend,transport));
}
