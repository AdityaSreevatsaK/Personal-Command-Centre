// Same-origin read-only browser transport. Denial never returns a protected body.
export interface FeatureGate {verify(signal:AbortSignal):Promise<boolean>;invalidate():void}
// The reason only lets a view explain itself. It never relaxes a check, and
// the message stays generic so no server detail reaches a log or the page.
// unreached: no answer came back, so it says nothing about the session or the record.
export type ReadFailure='timeout'|'unreached'|'declined'|'ended'|'failed';
export class ReadError extends Error{
 readonly reason:ReadFailure;
 // The server answered that there is no such record, not that it could not be read.
 readonly missing:boolean;
 constructor(reason:ReadFailure,missing=false){super('UNAVAILABLE');this.reason=reason;this.missing=missing;}
}
export const readFailure=(error:unknown):ReadFailure=>error instanceof ReadError?error.reason:'failed';
export const noAnswer=(error:unknown):boolean=>['unreached','timeout'].includes(readFailure(error));
export const timedOut=(signal:AbortSignal):boolean=>signal.aborted&&(signal.reason as {name?:unknown}|null)?.name==='TimeoutError';
const unreached=():never=>{throw new ReadError('unreached');};
// An elapsed deadline explains whichever error the aborted step then reported.
export const readError=(error:unknown,deadline:AbortSignal):ReadError=>new ReadError(deadline.aborted?'timeout':readFailure(error),!deadline.aborted&&error instanceof ReadError&&error.missing);
export function createScopedReadTransport(gate:FeatureGate,allowed:(path:string)=>boolean,transport:typeof fetch=fetch):typeof fetch{
 return async(input,init)=>{
  if(typeof input!=='string'||!/^\/api\/v1\/[A-Za-z0-9_/-]+(?:\?[^#\r\n\\]{1,2047})?$/.test(input)||input.includes('//')||!allowed(input)||init?.method!=='GET'||init.body!=null)throw new ReadError('failed');
  const deadline=AbortSignal.timeout(15000),signal=AbortSignal.any([init.signal??new AbortController().signal,deadline]);
  try{
   if(signal.aborted||!await gate.verify(signal)||signal.aborted)throw new ReadError('ended');
   const r=await transport(input,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal}).catch(unreached);
   if(r.status===401||r.status===403){gate.invalidate();throw new ReadError('ended');}
   if(r.status!==200)throw new ReadError('declined',r.status===404);
   if(r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body||signal.aborted)throw new ReadError('failed');
   const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
   try{for(;;){const item=await reader.read().catch(unreached);if(item.done)break;size+=item.value.byteLength;if(size>2*1024*1024||signal.aborted){await reader.cancel();throw new ReadError('failed');}chunks.push(item.value);}}finally{reader.releaseLock();}
   const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
   const body:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   if(signal.aborted||!await gate.verify(signal)||signal.aborted)throw new ReadError('ended');
   return Response.json(body);
  }catch(error){throw readError(error,deadline);}
 };
}
