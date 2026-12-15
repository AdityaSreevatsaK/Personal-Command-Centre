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
async function access(principal:Principal|null,profileId:string,now:number,write:boolean,port:HealthPort):Promise<Result<Grant>>{
 if(!opaque(profileId))return failure('NOT_FOUND');
 const auth=authorize(principal,{kind:'owner'},{ownerId:principal?.ownerId??''},now);
 if(auth!=='allow')return failure(auth);
 if(principal?.kind!=='owner'||!opaque(principal.ownerId)||!opaque(principal.sessionId))return failure('FORBIDDEN');
 const g=await port.grant(principal,profileId,now);
 if(!g||g.ownerId!==principal.ownerId||g.profileId!==profileId||g.sessionId!==principal.sessionId)return failure('NOT_FOUND');
 if(!revision(g.authorityVersion)||!Number.isSafeInteger(g.expiresAtMs)||g.expiresAtMs<=now||g.expiresAtMs>principal.expiresAtMs||!date(g.today)||g.readAllowed!==true||(write&&g.writeAllowed!==true))return failure('FORBIDDEN');
 return {ok:true,data:g};
}
async function smallBody(req:Request):Promise<unknown>{
 if(req.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!req.body)throw Error('INVALID_INPUT');
 const reader=req.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>256){await reader.cancel();throw Error('INVALID_INPUT')}chunks.push(r.value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
function respond<T>(r:Result<T>,correlationId:string,status=200):Response{
 const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
 const body:ApiResult<T>=r.ok?{ok:true,data:r.data}:{ok:false,error:{code:r.code,correlationId}};return Response.json(body,{status:r.ok?status:HTTP_STATUS[r.code],headers});
}
async function digest(day:string,m:Metric,value:Value,expected:number|null){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([day,m,value,expected])));return Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('');}
// Candidate HTTP paths, not registered. Caller supplies verified principal and correlation ID.
export async function handleHealth(req:Request,principal:Principal|null,now:number,correlationId:string,port:HealthPort):Promise<Response>{
 try{
 const url=new URL(req.url),match=/^\/api\/v1\/health\/([A-Za-z0-9_-]{1,128})\/(summary|manual\/([^/]+)\/([^/]+))$/.exec(url.pathname);
 if(!match||!match[1])return respond(failure('NOT_FOUND'),correlationId);
 const read=match[2]==='summary';if(req.method!==(read?'GET':'PUT'))return new Response(null,{status:405,headers:{Allow:read?'GET':'PUT','Cache-Control':'private, no-store'}});
 const auth=await access(principal,match[1],now,!read,port);if(!auth.ok)return respond(auth,correlationId);const g=auth.data;
 if(read){const days=url.searchParams.getAll('days');let unknownQuery=false;url.searchParams.forEach((_v,k)=>{if(k!=='days')unknownQuery=true;});if(unknownQuery||days.length!==1||(days[0]!=='7'&&days[0]!=='30'))return respond(failure('INVALID_INPUT'),correlationId);
 const range=days[0]==='7'?7:30,w=windowFor(g.today,range);const r=await port.read(g,w.from,w.to);if(!r.ok)return respond(r,correlationId);
 try{const summary:Summary=aggregate(g,g.today,range,r.data.settings,r.data.rows,now);return respond({ok:true,data:summary},correlationId)}catch{return respond(failure('UNAVAILABLE'),correlationId)}}
 if(url.search||principal?.kind!=='owner'||req.headers.get('Origin')!==url.origin||!principal.csrf||req.headers.get('X-CSRF-Token')!==principal.csrf)return respond(failure('FORBIDDEN'),correlationId);
 const day=match[3],m=match[4];if(!date(day)||day!==g.today||!metric(m))return respond(failure('INVALID_INPUT'),correlationId); // initial manual entry: current configured local day only
 const key=req.headers.get('Idempotency-Key');if(!opaque(key))return respond(failure('INVALID_INPUT'),correlationId);
 let expected:number|null=null;const none=req.headers.get('If-None-Match'),im=req.headers.get('If-Match');
 if(none!==null){if(none!=='*'||im!==null)return respond(failure('INVALID_INPUT'),correlationId)}else{const p=parseIfMatch(im);if(!p.ok)return respond(failure(p.code),correlationId);expected=p.revision;}
 let value:unknown;try{const b=await smallBody(req);if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==1||!Object.hasOwn(b,'value'))throw Error();value=(b as {value:unknown}).value;}catch{return respond(failure('INVALID_INPUT'),correlationId)}
 if(!validValue(m,value))return respond(failure('INVALID_INPUT'),correlationId);
 const r=await port.commit({grant:g,day,metric:m,expected,key,digest:await digest(day,m,value,expected)},current=>{try{return {ok:true,data:planManual(g,current,day,m,value,expected,now)}}catch(e){return failure(safeError(e))}});
 if(!r.ok)return respond(r,correlationId);const receipt=r.data;if(receipt.profileId!==g.profileId||receipt.date!==day||receipt.metric!==m||!revision(receipt.revision)||receipt.revision!==(expected??0)+1)return respond(failure('UNAVAILABLE'),correlationId);
 return respond({ok:true,data:{profileId:receipt.profileId,date:receipt.date,metric:receipt.metric,revision:receipt.revision}},correlationId,expected===null?201:200);
 }catch{return respond(failure('INTERNAL'),correlationId)}
}
