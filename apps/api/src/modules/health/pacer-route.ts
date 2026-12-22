import {MAX_BATCH,validImportRow} from './pacer-import';
import {executeEncryptedPacerBatch,type ImportCommand,type ImportReceipt,type ImportScope,type PacerImportAuthority} from './pacer-persistence';
import type {Database} from '../../core/productivity-d1-batch';
import type {HealthRecordProtection} from './record-protection';
import type {Grant} from './service';
export type ImportContext=Readonly<{principal:Readonly<{kind:'owner';ownerId:string;sessionId:string;issuer:string;subject:string;csrf:string;expiresAtMs:number;revoked:boolean}>;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;requestNowMs:number;scopeExpiresAtMs:number}>;
export type ApprovedImportScope=ImportScope&Readonly<{scopeId:string;expiresAtMs:number}>;
export type ImportStatus=Readonly<{profileId:string;state:'ready'|'held';dataEpoch:number}>;
// Only the independently approved authority may inspect an existing import grant,
// reserve a command, resolve a retained receipt, or release an uncertain attempt.
// Inspect is read-only, not implicit step-up, consent or grant issuance.
export interface PacerRouteAuthority<C extends ImportContext=ImportContext>{
 inspect(c:C,g:Grant,signal:AbortSignal):Promise<ApprovedImportScope|null>;
 current(c:C,s:ApprovedImportScope,signal:AbortSignal):Promise<boolean>;
 submit(c:C,s:ApprovedImportScope,command:ImportCommand,apply:(authority:PacerImportAuthority)=>Promise<ImportReceipt>,signal:AbortSignal):Promise<ImportReceipt|null>;
 reconcile(c:C,s:ApprovedImportScope,signal:AbortSignal):Promise<ImportStatus|null>;
}
export type PacerRoutePort=Readonly<{db:Database;protection:HealthRecordProtection;authority:PacerRouteAuthority}>;
export const pacerOperations=Object.freeze({getPacerImportScope:'GET',importPacerBatch:'POST',reconcilePacerImport:'POST'} as const);
export type PacerOperation=keyof typeof pacerOperations;
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const int=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const day=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>='1900-01-01'&&v<='9999-12-31'&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function pacerPath(path:string){const m=/^\/api\/v1\/health\/([A-Za-z0-9_-]{1,128})\/import\/([A-Za-z]+)$/.exec(path);if(!m||!Object.hasOwn(pacerOperations,m[2]!))return null;const operation=m[2] as PacerOperation;return {profileId:m[1]!,operation,method:pacerOperations[operation]};}
const ok=(data:unknown)=>Response.json({ok:true,data},{headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const fail=(status:400|403|404|503,id:string)=>Response.json({ok:false,error:{code:({400:'INVALID_INPUT',403:'FORBIDDEN',404:'NOT_FOUND',503:'UNAVAILABLE'} as const)[status],correlationId:id}},{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const contextKey=(c:ImportContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function validScope(s:ApprovedImportScope,g:Grant,now:number){if(!opaque(s.scopeId)||!same(s.grant,g)||!day(s.from)||!day(s.to)||s.from>s.to||s.to>g.today||!int(s.dataEpoch)||s.dataEpoch>=Number.MAX_SAFE_INTEGER||!int(s.expiresAtMs)||s.expiresAtMs<=now||s.expiresAtMs>g.expiresAtMs||typeof s.zone!=='string'||!s.zone||s.zone.length>80||typeof s.current!=='function'||!s.current())return false;try{new Intl.DateTimeFormat('en-GB',{timeZone:s.zone}).format(0);return true;}catch{return false;}}
async function body(r:Request,signal:AbortSignal):Promise<unknown>{
 if(r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body)throw Error('INVALID_INPUT');
 const reader=r.body.getReader(),parts:Uint8Array[]=[];let count=0;const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
 try{for(;;){if(signal.aborted)throw Error('UNAVAILABLE');const p=await reader.read();if(signal.aborted)throw Error('UNAVAILABLE');if(p.done)break;count+=p.value.length;if(count>4096){cancel();throw Error('INVALID_INPUT');}parts.push(p.value);}}finally{signal.removeEventListener('abort',cancel);reader.releaseLock();}
 const data=new Uint8Array(count);let i=0;for(const p of parts){data.set(p,i);i+=p.length;}
 try{const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data),v:unknown=JSON.parse(raw);if(JSON.stringify(v)!==raw)throw Error();return v;}catch{throw Error('INVALID_INPUT');}
}
export function createPacerRoute<C extends ImportContext>(port:PacerRoutePort,selection:Readonly<{profile(c:C):Promise<string|null>;grant(p:C['principal'],profileId:string,now:number):Promise<Grant|null>}>,resolve:(r:Request)=>Promise<C|null>,origin:string,clock:()=>number=Date.now){
 return async(r:Request,c:C,id:string):Promise<Response>=>{try{
  const u=new URL(r.url),route=pacerPath(u.pathname);if(!route||u.origin!==origin||r.method!==route.method)return fail(404,id);
  if(u.search||r.signal.aborted||c.principal.revoked||clock()>=c.scopeExpiresAtMs)return fail(403,id);
  if(r.method==='POST'&&(r.headers.get('Origin')!==origin||r.headers.get('X-CSRF-Token')!==c.principal.csrf||c.principal.csrf.length<32))return fail(403,id);
  if(await selection.profile(c)!==route.profileId)return fail(403,id);
  const g=await selection.grant(c.principal,route.profileId,clock());
  if(!g||g.ownerId!==c.principal.ownerId||g.sessionId!==c.principal.sessionId||g.profileId!==route.profileId||!int(g.authorityVersion)||g.authorityVersion<1||!day(g.today)||!g.readAllowed||!g.writeAllowed||!int(g.expiresAtMs)||g.expiresAtMs<=clock()||g.expiresAtMs>c.scopeExpiresAtMs)return fail(403,id);
  const signal=AbortSignal.any([r.signal,AbortSignal.timeout(Math.max(1,Math.min(15000,g.expiresAtMs-clock())))]);
  const raw=await port.authority.inspect(c,g,signal);if(!raw||!validScope(raw,g,clock()))return fail(403,id);
  const expiry=raw.expiresAtMs;const scope=Object.freeze({...raw,grant:Object.freeze({...g}),current:()=>!signal.aborted&&clock()<expiry&&raw.current()});const live=()=>scope.current();
  async function fresh(){if(!live())return false;const next=await resolve(r);if(!next||contextKey(next)!==contextKey(c)||next.requestNowMs<c.requestNowMs||await selection.profile(next)!==route!.profileId)return false;const ng=await selection.grant(next.principal,route!.profileId,clock());return live()&&same(ng,g)&&await port.authority.current(next,scope,signal)===true&&live();}
  if(!await fresh())return fail(403,id);
  if(route.operation==='getPacerImportScope')return ok({scopeId:scope.scopeId,profileId:g.profileId,zone:scope.zone,from:scope.from,to:scope.to,today:g.today,dataEpoch:scope.dataEpoch,expiresAtMs:scope.expiresAtMs});
  if(r.headers.get('X-PCC-Import-Scope')!==scope.scopeId)return fail(403,id);
  const v=await body(r,signal);if(!await fresh())return fail(403,id);
  if(route.operation==='reconcilePacerImport'){
   if(!exact(v,[]))return fail(400,id);const result=await port.authority.reconcile(c,scope,signal);
   return exact(result,['profileId','state','dataEpoch'])&&result.profileId===g.profileId&&(result.state==='ready'||result.state==='held')&&int(result.dataEpoch)&&await fresh()?ok(result):fail(503,id);
  }
  if(!exact(v,['key','expectedDataEpoch','rows'])||!opaque(v.key)||!int(v.expectedDataEpoch)||v.expectedDataEpoch>=Number.MAX_SAFE_INTEGER||!Array.isArray(v.rows)||v.rows.length<1||v.rows.length>MAX_BATCH||!v.rows.every(x=>validImportRow(x)&&x.date>=scope.from&&x.date<=scope.to&&x.date<=g.today)||new Set(v.rows.map(x=>x.date+'_'+x.metric)).size!==v.rows.length)return fail(400,id);
  // A retained exact replay may legitimately refer to an older epoch. Only the
  // independent authority can release it; fresh execution still requires equality.
  const command:ImportCommand=Object.freeze({key:v.key,expectedDataEpoch:v.expectedDataEpoch,rows:Object.freeze(v.rows.map(x=>Object.freeze({...x})).sort((a,b)=>a.date.localeCompare(b.date)||a.metric.localeCompare(b.metric)))});
  let entered=false;const result=await port.authority.submit(c,scope,command,async authority=>{if(entered)throw Error('IMPORT_HELD');entered=true;if(command.expectedDataEpoch!==scope.dataEpoch||!await fresh())throw Error('IMPORT_HELD');return executeEncryptedPacerBatch(port.db,port.protection,authority,scope,command,signal,clock);},signal);
  if(!exact(result,['key','profileId','inserted','duplicate','conflicts','dataEpoch'])||result.key!==command.key||result.profileId!==g.profileId||!int(result.inserted)||!int(result.duplicate)||!int(result.conflicts)||result.inserted+result.duplicate+result.conflicts!==command.rows.length||result.dataEpoch!==command.expectedDataEpoch+(result.inserted?1:0)||!await fresh())return fail(503,id);
  return ok(result);
 }catch(e){return fail(e instanceof Error&&e.message==='INVALID_INPUT'?400:503,id);}};
}
