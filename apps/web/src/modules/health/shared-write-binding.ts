import {date,metric,opaque} from '../../../../api/src/modules/health/domain';
import type {HealthAttempt,HealthResolution,HealthWriteBinding} from './guarded-write';
import type {HealthWriteStatus} from './client';

// Host must independently bind the current authenticated session and profile,
// invalidate on retirement, and recheck the current lifecycle after each await.
export type HealthHostBinding=Pick<HealthWriteBinding,'verify'|'csrf'|'invalidate'>;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const keys=(x:Record<string,unknown>,k:readonly string[])=>Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const attemptKeys=['profileId','day','metric','expected','key','digest'] as const;
function exactAttempt(x:unknown,a:HealthAttempt):boolean{
 return object(x)&&keys(x,attemptKeys)&&attemptKeys.every(k=>x[k]===a[k]);
}
function validAttempt(a:HealthAttempt,p:string):boolean{
 return a.profileId===p&&date(a.day)&&metric(a.metric)&&opaque(a.key)&&/^[a-f0-9]{64}$/.test(a.digest)&&(a.expected===null||(typeof a.expected==='number'&&Number.isSafeInteger(a.expected)&&a.expected>=1&&a.expected<Number.MAX_SAFE_INTEGER));
}
async function data(r:Response):Promise<unknown>{
 if(r.status!==200||r.headers.get('Cache-Control')!=='private, no-store'||r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body)throw Error('UNAVAILABLE');
 const rd=r.body.getReader(),chunks:Uint8Array[]=[];let n=0;
 try{for(;;){const x=await rd.read();if(x.done)break;n+=x.value.byteLength;if(n>4096){await rd.cancel();throw Error('UNAVAILABLE')}chunks.push(x.value)}}finally{rd.releaseLock()}
 const b=new Uint8Array(n);let offset=0;for(const c of chunks){b.set(c,offset);offset+=c.length}
 const x:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
 if(!object(x)||!keys(x,['ok','data'])||x.ok!==true)throw Error('UNAVAILABLE');return x.data;
}
const unresolved=():HealthResolution=>({kind:'unresolved'});
/** Transport for S01 allocated status and reconciliation routes. No local
 * persistence, mutation authority, automatic replay or inferred no-effect.
 * Server must independently verify the exact typed attempt and current scope.
 * Host verification is mandatory; absent mount remains read-only. */
export function createSharedHealthWriteBinding(profileId:string,host:HealthHostBinding,transport:typeof fetch=fetch):HealthWriteBinding{
 if(!opaque(profileId))throw Error('INVALID_INPUT');
 const path='/api/v1/health/'+profileId;
 async function fresh(s:AbortSignal,csrf:string|null):Promise<boolean>{
  return !!csrf&&!s.aborted&&await host.verify(profileId,s)===true&&!s.aborted&&host.csrf()===csrf;
 }
 async function request(suffix:string,signal:AbortSignal,csrf:string,body?:string):Promise<unknown>{
  const r=await transport(path+suffix,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,...(body===undefined?{}:{headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body})});
  if(r.status===401||r.status===403)host.invalidate();
  return data(r);
 }
 return {verify:(id,s)=>id===profileId?host.verify(id,s):Promise.resolve(false),csrf:()=>host.csrf(),invalidate:()=>host.invalidate(),
 async status(signal):Promise<HealthWriteStatus>{
  try{const csrf=host.csrf();if(!await fresh(signal,csrf))return 'unavailable';
   const x=await request('/write-status',signal,csrf!);
   if(!await fresh(signal,csrf)||!object(x)||!keys(x,['state']))return 'unavailable';
   return x.state==='ready'||x.state==='held'?x.state:'unavailable';
  }catch{return 'unavailable'}
 },
 async reconcile(attempt,signal):Promise<HealthResolution>{
  try{const csrf=host.csrf();
   if(attempt!==null&&(!keys(attempt,attemptKeys)||!validAttempt(attempt,profileId)))return unresolved();
   const a=attempt===null?null:Object.freeze({profileId:attempt.profileId,day:attempt.day,metric:attempt.metric,expected:attempt.expected,key:attempt.key,digest:attempt.digest});
   if(!await fresh(signal,csrf))return unresolved();
   const x=await request('/reconcile',signal,csrf!,JSON.stringify({attempt:a}));
   if(!await fresh(signal,csrf)||!object(x))return unresolved();
   if(a===null)return keys(x,['kind'])&&x.kind==='clear'?{kind:'clear'}:unresolved();
   // The mounted server currently supports positive receipt proof only.
   if(x.kind==='committed'&&keys(x,['kind','attempt','receipt'])&&exactAttempt(x.attempt,a)&&object(x.receipt)&&keys(x.receipt,['profileId','date','metric','revision'])&&x.receipt.profileId===a.profileId&&x.receipt.date===a.day&&x.receipt.metric===a.metric&&x.receipt.revision===(a.expected??0)+1){
    return {kind:'committed',attempt:a,receipt:{profileId:a.profileId,date:a.day,metric:a.metric,revision:(a.expected??0)+1}};
   }
   return unresolved();
  }catch{return unresolved()}
 }};
}
