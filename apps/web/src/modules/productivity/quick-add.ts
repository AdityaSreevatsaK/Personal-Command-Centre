import {controllerPath} from '../../../../../packages/shared-core/controller-routes';
import {createScopedProductivityWrite} from '../../core/scoped-write';
import {featureTransport,readData,type FeatureSession} from '../workspace/feature-read';
import {createStore,type Store} from '../workspace/resilient-read';
import {createProductivityClient,createProductivityDispatch,decodeProductivityWriteStatus,type FormData,type ProductivityClient,type ReceiptLookup} from './client';
import {plannerDue,plannerToday} from './planner-fields';
import {quickCaptureCommand} from './quick-capture';
export type QuickAddDue='none'|'today'|'tomorrow'|'pick';
// The planner's own title rule, plus an IST day that has not already passed. A picked day may have a time.
export function quickAddCommand(title:unknown,choice:QuickAddDue,picked:string,now:number,time:string|null=null):FormData|null{
 const command=quickCaptureCommand(title);if(!command||choice==='none')return command;
 const today=plannerToday(now),date=choice==='today'?today:choice==='tomorrow'?plannerToday(now+86400000):picked;
 const due=date<today?null:plannerDue(date,choice==='pick'?time:null);return due===null?null:{...command,due};
}
// refused: nothing was sent. unconfirmed: it was sent and no receipt came back, so
// only a receipt check may follow. The task is never sent a second time.
export type QuickAddState=Readonly<{phase:'idle'|'saving'|'refused'|'unconfirmed'|'checking';saved:number;last:FormData|null;checked:boolean}>;
export type QuickAdd=Store<QuickAddState>&Readonly<{submit:(form:FormData)=>void;check:()=>void}>;
export function createQuickAdd(open:(onSend:()=>void)=>ProductivityClient,newKey:()=>string=()=>crypto.randomUUID()):QuickAdd{
 const store=createStore<QuickAddState>({phase:'idle',saved:0,last:null,checked:false});let sent=false,original:ReceiptLookup|null=null;
 const client=open(()=>{sent=true;}),set=(change:Partial<QuickAddState>)=>store.set({...store.getSnapshot(),...change});
 const saved=()=>{original=null;set({phase:'idle',saved:store.getSnapshot().saved+1});};
 async function submit(form:FormData){
  const {phase}=store.getSnapshot();if(phase!=='idle'&&phase!=='refused')return;
  sent=false;set({phase:'saving',last:form,checked:false});
  try{
   const key=newKey();original={key,kind:'task',method:'POST',id:null,expectedRevision:1};
   const receipt=await client.create('task',form,{key,signal:new AbortController().signal});
   if(receipt?.kind!=='task'||receipt.revision!==1||typeof receipt.id!=='string'||!receipt.id)throw Error('UNAVAILABLE');
   saved();
  }catch{set({phase:sent?'unconfirmed':'refused'});}
 }
 async function check(){
  if(!original||!client.reconcile||store.getSnapshot().phase!=='unconfirmed')return;
  set({phase:'checking'});
  try{await client.reconcile(original,AbortSignal.timeout(20000));saved();}catch{set({phase:'unconfirmed',checked:true});}
 }
 return Object.freeze({getSnapshot:store.getSnapshot,subscribe:store.subscribe,submit:(form:FormData)=>{void submit(form);},check:()=>{void check();}});
}
// The planner's client, scoped transports and per-write admission check, unchanged.
// Nothing is requested until the owner makes a change. `reads` admits further planner reads.
export function createHomeProductivityClient(session:FeatureSession,instanceKey:string,onSend:()=>void,transport:typeof fetch=fetch,reads:(path:string)=>boolean=()=>false):ProductivityClient{
 const path=controllerPath('getProductivityWriteStatus'),read=featureTransport(session,instanceKey,'productivity',p=>p===path||reads(p),transport);
 const csrf=()=>session.canAccess(instanceKey,'productivity')?session.csrfFor(instanceKey):null,gate=Object.freeze({enabled:true,migration:false});
 const write=createScopedProductivityWrite({verify:signal=>session.verifyFeature(instanceKey,'productivity',signal),csrf,invalidate:()=>session.invalidate(instanceKey)},(input,init)=>{onSend();return transport(input,init);});
 const check=async(signal:AbortSignal)=>{try{return decodeProductivityWriteStatus(await readData(read,path,signal));}catch{return null;}};
 return createProductivityClient(()=>csrf()??'',createProductivityDispatch({read,write,check,current:()=>gate,deny(){},loseMigration(){}}),()=>csrf()??'');
}
export function createHomeQuickAdd(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch):QuickAdd{
 return createQuickAdd(onSend=>createHomeProductivityClient(session,instanceKey,onSend,transport));
}
