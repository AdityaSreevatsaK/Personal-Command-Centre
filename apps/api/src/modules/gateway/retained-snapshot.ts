// Independent target retention is a trusted port, not a primary DB assertion.
export type RetentionTarget=Readonly<{sourceKey:string;revision:number}>;
export type RetentionProof=Readonly<{bindingKey:string;targets:readonly RetentionTarget[];allowed:true;observedAtMs:number;validUntilMs:number}>;
export type RetentionPort<B>=Readonly<{verify(binding:B,targets:readonly RetentionTarget[],signal:AbortSignal):Promise<RetentionProof|null>}>;
type Row=Readonly<{ownerId:string;kind:'category'|'link';id:string;revision:number}>;
type Snapshot<R extends Row>=Readonly<{rows:readonly R[]}>;
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export async function retainedSnapshot<B,R extends Row,S extends Snapshot<R>>(binding:B,bindingKey:string,scopeExpiresAtMs:number,read:()=>Promise<S|null>,current:()=>Promise<boolean>,port:RetentionPort<B>|undefined,clock:()=>number):Promise<S|null>{
 try{
  if(!port||typeof port.verify!=='function'||!time(scopeExpiresAtMs)||!await current())return null;
  const initial=await read();if(!initial||initial.rows.length>330||!await current())return null;
  const targets=Object.freeze(initial.rows.map(r=>Object.freeze({sourceKey:JSON.stringify([r.ownerId,'gateway-'+r.kind,r.id]),revision:r.revision})));
  if(new Set(targets.map(t=>t.sourceKey)).size!==targets.length)return null;
  const original=JSON.stringify(initial.rows),start=clock();if(!time(start)||start>=scopeExpiresAtMs)return null;
  const abort=AbortSignal.timeout(Math.min(5000,scopeExpiresAtMs-start));
  const proof=await port.verify(binding,targets,abort),observed=clock();
  if(abort.aborted||!proof||Object.keys(proof).length!==5||proof.bindingKey!==bindingKey||proof.allowed!==true||!time(observed)||observed<start||!time(proof.observedAtMs)||proof.observedAtMs<start||proof.observedAtMs>observed||!time(proof.validUntilMs)||proof.validUntilMs<=observed||proof.validUntilMs>scopeExpiresAtMs||!Array.isArray(proof.targets)||proof.targets.length!==targets.length||!targets.every((t,i)=>{const p=proof.targets[i];return !!p&&Object.keys(p).length===2&&p.sourceKey===t.sourceKey&&p.revision===t.revision;}))return null;
  const until=proof.validUntilMs;
  if(!await current()||abort.aborted)return null;
  const after=await read();if(!after||after.rows.length>330||JSON.stringify(after.rows)!==original||!await current())return null;
  const end=clock();return !abort.aborted&&time(end)&&end>=observed&&end<until?after:null;
 }catch{return null;}
}
