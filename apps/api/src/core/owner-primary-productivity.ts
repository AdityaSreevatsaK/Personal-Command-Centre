// Proposed explicit primary-authoritative mode for ordinary tasks/goals only.
// It is NOT an independent recovery proof. Requires separately reviewed owner
// policy and empty/current domain onboarding, never enabled by identity alone.
import type {ApplicationContext,ModuleHandler} from './application';
import type {AdmissionDatabase} from './productivity-admission';
import {readAdmission,resolveAdmission} from './productivity-admission';
import {canonicalProductivityGuard} from './productivity-canonical-guard';
import {executeCapturedD1Productivity} from './productivity-d1';
import type {DecodedMutation} from './productivity-command';
import {createPersistentProductivityRead} from '../modules/productivity/read-storage';
import {HTTP_STATUS,parsePageSize,revisionHeader,type ErrorCode} from '../../../../packages/shared-core/contracts';
import type {Item} from '../modules/productivity/domain';
import {indiaDateKey,workspaceOperations,type DailyOverview,type DailyOverviewItem} from '../../../../packages/shared-core/daily-overview';
import type {PilotConfig} from '../auth/pilot-readiness';
type Policy=Readonly<{mode:'owner-primary-tasks-v1';origin:string;ownerId:string;recipient:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;cursorKeyHex:string;dueReminders?:true;migrationRecovery?:true}>;
type Input=DecodedMutation['input'];
type Value=string|number|null;
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const positive=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const fields=['mode','origin','ownerId','recipient','authorityEpoch','recoveryEpoch','configRevision','cursorKeyHex'];
export function parseOwnerPrimaryPolicy(raw:unknown,c:Pick<PilotConfig,'mode'|'origin'|'ownerId'|'recipient'|'authorityEpoch'|'recoveryEpoch'|'configRevision'>):Policy|null{
 try{
  if(c.mode!=='owner-read-only'||!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.pages\.dev$/.test(c.origin)||typeof raw!=='string'||raw.length>2048)return null;
  const x:unknown=JSON.parse(raw);
  if(!record(x)||!Object.keys(x).every(k=>fields.includes(k)||(k==='dueReminders'||k==='migrationRecovery')&&x[k]===true)||!fields.every(k=>Object.hasOwn(x,k))||x.mode!=='owner-primary-tasks-v1'||x.origin!==c.origin||x.ownerId!==c.ownerId||x.recipient!==c.recipient||x.authorityEpoch!==c.authorityEpoch||x.recoveryEpoch!==c.recoveryEpoch||x.configRevision!==c.configRevision||typeof x.cursorKeyHex!=='string'||!/^[a-f0-9]{64}$/.test(x.cursorKeyHex)||x.cursorKeyHex==='0'.repeat(64))return null;
  return Object.freeze({mode:x.mode,origin:c.origin,ownerId:c.ownerId,recipient:c.recipient,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,cursorKeyHex:x.cursorKeyHex,...(x.dueReminders===true?{dueReminders:true as const}:{}),...(x.migrationRecovery===true?{migrationRecovery:true as const}:{})});
 }catch{return null}
}
const fail=(code:ErrorCode,id:string)=>Response.json({ok:false,error:{code,correlationId:id}},{status:HTTP_STATUS[code]});
const ok=(data:unknown,status=200,revision?:number)=>Response.json({ok:true,data},{status,headers:revision===undefined?{}:{ETag:revisionHeader(revision)}});
const ownerGuard='EXISTS(SELECT 1 FROM tx_authority a WHERE a.owner=? AND a.recipient=? AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=? AND a.session IS NULL AND a.authority IS NULL AND a.enabled=1 AND a.reconciled=1)';
const cap=200; // includes deleted and reserved targets, per kind; no silent purge
const schedulerPolicy={maxAttempts:3,maxContinuations:0,leaseMs:1000,maxBackoffMs:60000};
// Deterministic current-date view of validated ordinary rows, never a delivery receipt.
export function projectDueReminders(items:readonly Item[],now:number){
 const day=new Date(now+330*60000).toISOString().slice(0,10);
 const due=items.filter(x=>x.status==='open'&&x.deleted===false&&x.due!==null&&new Date(Date.parse(x.due)+330*60000).toISOString().slice(0,10)<=day)
  .map(x=>({id:x.id,category:x.kind,title:x.title,due:x.due!,state:Date.parse(x.due!)<now?'overdue' as const:'due' as const}))
  .sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:a.category<b.category?-1:a.category>b.category?1:a.id<b.id?-1:a.id>b.id?1:0);
 return {mode:'derived-due-v1' as const,observedAt:new Date(now).toISOString(),total:due.length,items:due.slice(0,25)};
}
// Same complete, bounded, epoch-fenced ordinary scan as derived reminders.
// Never infer a total from one paginated task list or publish delivery claims.
export function projectDailyOverview(items:readonly Item[],now:number):DailyOverview{
 const today=indiaDateKey(now),week=indiaDateKey(now+7*86400000);
 const openItems=items.filter(item=>item.status==='open'&&!item.deleted);
 const overdue=openItems.filter(item=>item.due!==null&&Date.parse(item.due)<now);
 const dueToday=openItems.filter(item=>item.due!==null&&Date.parse(item.due)>=now&&indiaDateKey(Date.parse(item.due))===today);
 const upcoming=openItems.filter(item=>item.due!==null&&indiaDateKey(Date.parse(item.due))>today&&indiaDateKey(Date.parse(item.due))<=week);
 const highPriority=openItems.filter(item=>item.priority==='high');
 const dueOrder=(first:Item,second:Item)=>(first.due??'9999').localeCompare(second.due??'9999')||first.kind.localeCompare(second.kind)||first.id.localeCompare(second.id);
 const rank=(item:Item)=>item.due!==null&&Date.parse(item.due)<now?0:item.due!==null&&indiaDateKey(Date.parse(item.due))===today?1:2;
 const project=(item:Item):DailyOverviewItem=>({id:item.id,kind:item.kind,title:item.title,due:item.due,priority:item.priority});
 const priorities=openItems.filter(item=>rank(item)<2||item.priority==='high').sort((first,second)=>rank(first)-rank(second)||Number(second.priority==='high')-Number(first.priority==='high')||dueOrder(first,second));
 return {mode:'daily-overview-v1',observedAt:new Date(now).toISOString(),overdue:overdue.length,dueToday:dueToday.length,upcomingCount:upcoming.length,highPriorityCount:highPriority.length,priorities:priorities.slice(0,5).map(project),upcoming:upcoming.sort(dueOrder).slice(0,5).map(project)};
}
export function createOwnerPrimaryProductivity(db:AdmissionDatabase,policy:Policy,cursorKey:CryptoKey,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number=Date.now):Readonly<{read:ModuleHandler;mutate:ModuleHandler;reconcile:ModuleHandler;reminders?:ModuleHandler}>{
 const p=Object.freeze({...policy});
 const scope=[p.ownerId,p.recipient,p.authorityEpoch,p.recoveryEpoch,p.configRevision];
 const matches=(c:ApplicationContext)=>c.principal.kind==='owner'&&c.principal.revoked===false&&c.principal.ownerId===p.ownerId&&c.recipientScope===p.recipient&&c.authorityEpoch===p.authorityEpoch&&c.recoveryEpoch===p.recoveryEpoch&&c.configRevision===p.configRevision;
 const identity=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
 async function fresh(r:Request,c:ApplicationContext){
  if(r.signal.aborted||new URL(r.url).origin!==p.origin||!matches(c))return false;
  const n=await resolve(r),now=clock();
  return !!n&&matches(n)&&identity(n)===identity(c)&&!r.signal.aborted&&Number.isSafeInteger(now)&&now>=c.requestNowMs&&now<c.scopeExpiresAtMs;
 }
 async function one(sql:string,args:Value[]){
  const x=await db.batch([db.prepare(sql).bind(...args)]);return x.length===1&&x[0]?.success===true&&x[0].results?.length===1&&(x[0].results[0] as {ok?:unknown})?.ok===1;
 }
 function guards(c:ApplicationContext){const g=canonicalProductivityGuard(c,c.scopeExpiresAtMs);return {sql:ownerGuard+' AND '+g.sql,args:[...scope,...g.args]}}
 async function current(r:Request,c:ApplicationContext){
  if(!await fresh(r,c))return false;
  const g=guards(c);
  // Every present ordinary source must have current retention; absence here is
  // only the primary view, never proof of completeness after storage rollback.
  const sql='SELECT 1 AS ok WHERE '+g.sql+` AND NOT EXISTS(SELECT 1 FROM tx_source s WHERE s.owner=? AND s.kind IN('task','goal') AND NOT EXISTS(SELECT 1 FROM tx_retention t WHERE t.source_key=s.source_key AND t.owner=s.owner AND t.recipient=? AND t.recovery_epoch=? AND t.allowed=1))`;
  return await one(sql,[...g.args,p.ownerId,p.recipient,p.recoveryEpoch])&&await fresh(r,c);
 }
 async function allocate(r:Request,c:ApplicationContext,input:Input){
  if(!await current(r,c)||input.ownerScope!==p.ownerId||(input.kind!=='task'&&input.kind!=='goal')||!opaque(input.key))return null;
  const g=guards(c),receipt=JSON.stringify([p.ownerId,p.recipient,input.operation,input.key]);
  const noAttempt="NOT EXISTS(SELECT 1 FROM tx_attempt WHERE owner=? AND (state='open' OR receipt_key=?))";
  if(input.id!==null){
   const key=JSON.stringify([p.ownerId,input.kind,input.id]);
   if(!opaque(input.id)||!positive(input.expectedRevision)||!await one(`SELECT 1 AS ok WHERE ${g.sql} AND ${noAttempt} AND EXISTS(SELECT 1 FROM tx_source s JOIN tx_retention t ON t.source_key=s.source_key AND t.owner=s.owner WHERE s.source_key=? AND s.owner=? AND s.kind=? AND s.id=? AND s.revision=? AND t.recipient=? AND t.recovery_epoch=? AND t.allowed=1)`,[...g.args,p.ownerId,receipt,key,p.ownerId,input.kind,input.id,input.expectedRevision,p.recipient,p.recoveryEpoch]))return null;
   return await fresh(r,c)?{id:input.id,deadlineMs:c.scopeExpiresAtMs}:null;
  }
  if(input.operation!=='POST:'+input.kind+':collection'||input.expectedRevision!==null)return null;
  const id=crypto.randomUUID(),key=JSON.stringify([p.ownerId,input.kind,id]);
  const sql=`INSERT INTO tx_retention(source_key,owner,recipient,recovery_epoch,allowed)
   SELECT ?,?,?,?,1 WHERE ${g.sql} AND ${noAttempt}
   AND NOT EXISTS(SELECT 1 FROM tx_source WHERE source_key=?)
   AND (SELECT COUNT(*) FROM tx_retention WHERE owner=? AND recipient=? AND recovery_epoch=? AND CASE WHEN json_valid(source_key) THEN json_extract(source_key,'$[1]') ELSE NULL END=?)<?
   ON CONFLICT DO NOTHING`;
  const a=await db.batch([db.prepare(sql).bind(key,p.ownerId,p.recipient,p.recoveryEpoch,...g.args,p.ownerId,receipt,key,p.ownerId,p.recipient,p.recoveryEpoch,input.kind,cap)]);
  // Lost allocation acknowledgement leaves at most a bounded orphan retention
  // row. Never auto-retry a mutation or purge ambiguous allocations.
  return a.length===1&&a[0]?.success===true&&a[0].meta?.changes===1&&await fresh(r,c)?{id,deadlineMs:c.scopeExpiresAtMs}:null;
 }
 const read:ModuleHandler=async(r,c,id)=>{try{
  const u=new URL(r.url);
  if(r.method!=='GET')return fail('INVALID_INPUT',id);
  if(u.pathname==='/api/v1/productivity/write-status'){
   if(u.search)return fail('INVALID_INPUT',id);
   const writable=await current(r,c)&&await readAdmission(db,c,clock,c.scopeExpiresAtMs,'canonical-only')==='clear'&&await current(r,c);
   // Explicit batch UI admission after reviewed recovery acceptance. Individual
   // owner CRUD remains governed by the same canonical SQL guards and receipts.
   return ok({writable,...(p.migrationRecovery===true?{migrationRecoveryReady:writable}:{})});
  }
  const m=/^\/api\/v1\/(tasks|goals)(?:\/([A-Za-z0-9_-]{1,128}))?$/.exec(u.pathname);
  if(!m)return fail('NOT_FOUND',id);
  let invalid=false;u.searchParams.forEach((_v,k)=>{if(k!=='limit'&&k!=='cursor')invalid=true});
  const limit=parsePageSize(u.searchParams.get('limit')??undefined),cursor=u.searchParams.get('cursor'),target=m[2]??null;
  if(invalid||u.searchParams.getAll('limit').length>1||u.searchParams.getAll('cursor').length>1||limit===null||limit>25||(target!==null&&u.search))return fail('INVALID_INPUT',id);
  if(!await current(r,c))return fail('UNAVAILABLE',id);
  const kind=m[1]==='tasks'?'task' as const:'goal' as const,scope={ownerScope:p.ownerId,kind};
  const storage=createPersistentProductivityRead(db,c,cursorKey,clock);
  const project=(x:import('../modules/productivity/domain').Item)=>({id:x.id,kind:x.kind,title:x.title,due:x.due,priority:x.priority,category:x.category,status:x.status,revision:x.revision,milestones:x.milestones.map(y=>({id:y.id,title:y.title,done:y.done}))});
  if(target!==null){const first=await storage.read(scope,target),second=await storage.read(scope,target);if(!first.ok||!second.ok||JSON.stringify(first)!==JSON.stringify(second)||!await current(r,c))return fail('UNAVAILABLE',id);return second.data?ok(project(second.data),200,second.data.revision):fail('NOT_FOUND',id);}
  const first=await storage.list(scope,limit,cursor),second=await storage.list(scope,limit,cursor);if(!first.ok)return fail(first.code,id);if(!second.ok||JSON.stringify(first)!==JSON.stringify(second)||!await current(r,c))return fail('UNAVAILABLE',id);
  return ok({items:second.data.items.map(project),nextCursor:second.data.nextCursor});
 }catch{return fail('UNAVAILABLE',id)}};
 const mutate:ModuleHandler=async(r,c,id)=>{try{
  const u=new URL(r.url),m=/^\/api\/v1\/(tasks|goals)(?:\/([A-Za-z0-9_-]{1,128}))?$/.exec(u.pathname);
  if(!m||u.search||!(m[2]?['PATCH','DELETE']:['POST']).includes(r.method))return fail('INVALID_INPUT',id);
  if(r.headers.get('Origin')!==p.origin||r.headers.get('X-CSRF-Token')!==c.principal.csrf||!opaque(r.headers.get('Idempotency-Key')))return fail('FORBIDDEN',id);
  if(!await current(r,c))return fail('UNAVAILABLE',id);
  const x=await executeCapturedD1Productivity(db,c,r,clock,schedulerPolicy,c.scopeExpiresAtMs,input=>allocate(r,c,input),false);
  return x.ok&&await current(r,c)?ok(x.data,r.method==='POST'?201:200,x.data.revision):fail('UNAVAILABLE',id);
 }catch{return fail('UNAVAILABLE',id)}};
 const reconcile:ModuleHandler=async(r,c,id)=>{try{
  const u=new URL(r.url),op=r.headers.get('X-PCC-Productivity-Operation'),key=r.headers.get('Idempotency-Key'),m=op===null?null:/^(POST|PATCH|DELETE):(task|goal):([A-Za-z0-9_-]{1,128})$/.exec(op);
  if(r.method!=='POST'||u.pathname!=='/api/v1/productivity/reconcile'||u.search||r.body!==null||!m||op!==m[0]||!opaque(key)||(m[1]==='POST'&&m[3]!=='collection'))return fail('INVALID_INPUT',id);
  if(r.headers.get('Origin')!==p.origin||r.headers.get('X-CSRF-Token')!==c.principal.csrf)return fail('FORBIDDEN',id);
  if(!await current(r,c))return fail('UNAVAILABLE',id);
  const x=await resolveAdmission(db,c,JSON.stringify([p.ownerId,p.recipient,op,key]),clock,c.scopeExpiresAtMs,'canonical-only');
  if(x.status!=='committed'||x.receipt.kind!==m[2]||(m[1]==='POST'?x.receipt.revision!==1:x.receipt.id!==m[3])||!await current(r,c))return fail('UNAVAILABLE',id);
  return ok(x.receipt,200,x.receipt.revision);
 }catch{return fail('UNAVAILABLE',id)}};
 // Reuse validated storage and the approved ordinary-record cap; fence the
 // bounded scan with the primary epoch. No independent restore proof claimed.
 const reminders:ModuleHandler=async(r,c,id)=>{try{
  const u=new URL(r.url),dailyOverview=u.pathname===workspaceOperations.getDailyOverview.path&&!u.search;
  if(p.dueReminders!==true||r.method!=='GET'||!(dailyOverview||u.pathname==='/api/v1/notifications'&&u.search==='?limit=25'))return fail('NOT_FOUND',id);
  const epoch=async()=>{if(!await current(r,c)||await readAdmission(db,c,clock,c.scopeExpiresAtMs,'canonical-only')!=='clear')return null;
   const g=guards(c),a=await db.batch([db.prepare('SELECT mutation_epoch FROM tx_authority WHERE owner=? AND recipient=? AND '+g.sql).bind(p.ownerId,p.recipient,...g.args)]),v=(a[0]?.results?.[0] as {mutation_epoch?:unknown}|undefined)?.mutation_epoch;
   return a.length===1&&a[0]?.success===true&&a[0].results?.length===1&&typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&await fresh(r,c)?v:null;};
  const before=await epoch();if(before===null)return fail('UNAVAILABLE',id);
  const storage=createPersistentProductivityRead(db,c,cursorKey,clock),items:Item[]=[];
  for(const kind of ['task','goal'] as const){let cursor:string|null=null,done=false,seen=0;
   for(let i=0;i<Math.ceil(cap/75);i++){const page=await storage.reminderWindow({ownerScope:p.ownerId,kind},cursor);if(!page.ok||!await fresh(r,c))return fail('UNAVAILABLE',id);seen+=page.data.items.length;if(seen>cap)return fail('UNAVAILABLE',id);items.push(...page.data.items);cursor=page.data.nextCursor;if(cursor===null){done=true;break;}}
   if(!done)return fail('UNAVAILABLE',id);
  }
  if(await epoch()!==before||!await fresh(r,c))return fail('UNAVAILABLE',id);
  const now=clock();return Number.isSafeInteger(now)&&now>=c.requestNowMs&&now<c.scopeExpiresAtMs?ok(dailyOverview?projectDailyOverview(items,now):projectDueReminders(items,now)):fail('UNAVAILABLE',id);
 }catch{return fail('UNAVAILABLE',id)}};
 return Object.freeze({read,mutate,reconcile,...(p.dueReminders===true?{reminders}:{})});
}
export async function ownerPrimaryCursorKey(policy:Policy):Promise<CryptoKey>{
 const bytes=Uint8Array.from(policy.cursorKeyHex.match(/../g)!,v=>parseInt(v,16));
 try{return await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])}finally{bytes.fill(0)}
}
export type OwnerPrimaryProductivityPolicy=Policy;
