import {medicalOperationPath} from '../../../../api/src/modules/health/api-contract';
import {opaque,revision} from '../../../../api/src/modules/health/domain';
import {decodeMedicalData,exact,medicalId,medicalKind,type MedicalData,type MedicalItem,type MedicalKind} from '../../../../api/src/modules/health/medical';
import type {MedicalList,MedicalReceipt,MedicalStatus} from '../../../../api/src/modules/health/medical';
type Gate=Readonly<{request(path:string,init:RequestInit):Promise<Response>;verify(signal:AbortSignal):Promise<boolean>;verifyAfter?(signal:AbortSignal):Promise<boolean>;csrf():string|null}>;
type Pending=Readonly<{kind:MedicalKind;key:string;id:string;revision:number}>;
export interface MedicalClient{
 list(kind:MedicalKind,cursor:string|null,signal:AbortSignal):Promise<MedicalList>;
 status(kind:MedicalKind,signal:AbortSignal):Promise<MedicalStatus>;
 save(kind:MedicalKind,data:MedicalData,prior:MedicalItem|null):Promise<MedicalReceipt>;
 remove(kind:MedicalKind,prior:MedicalItem):Promise<MedicalReceipt>;
 reconcile(kind:MedicalKind):Promise<MedicalStatus>;
}
const unavailable:MedicalStatus=Object.freeze({state:'unavailable',pending:null});
const validReceipt=(v:unknown):v is MedicalReceipt=>exact(v,['id','revision'])&&medicalId(v.id)&&revision(v.revision);
function status(v:unknown):MedicalStatus|null{
 if(!exact(v,['state','pending'])||!(v.state==='ready'||v.state==='held'||v.state==='unavailable')||!(v.pending===null||(exact(v.pending,['key','id','revision'])&&opaque(v.pending.key)&&medicalId(v.pending.id)&&revision(v.pending.revision)))||(v.state==='ready'&&v.pending!==null))return null;
 return v as MedicalStatus;
}
async function json(r:Response,signal:AbortSignal):Promise<unknown>{
 if(!r.ok||!r.body||signal.aborted)throw Error('UNAVAILABLE');const reader=r.body.getReader(),parts:Uint8Array[]=[];let n=0;
 const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
 try{for(;;){const x=await reader.read();if(signal.aborted)throw Error('UNAVAILABLE');if(x.done)break;n+=x.value.byteLength;if(n>65536){cancel();throw Error('UNAVAILABLE');}parts.push(x.value);}}finally{signal.removeEventListener('abort',cancel);reader.releaseLock();}
 const b=new Uint8Array(n);let at=0;for(const p of parts){b.set(p,at);at+=p.length;}const v:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b));
 if(!exact(v,['ok','data'])||v.ok!==true)throw Error('UNAVAILABLE');return v.data;
}
export function createMedicalClient(profileId:string,gate:Gate):MedicalClient{
 if(!opaque(profileId))throw Error('UNAVAILABLE');
 let held=false,busy=false,pending:Pending|null=null;

 async function request(k:MedicalKind,tail:string,method:string,signal:AbortSignal,body?:unknown,extra:Record<string,string>={}){
  if(signal.aborted||!await gate.verify(signal))throw Error('UNAVAILABLE');
  const csrf=method==='GET'?null:gate.csrf();if(method!=='GET'&&!csrf)throw Error('UNAVAILABLE');
  const r=await gate.request(medicalOperationPath(profileId,k,tail,method),{method,signal,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{...extra,...(csrf?{'X-CSRF-Token':csrf}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const v=await json(r,signal);if(signal.aborted||!await (gate.verifyAfter??gate.verify)(signal))throw Error('UNAVAILABLE');return v;
 }
 async function rawStatus(k:MedicalKind,signal:AbortSignal){const s=status(await request(k,'/write-status','GET',signal));if(!s)throw Error('UNAVAILABLE');return s;}
 async function list(k:MedicalKind,cursor:string|null,signal:AbortSignal):Promise<MedicalList>{
  if(cursor!==null&&!medicalId(cursor))throw Error('UNAVAILABLE');
  const v=await request(k,'?limit=10'+(cursor===null?'':'&cursor='+encodeURIComponent(cursor)),'GET',signal);
  if(!exact(v,['profileId','kind','items','nextCursor'])||v.profileId!==profileId||v.kind!==k||!Array.isArray(v.items)||v.items.length>10||!(v.nextCursor===null||medicalId(v.nextCursor)))throw Error('UNAVAILABLE');
  const items:MedicalItem[]=[];let last=cursor??'';for(const x of v.items){if(!exact(x,['id','revision','data'])||!medicalId(x.id)||x.id<=last||!revision(x.revision))throw Error('UNAVAILABLE');const data=decodeMedicalData(k,x.data);if(!data)throw Error('UNAVAILABLE');last=x.id;items.push(Object.freeze({id:x.id,revision:x.revision,data}));}
  if(v.nextCursor!==null&&(items.length!==10||v.nextCursor!==last))throw Error('UNAVAILABLE');
  return Object.freeze({profileId,kind:k,items:Object.freeze(items),nextCursor:v.nextCursor});
 }
 async function mutate(k:MedicalKind,data:MedicalData|null,prior:MedicalItem|null):Promise<MedicalReceipt>{
  if(busy||held||(!prior&&data===null)||(prior&&(!medicalId(prior.id)||!revision(prior.revision)||prior.revision>=Number.MAX_SAFE_INTEGER-1)))throw Error('WRITE_HELD');
  const next=data===null?null:decodeMedicalData(k,data);if(data!==null&&!next)throw Error('INVALID_INPUT');
  busy=true;const signal=AbortSignal.timeout(15000);
  try{
   if((await rawStatus(k,signal)).state!=='ready')throw Error('WRITE_HELD');held=true;
   let id:string,allocationId:string|null=null;
   if(prior)id=prior.id;else{const a=await request(k,'/create-target','POST',signal,{});if(!exact(a,['id','allocationId','expiresAtMs'])||!medicalId(a.id)||!opaque(a.allocationId)||!revision(a.expiresAtMs)||a.expiresAtMs<=Date.now())throw Error('UNAVAILABLE');id=a.id;allocationId=a.allocationId;}
   const key=crypto.randomUUID(),expected=(prior?.revision??0)+1;pending=Object.freeze({kind:k,key,id,revision:expected});
   const v=await request(k,prior?'/'+id:'',prior?(next===null?'DELETE':'PATCH'):'POST',signal,prior?(next===null?undefined:{data:next}):{id,allocationId,data:next},{'Idempotency-Key':key,...(prior?{'If-Match':'"'+prior.revision+'"'}:{'If-None-Match':'*'})});
   if(!validReceipt(v)||v.id!==id||v.revision!==expected)throw Error('UNAVAILABLE');pending=null;
   // Exact terminal receipt permits reporting success; fresh admission is a
   // separate gate for the next write. Do not replay a lost response.
   try{held=(await rawStatus(k,signal)).state!=='ready'}catch{held=true}return v;
  }catch{held=true;throw Error('WRITE_HELD')}finally{busy=false}
 }
 const client:MedicalClient={list,async status(k,signal){try{const s=await rawStatus(k,signal),p=pending;return busy||held?{state:'held',pending:p&&p.kind===k?{key:p.key,id:p.id,revision:p.revision}:s.pending}:s;}catch{return unavailable}},
  save:(k,data,prior)=>mutate(k,data,prior),remove:(k,prior)=>mutate(k,null,prior),
  async reconcile(k){if(busy||pending&&pending.kind!==k)return {state:'held',pending:null};busy=true;const signal=AbortSignal.timeout(15000);try{
   const s=await rawStatus(k,signal),p=pending??(s.pending?{...s.pending,kind:k}:null);
   if(p){const v=await request(k,'/reconcile','POST',signal,{key:p.key});if(!exact(v,['key','receipt'])||v.key!==p.key||!validReceipt(v.receipt)||v.receipt.id!==p.id||v.receipt.revision!==p.revision)throw Error('UNAVAILABLE');pending=null;}
   const current=await rawStatus(k,signal);held=current.state!=='ready';return current;
  }catch{held=true;return {state:'held',pending:null}}finally{busy=false}}
 };return Object.freeze(client);
}
