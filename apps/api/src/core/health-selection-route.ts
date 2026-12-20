// Protected health profile selection. No default authority, persistence or client grants.
export type SelectionSnapshot=Readonly<{profileId:string;revision:number;profiles:readonly Readonly<{profileId:string;label:string}>[]}>;
export interface HealthSelectionAuthority<B>{
 // Trusted independent inventory. CAS must atomically prove current session, owner,
 // scope, grant, deadline, expected selection generation and target approval.
 // Every change (including A->B->A) must advance the selection generation AND
 // retire prior HealthAdmission authorityVersion in the same guarded transaction.
 list(binding:B,signal:AbortSignal):Promise<SelectionSnapshot|null>;
 select(binding:B,expectedRevision:number,profileId:string,signal:AbortSignal):Promise<SelectionSnapshot|null>;
}
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const rev=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<Number.MAX_SAFE_INTEGER;
function decode(v:unknown):SelectionSnapshot|null{
 if(!object(v)||Object.keys(v).length!==3||!opaque(v.profileId)||!rev(v.revision)||!Array.isArray(v.profiles)||v.profiles.length<1||v.profiles.length>8)return null;
 const rows:Readonly<{profileId:string;label:string}>[]=[];
 for(const x of v.profiles){if(!object(x)||Object.keys(x).length!==2||!opaque(x.profileId)||typeof x.label!=='string'||x.label.length<1||x.label.length>80||/[\u0000-\u001f\u007f-\u009f]/u.test(x.label)||rows.some(r=>r.profileId===x.profileId))return null;rows.push(Object.freeze({profileId:x.profileId,label:x.label}));}
 if(!rows.some(x=>x.profileId===v.profileId))return null;
 return Object.freeze({profileId:v.profileId,revision:v.revision,profiles:Object.freeze(rows)});
}
const unavailable=()=>Response.json({ok:false,error:{code:'UNAVAILABLE'}},{status:503});
const invalid=()=>Response.json({ok:false,error:{code:'INVALID_INPUT'}},{status:400});
const denied=()=>Response.json({ok:false,error:{code:'FORBIDDEN'}},{status:403});
const absent=()=>Response.json({ok:false,error:{code:'NOT_FOUND'}},{status:404});
const ok=(data:SelectionSnapshot)=>Response.json({ok:true,data},{headers:{'Cache-Control':'private, no-store'}});
async function parse(r:Request,signal:AbortSignal):Promise<{profileId:string;expectedRevision:number}|null>{
 if(r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body||signal.aborted)return null;
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let count=0;
 const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
 try{for(;;){const x=await reader.read();if(signal.aborted)return null;if(x.done)break;count+=x.value.byteLength;if(count>512){cancel();return null;}chunks.push(x.value);}
 const bytes=new Uint8Array(count);let at=0;for(const x of chunks){bytes.set(x,at);at+=x.length;}
 const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes),v:unknown=JSON.parse(raw);
 if(!object(v)||Object.keys(v).length!==2||!opaque(v.profileId)||!rev(v.expectedRevision)||raw!==JSON.stringify({profileId:v.profileId,expectedRevision:v.expectedRevision}))return null;
 return Object.freeze({profileId:v.profileId,expectedRevision:v.expectedRevision});
 }catch{return null;}finally{signal.removeEventListener('abort',cancel);reader.releaseLock();}
}
/** Called only from authenticated health feature composition. Fresh binding and
 * current grant witness are supplied by existing shared authority, never HTTP.
 * Router enforces method/origin/CSRF as well; the route repeats those gates. */
export async function handleHealthSelection<B>(r:Request,options:Readonly<{origin:string;csrf:string;deadline:number;authority:HealthSelectionAuthority<B>|undefined;fresh():Promise<B|null>;verifyCurrent(b:B,s:SelectionSnapshot,signal:AbortSignal):Promise<boolean>;clock():number}>,id:string):Promise<Response>{
 const finish=(x:Response)=>{if(x.status===200)return x;const code=x.status===403?'FORBIDDEN':x.status===404?'NOT_FOUND':x.status===400?'INVALID_INPUT':'UNAVAILABLE';return Response.json({ok:false,error:{code,correlationId:id}},{status:x.status});};
 try{
 const u=new URL(r.url),list=u.pathname==='/api/v1/health/profiles',select=u.pathname==='/api/v1/health/profile/select';
 if(u.origin!==options.origin||(!list&&!select)||!options.authority)return finish(absent());
 if(u.search||r.method!==(list?'GET':'POST'))return finish(invalid());
 if(select&&(r.headers.get('Origin')!==options.origin||options.csrf.length<32||r.headers.get('X-CSRF-Token')!==options.csrf))return finish(denied());
 const site=r.headers.get('Sec-Fetch-Site');if(site!==null&&site!=='same-origin'&&site!=='none')return finish(denied());
 const limit=options.deadline-options.clock();if(!Number.isSafeInteger(limit)||limit<=0||r.signal.aborted)return finish(unavailable());
 const signal=AbortSignal.any([r.signal,AbortSignal.timeout(Math.min(limit,15000))]),authority=options.authority;
 const live=()=>!signal.aborted&&options.clock()<options.deadline;
 const current=async():Promise<{binding:B;state:SelectionSnapshot}|null>=>{
  const b=await options.fresh();if(b===null||!live())return null;const s=decode(await authority.list(b,signal));
  if(!s||!live()||!await options.verifyCurrent(b,s,signal)||!live())return null;
  const final=await options.fresh();if(final===null||!live())return null;const check=decode(await authority.list(final,signal));
  if(!check||JSON.stringify(check)!==JSON.stringify(s)||!live())return null;return {binding:final,state:check};
 };
 if(list){const x=await current();return x&&live()?ok(x.state):finish(unavailable());}
 const body=await parse(r,signal);if(!body||!live())return finish(invalid());
 const initial=await current();if(!initial||!live())return finish(unavailable());
 if(initial.state.revision!==body.expectedRevision||initial.state.profileId===body.profileId||!initial.state.profiles.some(p=>p.profileId===body.profileId))return finish(denied());
 // No retry on loss or uncertainty. Provider owns durable CAS; a subsequent GET
 // reads the authoritative state. Revision increments exactly once per success.
 const changed=decode(await authority.select(initial.binding,body.expectedRevision,body.profileId,signal));
 if(!changed||changed.profileId!==body.profileId||changed.revision!==body.expectedRevision+1||!live())return finish(unavailable());
 const verified=await current();return verified&&JSON.stringify(verified.state)===JSON.stringify(changed)&&live()?ok(verified.state):finish(unavailable());
 }catch{return finish(unavailable());}
}
