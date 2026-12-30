import {controllerLegacyClientPath} from '../../../../packages/shared-core/controller-routes';
import {PLANNER_FULL} from '../../../../packages/shared-core/planner-limit';
import {noAnswer} from './scoped-read';
// Same-origin task/goal write transport; never retries an uncertain mutation.
export interface WriteGate { verify(signal:AbortSignal):Promise<boolean>; csrf():string|null; invalidate():void }
// Certain to have saved nothing. The server said so: the item has a newer version, or changes are
// blocked for now, or the planner is full. Or 'unreached': no answer to the check before it, so it was never sent.
// Every other failure after sending leaves the result unknown.
export class WriteRefused extends Error{
 readonly reason:'changed'|'blocked'|'full'|'unreached';
 constructor(reason:WriteRefused['reason']){super('UNAVAILABLE');this.reason=reason;}
}
// Refused for what the request contains, so every copy of it is refused and there is nothing to look up.
export const turnedAway=(r:Response)=>r.status===400||r.status===413;
// For the check made before anything is sent, never for one made after it.
export const notSent=(error:unknown):never=>{throw noAnswer(error)?new WriteRefused('unreached'):error;};
export function createScopedProductivityWrite(gate:WriteGate,transport:typeof fetch=fetch):typeof fetch {
 return async(input,init)=>{
  if(typeof input!=='string')throw Error('UNAVAILABLE');
  const canonical=controllerLegacyClientPath(input,init?.method??'');
  const recovery=canonical==='/api/v1/productivity/reconcile';
  if(!recovery&&!/^\/api\/v1\/(tasks|goals)(?:\/[A-Za-z0-9_-]{1,128})?$/.test(canonical))throw Error('UNAVAILABLE');
  const collection=/^\/api\/v1\/(tasks|goals)$/.test(canonical),method=init?.method;
  if(!method||(recovery||collection?method!=='POST':method!=='PATCH'&&method!=='DELETE'))throw Error('UNAVAILABLE');
  if(recovery||method==='DELETE'?init?.body!=null:typeof init?.body!=='string'||new TextEncoder().encode(init.body).length>4096)throw Error('UNAVAILABLE');
  const headers=new Headers(init?.headers),key=headers.get('Idempotency-Key'),rev=headers.get('If-Match');
  const operation=headers.get('X-PCC-Productivity-Operation'),match=operation===null?null:/^(POST|PATCH|DELETE):(task|goal):([A-Za-z0-9_-]{1,128})$/.exec(operation);
  if(!key||!/^[A-Za-z0-9_-]{1,128}$/.test(key)||(recovery||collection?rev!==null:(!rev||!/^"[1-9][0-9]*"$/.test(rev)))||(recovery?(!match||match[0]!==operation||(match[1]==='POST'&&match[3]!=='collection')):operation!==null))throw Error('UNAVAILABLE');
  const signal=AbortSignal.any([init?.signal??new AbortController().signal,AbortSignal.timeout(15000)]);
  if(signal.aborted||!await gate.verify(signal).catch(notSent)||signal.aborted)throw Error('UNAVAILABLE');
  const csrf=gate.csrf();if(!csrf||headers.get('X-CSRF-Token')!==csrf)throw Error('UNAVAILABLE');
  const safe=new Headers({'Idempotency-Key':key,'X-CSRF-Token':csrf});if(rev!==null)safe.set('If-Match',rev);if(recovery&&operation!==null)safe.set('X-PCC-Productivity-Operation',operation);else if(method!=='DELETE')safe.set('Content-Type','application/json');
  // Asking for a receipt changes nothing, so a lookup without an answer can simply be made again.
  const lost=(error:unknown):never=>{throw recovery?new WriteRefused('unreached'):error;};
  const r=await transport(input,{method,headers:safe,...(recovery||method==='DELETE'?{}:{body:init!.body as string}),credentials:'same-origin',cache:'no-store',redirect:'error',signal}).catch(lost);
  if(r.status===401||r.status===403)gate.invalidate();
  const refused=recovery?null:r.status===412?'changed' as const:r.status===409?'blocked' as const:null;
  if(!r.ok&&refused===null||!r.body||r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||signal.aborted)throw Error('UNAVAILABLE');
  const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.length;if(size>4096||signal.aborted){await reader.cancel();throw Error('UNAVAILABLE');}chunks.push(x.value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
  const body:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(signal.aborted||!await gate.verify(signal).catch(lost)||signal.aborted||gate.csrf()!==csrf)throw Error('UNAVAILABLE');
  if(refused!==null){
   const code=(body as {error?:{code?:unknown}}|null)?.error?.code;
   throw code===(refused==='changed'?'PRECONDITION_FAILED':'CONFLICT')?new WriteRefused(refused==='blocked'&&r.headers.get('X-PCC-Reason')===PLANNER_FULL?'full':refused):Error('UNAVAILABLE');
  }
  return Response.json(body,{status:r.status});
 };
}
