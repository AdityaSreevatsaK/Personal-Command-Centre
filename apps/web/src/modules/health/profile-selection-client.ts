// Browser selection transport: an expectation from the server, never authority.
export type HealthSelection=Readonly<{profileId:string;revision:number;profiles:readonly Readonly<{profileId:string;label:string}>[]}>;
export type HealthSelectionGate=Readonly<{current():boolean;verify(signal:AbortSignal):Promise<boolean>;csrf():string|null;invalidate():void}>;
const listPath='/api/v1/health/profiles',selectPath='/api/v1/health/profile/select';
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const revision=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<Number.MAX_SAFE_INTEGER;
function decode(x:unknown):HealthSelection|null{
 if(!object(x)||Object.keys(x).length!==2||x.ok!==true||!object(x.data))return null;
 const v=x.data;if(Object.keys(v).length!==3||!opaque(v.profileId)||!revision(v.revision)||!Array.isArray(v.profiles)||v.profiles.length<1||v.profiles.length>8)return null;
 const rows:Readonly<{profileId:string;label:string}>[]=[];
 for(const p of v.profiles){if(!object(p)||Object.keys(p).length!==2||!opaque(p.profileId)||typeof p.label!=='string'||p.label.length<1||p.label.length>80||/[\u0000-\u001f\u007f-\u009f]/u.test(p.label)||rows.some(x=>x.profileId===p.profileId))return null;rows.push(Object.freeze({profileId:p.profileId,label:p.label}));}
 if(!rows.some(x=>x.profileId===v.profileId))return null;
 return Object.freeze({profileId:v.profileId,revision:v.revision,profiles:Object.freeze(rows)});
}
async function json(r:Response,signal:AbortSignal):Promise<unknown>{
 if(r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body)throw Error('UNAVAILABLE');
 const rd=r.body.getReader(),chunks:Uint8Array[]=[];let n=0;
 const cancel=()=>{void rd.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
 try{for(;;){const x=await rd.read();if(signal.aborted)throw Error('UNAVAILABLE');if(x.done)break;n+=x.value.length;if(n>8192){cancel();throw Error('UNAVAILABLE');}chunks.push(x.value);}}
 finally{signal.removeEventListener('abort',cancel);rd.releaseLock();}
 const bytes=new Uint8Array(n);let offset=0;for(const x of chunks){bytes.set(x,offset);offset+=x.length;}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
const equal=(a:HealthSelection,b:HealthSelection)=>JSON.stringify(a)===JSON.stringify(b);
export function createHealthSelectionClient(gate:HealthSelectionGate,network:typeof fetch=fetch){
 const token=gate.csrf();let known=false,busy=false;
 const live=(s:AbortSignal)=>!s.aborted&&gate.current()&&!!token&&gate.csrf()===token;
 const verify=async(s:AbortSignal)=>live(s)&&await gate.verify(s)&&live(s);
 const bounded=(signal:AbortSignal)=>AbortSignal.any([signal,AbortSignal.timeout(15000)]);
 async function call(path:string,signal:AbortSignal,body?:string){
  if(!await verify(signal))throw Error('UNAVAILABLE');
  const r=await network(path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,...(body===undefined?{}:{headers:{'Content-Type':'application/json','X-CSRF-Token':token!},body})});
  if(!live(signal)){void r.body?.cancel().catch(()=>{});throw Error('UNAVAILABLE');}
  if(r.status===401){gate.invalidate();throw Error('UNAVAILABLE');}
  return r;
 }
 async function list(signal:AbortSignal,allowLegacy:boolean):Promise<HealthSelection|null>{
  const r=await call(listPath,signal);const x=await json(r,signal);
  if(!await verify(signal))throw Error('UNAVAILABLE');
  // A legacy mount is optional only before selection has ever been verified.
  // Never silently fall back after a selection denial, network failure or lost ACK.
  if(r.status===404&&allowLegacy&&!known&&object(x)&&x.ok===false&&object(x.error)&&x.error.code==='NOT_FOUND')return null;
  const state=r.status===200?decode(x):null;if(!state)throw Error('UNAVAILABLE');known=true;return state;
 }
 return Object.freeze({async load(signal:AbortSignal){return list(bounded(signal),true);},
  async verify(expected:HealthSelection,signal:AbortSignal){try{const x=await list(bounded(signal),false);return !!x&&equal(x,expected)&&live(signal);}catch{return false;}},
  async select(expected:HealthSelection,id:string,signal:AbortSignal):Promise<HealthSelection>{
   if(busy||!known||id===expected.profileId||!expected.profiles.some(p=>p.profileId===id))throw Error('UNAVAILABLE');
   busy=true;const s=bounded(signal);
   try{
    const before=await list(s,false);if(!before||!equal(before,expected)||!live(s))throw Error('UNAVAILABLE');
    const r=await call(selectPath,s,JSON.stringify({profileId:id,expectedRevision:expected.revision}));
    const result=r.status===200?decode(await json(r,s)):null;
    if(!result){void r.body?.cancel().catch(()=>{});throw Error('UNAVAILABLE');}
    if(result.profileId!==id||result.revision!==expected.revision+1||!live(s))throw Error('UNAVAILABLE');
    const after=await list(s,false);if(!after||!equal(after,result)||!live(s))throw Error('UNAVAILABLE');return after;
   }finally{busy=false;}
  }});
}
