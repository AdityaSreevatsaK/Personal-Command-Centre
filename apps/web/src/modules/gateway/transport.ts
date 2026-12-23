import type {GatewayMutation} from './directory-controller';
import type {Failure} from '../../../../api/src/modules/gateway/domain';
import {projectDirectory,type ViewScope} from '../../../../api/src/modules/gateway/view-acceptance';
import type {GatewayRead,GatewayReply} from '../../../../api/src/modules/gateway/storage';
import {boundedJson} from '../workspace/session-client';
import {controllerPath} from '../../../../../packages/shared-core/controller-routes';
import {ICON_PATH,type IconChange} from '../../../../../packages/shared-core/link-icons';
import type {IconReply} from './link-icons';

// Candidate wire contract for S01 route registration; no production mount here.
// The scope comes from a verified host binding, NOT the browser's local instance key.
export interface GatewayBrowserBinding {
 currentScope():ViewScope|null;
 subscribeScope(listener:()=>void):()=>void;
 verifyCurrent(scope:ViewScope,signal:AbortSignal):Promise<boolean>;
 csrfFor(scope:ViewScope):string|null;
 invalidate(scope:ViewScope):void;
}
const MAX_WIRE=2*1024*1024; // complete bounded snapshot + per-row scope metadata
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const same=(a:ViewScope,b:ViewScope|null)=>!!b&&a.ownerId===b.ownerId&&a.viewKey===b.viewKey&&a.authorityEpoch===b.authorityEpoch&&b.visibility==='approved';
const failures:readonly Failure[]=['INVALID_INPUT','FORBIDDEN','NOT_FOUND','CONFLICT','PRECONDITION_REQUIRED','PRECONDITION_FAILED','RATE_LIMITED'];
function object(x:unknown):x is Record<string,unknown>{return !!x&&typeof x==='object'&&!Array.isArray(x);}
function exact(x:Record<string,unknown>,keys:readonly string[]){return Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));}
export function readReply(scope:ViewScope,value:unknown):GatewayRead|null{
 if(!object(value)||(!exact(value,['scope','projection','writeAdmission'])&&!(exact(value,['scope','projection','writeAdmission','importReady','rollbackKey'])&&value.importReady===true&&(value.rollbackKey===null||opaque(value.rollbackKey))))||!object(value.scope)||!same(scope,value.scope as ViewScope)||(value.writeAdmission!=='clear'&&value.writeAdmission!=='blocked')||!projectDirectory(scope,value.projection))return null;
 if(!exact(value.scope,['ownerId','viewKey','authorityEpoch','visibility']))return null;
 return {scope:Object.freeze({...scope}),projection:value.projection,writeAdmission:value.writeAdmission,...(value.importReady===true?{importReady:true as const,rollbackKey:value.rollbackKey as string|null}:{})};
}
function attemptReply(scope:ViewScope,key:string,value:unknown):GatewayReply|null{
 if(!object(value)||value.attemptKey!==key)return null;
 if(value.outcome==='unresolved')return exact(value,['attemptKey','outcome'])?{attemptKey:key,outcome:'unresolved'}:null;
 if(value.outcome!=='committed'&&value.outcome!=='not-applied')return null;
 if(!exact(value,['attemptKey','outcome','snapshot'])&&!(value.outcome==='not-applied'&&exact(value,['attemptKey','outcome','snapshot','code'])&&failures.includes(value.code as Failure)))return null;
 const snapshot=readReply(scope,value.snapshot);if(!snapshot)return null;
 return {attemptKey:key,outcome:value.outcome,snapshot,...(value.code?{code:value.code as Failure}:{})};
}
function commandRequest(command:Readonly<GatewayMutation>){
 if(command.kind==='importPortable')return {path:'/api/v1/launcher/import',method:'POST',revision:null,body:{expected:command.expected,portable:command.portable}};
 if(command.kind==='rollbackImport')return {path:'/api/v1/launcher/import/rollback',method:'POST',revision:null,body:{originalKey:command.originalKey}};
 const category=command.kind.endsWith('Category'),create=command.kind.startsWith('create'),remove=command.kind.startsWith('delete');
 let path='/api/v1/launcher/'+(category?'categories':'links');let revision:number|null=null;
 if(!create){if(!('id' in command)||!opaque(command.id)||!Number.isSafeInteger(command.revision)||command.revision<1)throw Error('UNAVAILABLE');path+='/'+command.id;revision=command.revision;}
 let body:Record<string,unknown>|undefined;
 if(!remove){if(!('label' in command)||!('order' in command))throw Error('UNAVAILABLE');body={label:command.label,order:command.order};if(!category){if(!('categoryId' in command)||!('url' in command))throw Error('UNAVAILABLE');body={...body,categoryId:command.categoryId,url:command.url};}}
 if(!['createCategory','editCategory','deleteCategory','createLink','editLink','deleteLink'].includes(command.kind))throw Error('UNAVAILABLE');
 return {path,method:create?'POST':remove?'DELETE':'PATCH',revision,body};
}
export function createGatewayTransport(binding:GatewayBrowserBinding,transport:typeof fetch=fetch){
 async function call(path:string,init:RequestInit,scope:ViewScope,signal:AbortSignal):Promise<unknown>{
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(15000)]);
  const current=()=>!deadline.aborted&&same(scope,binding.currentScope());
  if(!current()||!await binding.verifyCurrent(scope,deadline)||!current())throw Error('UNAVAILABLE');
  const headers=new Headers(init.headers);
  if(init.method!=='GET'){const csrf=binding.csrfFor(scope);if(!csrf||!current())throw Error('UNAVAILABLE');headers.set('X-CSRF-Token',csrf);}
  const r=await transport(path,{...init,headers,credentials:'same-origin',cache:'no-store',redirect:'error',signal:deadline});
  if(!current())throw Error('UNAVAILABLE');
  if(r.status===401||r.status===403){binding.invalidate(scope);throw Error('UNAVAILABLE');}
  if(!r.ok)throw Error('UNAVAILABLE');const result=await boundedJson(r,MAX_WIRE);
  if(!object(result)||!exact(result,['ok','data'])||result.ok!==true||!current()||!await binding.verifyCurrent(scope,deadline)||!current())throw Error('UNAVAILABLE');
  return result.data;
 }
 const scopeFor=()=>{const s=binding.currentScope();if(!s||!projectDirectory(s,{scope:s,complete:true,categories:[],links:[]}))throw Error('UNAVAILABLE');return Object.freeze({...s});};
 async function read(signal:AbortSignal):Promise<GatewayRead>{const scope=scopeFor(),r=readReply(scope,await call(controllerPath('getApplicationDirectory'),{method:'GET'},scope,signal));if(!r)throw Error('UNAVAILABLE');return r;}
 async function submit(attemptKey:string,command:Readonly<GatewayMutation>,signal:AbortSignal):Promise<GatewayReply>{
  const unresolved=():GatewayReply=>({attemptKey,outcome:'unresolved'});
  try{if(!opaque(attemptKey))return unresolved();const scope=scopeFor(),r=commandRequest(Object.freeze({...command}));const headers=new Headers({'Idempotency-Key':attemptKey});if(r.revision!==null)headers.set('If-Match',`"${r.revision}"`);if(r.body)headers.set('Content-Type','application/json');
   return attemptReply(scope,attemptKey,await call(r.path,{method:r.method,headers,...(r.body?{body:JSON.stringify(r.body)}:{})},scope,signal))??unresolved();
  }catch{return unresolved();}
 }
 async function reconcile(attemptKey:string,signal:AbortSignal):Promise<GatewayReply>{
  const unresolved=():GatewayReply=>({attemptKey,outcome:'unresolved'});
  try{if(!opaque(attemptKey))return unresolved();const scope=scopeFor();return attemptReply(scope,attemptKey,await call('/api/v1/launcher/reconcile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({attemptKey})},scope,signal))??unresolved();}catch{return unresolved();}
 }
 // Icons are optional and apart from the directory: a failure only leaves initials.
 async function iconCall(init:RequestInit,signal:AbortSignal):Promise<IconReply>{
  const x=await call(ICON_PATH,init,scopeFor(),signal);
  if(!object(x)||!exact(x,['available','icons'])||typeof x.available!=='boolean'||!Array.isArray(x.icons)||!x.icons.every(y=>object(y)&&exact(y,['linkId','icon'])&&opaque(y.linkId)&&typeof y.icon==='string'))throw Error('UNAVAILABLE');
  return x as IconReply;
 }
 const icons=Object.freeze({read:(signal:AbortSignal)=>iconCall({method:'GET'},signal),save:(changes:readonly IconChange[],signal:AbortSignal)=>iconCall({method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({icons:changes})},signal)});
 return Object.freeze({icons,currentScope:()=>binding.currentScope(),subscribeScope:(listener:()=>void)=>binding.subscribeScope(listener),read,submit,reconcile});
}
