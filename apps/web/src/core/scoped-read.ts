// Same-origin read-only browser transport. Denial never returns a protected body.
export interface FeatureGate {verify(signal:AbortSignal):Promise<boolean>;invalidate():void}
export function createScopedReadTransport(gate:FeatureGate,allowed:(path:string)=>boolean,transport:typeof fetch=fetch):typeof fetch{
 return async(input,init)=>{
  if(typeof input!=='string'||!/^\/api\/v1\/[A-Za-z0-9_/-]+(?:\?[^#\r\n\\]{1,2047})?$/.test(input)||input.includes('//')||!allowed(input)||init?.method!=='GET'||init.body!=null)throw Error('UNAVAILABLE');
  const signal=AbortSignal.any([init.signal??new AbortController().signal,AbortSignal.timeout(15000)]);
  if(signal.aborted||!await gate.verify(signal)||signal.aborted)throw Error('UNAVAILABLE');
  const r=await transport(input,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal});
  if(r.status===401||r.status===403)gate.invalidate();
  if(r.status!==200||r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body||signal.aborted)throw Error('UNAVAILABLE');
  const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const item=await reader.read();if(item.done)break;size+=item.value.byteLength;if(size>2*1024*1024||signal.aborted){await reader.cancel();throw Error('UNAVAILABLE');}chunks.push(item.value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  const body:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(signal.aborted||!await gate.verify(signal)||signal.aborted)throw Error('UNAVAILABLE');
  return Response.json(body);
 };
}
