// Exact query-bound completeness proof. Independent authority must derive the
// ordered window (including lookahead) from admitted state, not the primary DB.
export type PageQuery=Readonly<{domain:'productivity'|'inbox';kind:'task'|'goal'|null;id:string|null;cursor:string|null;after:string|null;limit:number;nextBoundary:string|null}>;
export type PageTarget=Readonly<{sourceKey:string;recordKey:string;sortKey:string;revision:number}>;
export type PageProof=Readonly<{bindingKey:string;targets:readonly PageTarget[];allowed:true;observedAtMs:number;validUntilMs:number}>;
const time=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
export function validPageWindow(q:PageQuery,targets:readonly PageTarget[]):boolean{
 if(!Number.isSafeInteger(q.limit)||q.limit<1||q.limit>(q.domain==='inbox'?100:25)||targets.length>q.limit+1)return false;
 if(q.domain==='inbox'){if(q.kind!==null||q.id!==null||q.cursor!==q.after||(q.cursor!==null&&!opaque(q.cursor)))return false;}
 else if(q.domain==='productivity'){
  if(q.kind!=='task'&&q.kind!=='goal')return false;
  if(q.id!==null){if(!opaque(q.id)||q.cursor!==null||q.after!==null||targets.length>1)return false;}
  else if(q.cursor===null?q.after!==null:!opaque(q.after)||q.cursor.length>193||q.cursor.split('.')[0]!==q.after||!/^([A-Za-z0-9_-]{1,128})\.[a-f0-9]{64}$/.test(q.cursor))return false;
 }else return false;
 let previous=q.after??'';const keys=new Set<string>();
 for(const t of targets){if(!t||Object.keys(t).length!==4||typeof t.sourceKey!=='string'||!t.sourceKey||t.sourceKey.length>2048||typeof t.recordKey!=='string'||!t.recordKey||t.recordKey.length>2048||keys.has(t.recordKey)||!opaque(t.sortKey)||t.sortKey<=previous||!time(t.revision)||t.revision<1||(q.id!==null&&t.sortKey!==q.id))return false;keys.add(t.recordKey);previous=t.sortKey;}
 return q.nextBoundary===(targets.length>q.limit?targets[q.limit-1]!.sortKey:null);
}
export async function provePage(o:Readonly<{identity:string;query:PageQuery;targets:readonly PageTarget[];deadline:number;signal:AbortSignal;clock:()=>number;verify:(query:PageQuery,key:string,targets:readonly PageTarget[],signal:AbortSignal)=>Promise<PageProof|null>}>):Promise<number|null>{
 try{
  const q=structuredClone(o.query),targets=structuredClone(o.targets),encoded=JSON.stringify(targets),key=JSON.stringify([o.identity,q]),start=o.clock();
  if(!validPageWindow(q,targets)||!time(start)||!time(o.deadline)||start>=o.deadline||o.signal.aborted)return null;
  const signal=AbortSignal.any([o.signal,AbortSignal.timeout(Math.min(5000,o.deadline-start))]);
  const p=await o.verify(structuredClone(q),key,structuredClone(targets),signal),end=o.clock();
  if(signal.aborted||!p||Object.keys(p).length!==5||p.bindingKey!==key||p.allowed!==true||JSON.stringify(p.targets)!==encoded||!time(end)||end<start||!time(p.observedAtMs)||p.observedAtMs<start||p.observedAtMs>end||!time(p.validUntilMs)||p.validUntilMs<=end||p.validUntilMs>o.deadline)return null;
  return p.validUntilMs;
 }catch{return null;}
}
