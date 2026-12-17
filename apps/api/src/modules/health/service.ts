import {authorize,type Principal} from '../../auth/context';
import {HTTP_STATUS,parseIfMatch,type ErrorCode,type ApiResult} from '../../../../../packages/shared-core/contracts';
import {aggregate,date,metric,opaque,planManual,revision,validValue,windowFor,type Scope,type Observation,type Settings,type Metric,type Value,type Summary} from './domain';
export type Grant=Readonly<Scope & {sessionId:string;authorityVersion:number;expiresAtMs:number;today:string;readAllowed:boolean;writeAllowed:boolean}>;
export type Receipt=Readonly<{profileId:string;date:string;metric:Metric;revision:number}>;
type Result<T>={ok:true;data:T}|{ok:false;code:ErrorCode};
export type CommitInput=Readonly<{grant:Grant;day:string;metric:Metric;expected:number|null;key:string;digest:string}>;
/** Trusted storage/authorisation seam. No default store or public bypass. Read must recheck
 * grant/session/profile policy and return one coherent, scoped authoritative effective row per day/metric.
 * commit must recheck current session, profile policy, expiry and authority version atomically;
 * scope idempotency by owner/profile/resource/operation/key, replay matching digest before CAS,
 * reject mismatch, apply record + receipt + backup epoch atomically or no effects. Never combine
 * overlapping native totals. Resolve native authority in the ingest/store owner, not this adapter. */
export interface HealthPort {
 grant(principal:Extract<Principal,{kind:'owner'}>,profileId:string,now:number):Promise<Grant|null>;
 read(grant:Grant,from:string,to:string):Promise<Result<{settings:Settings;rows:readonly Observation[]}>>;
 commit(input:CommitInput,plan:(current:Observation|null)=>Result<Observation>):Promise<Result<Receipt>>;
}
const failure=(code:ErrorCode):Result<never>=>({ok:false,code});
function safeError(e:unknown):ErrorCode {const code=e instanceof Error?e.message:'';return ['INVALID_INPUT','PRECONDITION_FAILED','CONFLICT','UNAVAILABLE'].includes(code)?code as ErrorCode:'INTERNAL';}
async function access(principal:Principal|null,profileId:string,now:number,write:boolean,port:Pick<HealthPort,'grant'>):Promise<Result<Grant>>{
 if(!opaque(profileId))return failure('NOT_FOUND');
 const auth=authorize(principal,{kind:'owner'},{ownerId:principal?.ownerId??''},now);
 if(auth!=='allow')return failure(auth);
 if(principal?.kind!=='owner'||!opaque(principal.ownerId)||!opaque(principal.sessionId))return failure('FORBIDDEN');
 const g=await port.grant(principal,profileId,now);
 if(!g||g.ownerId!==principal.ownerId||g.profileId!==profileId||g.sessionId!==principal.sessionId)return failure('NOT_FOUND');
 if(!revision(g.authorityVersion)||!Number.isSafeInteger(g.expiresAtMs)||g.expiresAtMs<=now||g.expiresAtMs>principal.expiresAtMs||!date(g.today)||g.readAllowed!==true||(write&&g.writeAllowed!==true))return failure('FORBIDDEN');
 return {ok:true,data:g};
}
async function smallBody(req:Request):Promise<string>{
 if(req.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!req.body)throw Error('INVALID_INPUT');
 if(req.signal.aborted)throw Error('UNAVAILABLE');
 const reader=req.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 const cancel=()=>{void reader.cancel().catch(()=>{});};
 req.signal.addEventListener('abort',cancel,{once:true});
 try{for(;;){const r=await reader.read();if(req.signal.aborted)throw Error('UNAVAILABLE');if(r.done)break;size+=r.value.byteLength;if(size>256){cancel();throw Error('INVALID_INPUT')}chunks.push(r.value)}}finally{req.signal.removeEventListener('abort',cancel);reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
function respond<T>(r:Result<T>,correlationId:string,status=200):Response{
 const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
 const body:ApiResult<T>=r.ok?{ok:true,data:r.data}:{ok:false,error:{code:r.code,correlationId}};return Response.json(body,{status:r.ok?status:HTTP_STATUS[r.code],headers});
}
async function digest(day:string,m:Metric,value:Value,expected:number|null){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([day,m,value,expected])));return Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('');}
/** Immutable, domain-specific capture for the shared owner-wide admission layer.
 * Capture is not admission or a permit; only the trusted core may retain it.
 * The real request is consumed once, and its original planner is used unchanged.
 * Core must independently bind recipient, recovery/config/authority epochs and
 * current deadline/retention, reserve the shared attempt, and atomically prove
 * execution/effect/receipt/epoch through HealthPort.commit. Never expose capture
 * or the raw planner as a browser endpoint or an alternative ledger. */
export type CapturedManualHealth=Readonly<{input:CommitInput;plan:(current:Observation|null)=>Result<Observation>}>;
export async function captureManualHealth(request:Request,principal:Principal|null,now:number,port:Pick<HealthPort,'grant'>):Promise<Result<CapturedManualHealth>>{
 try{
 const req=new Request(request),p=principal?structuredClone(principal):null,url=new URL(req.url);
 const match=/^\/api\/v1\/health\/([A-Za-z0-9_-]{1,128})\/manual\/([^/]+)\/([^/]+)$/.exec(url.pathname);
 if(!match||!match[1]||req.method!=='PUT')return failure('NOT_FOUND');
 if(req.signal.aborted)return failure('UNAVAILABLE');
 const auth=await access(p,match[1],now,true,port);if(!auth.ok)return auth;
 const g=Object.freeze({ownerId:auth.data.ownerId,profileId:auth.data.profileId,sessionId:auth.data.sessionId,authorityVersion:auth.data.authorityVersion,expiresAtMs:auth.data.expiresAtMs,today:auth.data.today,readAllowed:auth.data.readAllowed,writeAllowed:auth.data.writeAllowed});
 if(url.search||p?.kind!=='owner'||req.headers.get('Origin')!==url.origin||!p.csrf||req.headers.get('X-CSRF-Token')!==p.csrf)return failure('FORBIDDEN');
 const day=match[2],m=match[3];if(!date(day)||day!==g.today||!metric(m))return failure('INVALID_INPUT');
 const key=req.headers.get('Idempotency-Key');if(!opaque(key))return failure('INVALID_INPUT');
 let expected:number|null=null;const none=req.headers.get('If-None-Match'),im=req.headers.get('If-Match');
 if(none!==null){if(none!=='*'||im!==null)return failure('INVALID_INPUT')}else{const r=parseIfMatch(im);if(!r.ok)return failure(r.code);expected=r.revision;}
 if(expected===Number.MAX_SAFE_INTEGER)return failure('CONFLICT');
 // The existing client emits a single canonical integer/boolean value. Reject
 // duplicate/escaped keys, fractional/exponent forms and trailing properties
 // rather than admit a JSON command with multiple interpretations.
 let value:unknown;try{const raw=await smallBody(req),body=/^[\t\n\r ]*\{[\t\n\r ]*"value"[\t\n\r ]*:[\t\n\r ]*(0|[1-9][0-9]*|true|false)[\t\n\r ]*\}[\t\n\r ]*$/.exec(raw);if(!body)throw Error();value=JSON.parse(body[1]!);}catch{return failure('INVALID_INPUT')}
 if(!validValue(m,value))return failure('INVALID_INPUT');
 const fingerprint=await digest(day,m,value,expected);if(req.signal.aborted)return failure('UNAVAILABLE');
 const input:CommitInput=Object.freeze({grant:g,day,metric:m,expected,key,digest:fingerprint});
 const plan=(current:Observation|null):Result<Observation>=>{try{return {ok:true,data:planManual(g,current,day,m,value,expected,now)}}catch(e){return failure(safeError(e))}};
 return {ok:true,data:Object.freeze({input,plan})};
 }catch{return failure('INTERNAL')}
}
/** Trusted domain execution only, using the same captured planner and exact
 * input. The supplied port, not this helper, owns durable shared admission,
 * current authority, retention, single-use execution and replay/receipt proof. */
export async function commitCapturedManualHealth(c:CapturedManualHealth,correlationId:string,port:Pick<HealthPort,'commit'>):Promise<Response>{
 try{
 const {grant:g,day,metric:m,expected}=c.input;
 const r=await port.commit(c.input,c.plan);
 if(!r.ok)return respond(r,correlationId);const receipt=r.data;if(receipt.profileId!==g.profileId||receipt.date!==day||receipt.metric!==m||!revision(receipt.revision)||receipt.revision!==(expected??0)+1)return respond(failure('UNAVAILABLE'),correlationId);
 return respond({ok:true,data:{profileId:receipt.profileId,date:receipt.date,metric:receipt.metric,revision:receipt.revision}},correlationId,expected===null?201:200);
 }catch{return respond(failure('INTERNAL'),correlationId)}
}
// Candidate HTTP paths, not registered. Caller supplies verified principal and correlation ID.
export async function handleHealth(req:Request,principal:Principal|null,now:number,correlationId:string,port:HealthPort):Promise<Response>{
 try{
 const url=new URL(req.url),match=/^\/api\/v1\/health\/([A-Za-z0-9_-]{1,128})\/(summary|manual\/([^/]+)\/([^/]+))$/.exec(url.pathname);
 if(!match||!match[1])return respond(failure('NOT_FOUND'),correlationId);
 const read=match[2]==='summary';if(req.method!==(read?'GET':'PUT'))return new Response(null,{status:405,headers:{Allow:read?'GET':'PUT','Cache-Control':'private, no-store'}});
 if(!read){const captured=await captureManualHealth(req,principal,now,port);return captured.ok?await commitCapturedManualHealth(captured.data,correlationId,port):respond(captured,correlationId);}
 const auth=await access(principal,match[1],now,false,port);if(!auth.ok)return respond(auth,correlationId);const g=auth.data;
 const days=url.searchParams.getAll('days');let unknownQuery=false;url.searchParams.forEach((_v,k)=>{if(k!=='days')unknownQuery=true;});if(unknownQuery||days.length!==1||(days[0]!=='7'&&days[0]!=='30'))return respond(failure('INVALID_INPUT'),correlationId);
 const range=days[0]==='7'?7:30,w=windowFor(g.today,range);const r=await port.read(g,w.from,w.to);if(!r.ok)return respond(r,correlationId);
 try{const summary:Summary=aggregate(g,g.today,range,r.data.settings,r.data.rows,now);return respond({ok:true,data:summary},correlationId)}catch{return respond(failure('UNAVAILABLE'),correlationId)}
 }catch{return respond(failure('INTERNAL'),correlationId)}
}
