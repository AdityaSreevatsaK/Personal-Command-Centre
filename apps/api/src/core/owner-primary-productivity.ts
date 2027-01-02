// Proposed explicit primary-authoritative mode for ordinary tasks/goals only.
// It is NOT an independent recovery proof. Requires separately reviewed owner
// policy and empty/current domain onboarding, never enabled by identity alone.
import type {ApplicationContext,ModuleHandler} from './application';
import type {AdmissionDatabase} from './productivity-admission';
import {canonicalAdmissionRead,canonicalAuthorityRead,resolveAdmission} from './productivity-admission';
import {settleOpenAttempt} from './productivity-settlement';
import {emptyBody} from './empty-body';
import {canonicalProductivityGuard} from './productivity-canonical-guard';
import {noBlockingAttempts} from './productivity-attempt-integrity';
import {executeCapturedD1Productivity} from './productivity-d1';
import {targetRead} from './productivity-d1-batch';
import type {DecodedMutation} from './productivity-command';
import {createPersistentProductivityRead,type RoundGuard,type SealedItems} from '../modules/productivity/read-storage';
import {HTTP_STATUS,parsePageSize,revisionHeader,type ErrorCode} from '../../../../packages/shared-core/contracts';
import type {Item} from '../modules/productivity/domain';
import {classifyDeadline,dailyForm,projectDailyPriorities,DAILY_PRIORITIES_FORM,DAILY_PRIORITIES_PATH,type DailyForm} from '../../../../packages/shared-core/daily-overview';
import {PLANNER_FULL,PLANNER_LIMIT} from '../../../../packages/shared-core/planner-limit';
import type {PilotConfig} from '../auth/pilot-readiness';
import type {PrivateRecordBox} from './private-records';
import {isSealed,keyFits,sealingFrom,sealingRead,taskKeyId} from './task-content';
import {createTaskSealing,TASK_SEALING_PATH} from './task-sealing-route';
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
const cap=PLANNER_LIMIT; // of the tasks, and of the goals, that are not deleted; the scan below reads no more
const isLive="json_type(payload,'$.deleted') IS NOT 'true'";
// A save stores nothing later than this after it began. The page may then take "no record of it" as final
// (docs/modules/gateway.md, How late a save can be stored). The page itself stops waiting no later.
const SAVE_MS=15000;
// The browser refuses a longer reply to a save, so a longer item is left out and read instead.
const replyLimit=4096;
// Only fields the planner shows. Stored scope, generation and deletion stay on the server.
const project=(x:Item)=>({id:x.id,kind:x.kind,title:x.title,due:x.due,priority:x.priority,category:x.category,status:x.status,revision:x.revision,milestones:x.milestones.map(y=>({id:y.id,title:y.title,done:y.done})),...(x.repeat?{repeat:x.repeat}:{})});
function savedReply(data:Readonly<{revision:number}>,item:Item,status:number){
 const body=item.deleted?null:JSON.stringify({ok:true,data,item:project(item)});
 return body!==null&&new TextEncoder().encode(body).length<=replyLimit?new Response(body,{status,headers:{'Content-Type':'application/json',ETag:revisionHeader(data.revision)}}):ok(data,status,data.revision);
}
const schedulerPolicy={maxAttempts:3,maxContinuations:0,leaseMs:1000,maxBackoffMs:60000};
// Deterministic current-date view of validated ordinary rows, never a delivery receipt.
export function projectDueReminders(items:readonly Item[],now:number){
 const due=items.filter(x=>x.status==='open'&&x.deleted===false&&x.due!==null&&['overdue','today'].includes(classifyDeadline(x.due,now)))
  .map(x=>({id:x.id,category:x.kind,title:x.title,due:x.due!,state:classifyDeadline(x.due!,now)==='overdue'?'overdue' as const:'due' as const}))
  .sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:a.category<b.category?-1:a.category>b.category?1:a.id<b.id?-1:a.id>b.id?1:0);
 return {mode:'derived-due-v1' as const,observedAt:new Date(now).toISOString(),total:due.length,items:due.slice(0,25)};
}
// The items whose text a reply needs, decided by readable fields alone. The projections above
// order and count by those fields, so on blank text they already pick the items they will show.
type Named=Readonly<{kind:string;id:string}>;
const remindersText=(items:readonly Item[],now:number):Named[]=>projectDueReminders(items,now).items.map(x=>({kind:x.category,id:x.id}));
function prioritiesText(items:readonly Item[],now:number,form:DailyForm):Named[]{
 const p=projectDailyPriorities(items,now,form);
 // Whether an item due by then still has an unfinished milestone, which is counted too, is part
 // of its text. The third form lists all of these anyway; the earlier two open no more than it.
 return [...p.overdue.items,...p.today.items,...p.upcoming.items,...(p.done?.items??[]),...items.filter(x=>x.status==='open'&&x.due!==null&&classifyDeadline(x.due,now)!=='later')];
}
export function createOwnerPrimaryProductivity(db:AdmissionDatabase,policy:Policy,cursorKey:CryptoKey,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number=Date.now,box:PrivateRecordBox|null=null):Readonly<{read:ModuleHandler;mutate:ModuleHandler;reconcile:ModuleHandler;reminders?:ModuleHandler}>{
 const p=Object.freeze({...policy});
 const scope=[p.ownerId,p.recipient,p.authorityEpoch,p.recoveryEpoch,p.configRevision];
 const matches=(c:ApplicationContext)=>c.principal.kind==='owner'&&c.principal.revoked===false&&c.principal.ownerId===p.ownerId&&c.recipientScope===p.recipient&&c.authorityEpoch===p.authorityEpoch&&c.recoveryEpoch===p.recoveryEpoch&&c.configRevision===p.configRevision;
 const identity=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
 // The application has just resolved this context. Until something is read, asking again
 // would only repeat that answer, so a handler starts from these local checks.
 const admitted=(r:Request,c:ApplicationContext,now=clock())=>!r.signal.aborted&&new URL(r.url).origin===p.origin&&matches(c)&&Number.isSafeInteger(now)&&now>=c.requestNowMs&&now<c.scopeExpiresAtMs;
 async function fresh(r:Request,c:ApplicationContext){
  if(!admitted(r,c))return false;
  const n=await resolve(r),now=clock();
  return !!n&&matches(n)&&identity(n)===identity(c)&&!r.signal.aborted&&Number.isSafeInteger(now)&&now>=c.requestNowMs&&now<c.scopeExpiresAtMs;
 }
 type Outcome=Awaited<ReturnType<AdmissionDatabase['batch']>>[number]|undefined;
 const holds=(x:Outcome)=>x?.success===true&&x.results?.length===1&&(x.results[0] as {ok?:unknown})?.ok===1;
 function guards(c:ApplicationContext){const g=canonicalProductivityGuard(c,c.scopeExpiresAtMs);return {sql:ownerGuard+' AND '+g.sql,args:[...scope,...g.args]}}
 // Every present ordinary source must have current retention; absence here is
 // only the primary view, never proof of completeness after storage rollback.
 function retainedGuards(c:ApplicationContext){const g=guards(c);return {sql:g.sql+` AND NOT EXISTS(SELECT 1 FROM tx_source s WHERE s.owner=? AND s.kind IN('task','goal') AND NOT EXISTS(SELECT 1 FROM tx_retention t WHERE t.source_key=s.source_key AND t.owner=s.owner AND t.recipient=? AND t.recovery_epoch=? AND t.allowed=1))`,args:[...g.args,p.ownerId,p.recipient,p.recoveryEpoch]}}
 const retained=(c:ApplicationContext)=>{const g=retainedGuards(c);return db.prepare('SELECT 1 AS ok WHERE '+g.sql).bind(...g.args)};
 // The proof after an operation, asked for only once its answer has arrived and before
 // anything is released. The two parts do not depend on each other, so they run together.
 async function released(r:Request,c:ApplicationContext){
  if(!admitted(r,c))return false;
  const [guard,same]=await Promise.all([db.batch([retained(c)]),fresh(r,c)]);return guard.length===1&&holds(guard[0])&&same;
 }
 // For a planner read: the same guard in the transaction that reads the rows.
 const roundGuard=(c:ApplicationContext):RoundGuard=>({statements:[retained(c)],accept:results=>results.length===1&&holds(results[0])});
 // Asked only after the first batch or the reservation has turned this save away, so this
 // request stores nothing, whatever this later read finds. 412: the item has a newer version.
 // 409: any other cause, most often an unsettled change, which may have settled since. A key
 // that was used, or a guard that fails here, stays the same answer as an unknown result.
 // `open`: an attempt is in the way, and this save may settle it and ask once more.
 // `full`: there is no room for what this save adds, so trying again cannot help.
 type Refusal=Readonly<{code:ErrorCode;open:boolean;full:boolean}>;
 type Condition=Readonly<{sql:string;args:readonly (string|number)[]}>;
 async function refusal(c:ApplicationContext,input:Input,sourceKey:string,receipt:string,room:Condition):Promise<Refusal|null>{
  const g=retainedGuards(c),[found]=await db.batch([db.prepare(`SELECT (SELECT revision FROM tx_source WHERE source_key=? AND owner=?) AS revision,EXISTS(SELECT 1 FROM tx_attempt WHERE owner=? AND state='open') AS open,NOT(${room.sql}) AS full WHERE ${g.sql} AND NOT EXISTS(SELECT 1 FROM tx_attempt WHERE receipt_key=?) AND NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)`).bind(sourceKey,p.ownerId,p.ownerId,...room.args,...g.args,receipt,receipt)]);
  const row=found?.success===true&&found.results?.length===1?found.results[0] as {revision?:unknown;open?:unknown;full?:unknown}:null;if(!row)return null;
  return input.expectedRevision!==null&&positive(row.revision)&&row.revision>input.expectedRevision?{code:'PRECONDITION_FAILED',open:false,full:false}:{code:'CONFLICT',open:row.open===1,full:row.full===1};
 }
 // One transaction checks the authority and reads what the save is planned from.
 // The reservation, the commit and the finalisation each check it again in SQL.
 async function allocate(r:Request,c:ApplicationContext,input:Input,deadlineMs:number,refuse:(why:Refusal|null)=>void){
  if(!admitted(r,c)||input.ownerScope!==p.ownerId||(input.kind!=='task'&&input.kind!=='goal')||!opaque(input.key))return null;
  const g=retainedGuards(c),receipt=JSON.stringify([p.ownerId,p.recipient,input.operation,input.key]),authority=canonicalAuthorityRead(db,c,clock,deadlineMs);
  // The same admission rule as the reservation, asked here so a blocked add leaves no retention row behind.
  const noAttempt=`NOT EXISTS(SELECT 1 FROM tx_attempt WHERE receipt_key=?) AND ${noBlockingAttempts()}`;
  if(!authority||(input.id===null?input.operation!=='POST:'+input.kind+':collection'||input.expectedRevision!==null:!opaque(input.id)||!positive(input.expectedRevision)))return null;
  // Turned away with the rest when the key is missing or is not the one the stored text needs.
  const fits=keyFits(p.ownerId,box&&await taskKeyId(box));
  const id=input.id??crypto.randomUUID(),key=JSON.stringify([p.ownerId,input.kind,id]);
  const target=targetRead(db,{owner:p.ownerId,recipient:p.recipient,receiptKey:receipt,sourceKey:key,recoveryEpoch:p.recoveryEpoch});
  // Room for one more, for an add and for putting back a deleted item. The reservation asks again, and no
  // other save can come between that and the commit, so the limit is exact.
  const room=`(SELECT COUNT(*) FROM tx_source WHERE owner=? AND kind=? AND ${isLive})<?`,roomArgs=[p.ownerId,input.kind,cap];
  const condition:Condition=input.id===null?{sql:room,args:roomArgs}:{sql:`(EXISTS(SELECT 1 FROM tx_source WHERE source_key=? AND ${isLive}) OR ${room})`,args:[key,...roomArgs]};
  const turnedAway=async()=>refuse(await refusal(c,input,key,receipt,condition));
  const first=input.id!==null
   ?db.prepare(`SELECT 1 AS ok WHERE ${g.sql} AND EXISTS(SELECT 1 FROM tx_source s JOIN tx_retention t ON t.source_key=s.source_key AND t.owner=s.owner WHERE s.source_key=? AND s.owner=? AND s.kind=? AND s.id=? AND s.revision=? AND t.recipient=? AND t.recovery_epoch=? AND t.allowed=1) AND ${condition.sql} AND ${fits.sql} AND ${noAttempt}`).bind(...g.args,key,p.ownerId,input.kind,id,input.expectedRevision,p.recipient,p.recoveryEpoch,...condition.args,...fits.args,receipt,p.ownerId)
   // Lost allocation acknowledgement leaves at most a bounded orphan retention
   // row. Never auto-retry a mutation or purge ambiguous allocations.
   :db.prepare(`INSERT INTO tx_retention(source_key,owner,recipient,recovery_epoch,allowed)
   SELECT ?,?,?,?,1 WHERE ${g.sql}
   AND NOT EXISTS(SELECT 1 FROM tx_source WHERE source_key=?)
   AND ${condition.sql} AND ${fits.sql} AND ${noAttempt}
   ON CONFLICT DO NOTHING`).bind(key,p.ownerId,p.recipient,p.recoveryEpoch,...g.args,key,...condition.args,...fits.args,receipt,p.ownerId);
  for(let settled=false;;settled=true){
   const [allowed,on,...rest]=await db.batch([first,db.prepare(sealingRead).bind(),...authority.statements,...target.statements]);
   if(input.id===null?allowed?.success===true&&allowed.meta?.changes===1:holds(allowed)){
    const known=authority.accept(rest.slice(0,2)),rows=target.decode(rest.slice(2)),payload=rows.source?.payload,sealing=sealingFrom(on)||typeof payload==='string'&&isSealed(JSON.parse(payload));
    return known&&await fresh(r,c)?{id,deadlineMs,authority:known,target:rows,box,sealing,condition,turnedAway}:null;
   }
   const why=await refusal(c,input,key,receipt,condition);
   // An earlier save broke off, or is still on its way. Settle it, then ask once more.
   if(settled||!why?.open||!await settleOpenAttempt(db,c,deadlineMs)||!admitted(r,c)){refuse(why);return null;}
  }
 }
 const sealing=createTaskSealing({db,box,owner:p.ownerId,origin:p.origin,guard:retainedGuards,admitted:(r,c)=>admitted(r,c),released});
 const read:ModuleHandler=async(r,c,id)=>{try{
  const u=new URL(r.url);
  if(r.method!=='GET')return fail('INVALID_INPUT',id);
  if(u.pathname===DAILY_PRIORITIES_PATH){
   if(u.search)return fail('INVALID_INPUT',id);
   const form=dailyForm(r.headers.get(DAILY_PRIORITIES_FORM));
   const result=await scanCurrentProductivity(r,c,(items,now)=>prioritiesText(items,now,form));
   return result?ok(projectDailyPriorities(result.items,result.now,form)):fail('UNAVAILABLE',id);
  }
  if(u.pathname===TASK_SEALING_PATH)return sealing(r,c,id);
  if(u.pathname==='/api/v1/productivity/write-status'){
   if(u.search)return fail('INVALID_INPUT',id);
   const g=retainedGuards(c),fits=keyFits(p.ownerId,box&&await taskKeyId(box)),savable=db.prepare(`SELECT 1 AS ok WHERE ${g.sql} AND ${fits.sql}`).bind(...g.args,...fits.args);
   const clear=canonicalAdmissionRead(c,c.scopeExpiresAtMs),state=admitted(r,c)?await db.batch([savable,db.prepare(clear.sql).bind(...clear.args)]):[];
   const admission=state[1],found=admission?.success===true&&admission.results?.length===1?admission.results[0] as {clear?:unknown;open?:unknown}:null,writable=state.length===2&&holds(state[0])&&found?.clear===1&&await released(r,c);
   // Explicit batch UI admission after reviewed recovery acceptance. Individual
   // owner CRUD remains governed by the same canonical SQL guards and receipts. A batch still
   // waits while any attempt is open: an ordinary save settles that, an import must not.
   return ok({writable,...(p.migrationRecovery===true?{migrationRecoveryReady:writable&&found?.open===0}:{})});
  }
  const m=/^\/api\/v1\/(tasks|goals)(?:\/([A-Za-z0-9_-]{1,128}))?$/.exec(u.pathname);
  if(!m)return fail('NOT_FOUND',id);
  let invalid=false;u.searchParams.forEach((_v,k)=>{if(k!=='limit'&&k!=='cursor')invalid=true});
  const limit=parsePageSize(u.searchParams.get('limit')??undefined),cursor=u.searchParams.get('cursor'),target=m[2]??null;
  if(invalid||u.searchParams.getAll('limit').length>1||u.searchParams.getAll('cursor').length>1||limit===null||limit>25||(target!==null&&u.search))return fail('INVALID_INPUT',id);
  if(!admitted(r,c))return fail('UNAVAILABLE',id);
  const kind=m[1]==='tasks'?'task' as const:'goal' as const,scope={ownerScope:p.ownerId,kind};
  const storage=createPersistentProductivityRead(db,c,cursorKey,clock,box);
  // The rows and the authority they need come from one transaction, so nothing can change between two reads of them.
  if(target!==null){const found=await storage.read(scope,target,roundGuard(c));if(!found.ok||!await released(r,c))return fail('UNAVAILABLE',id);return found.data?ok(project(found.data),200,found.data.revision):fail('NOT_FOUND',id);}
  const page=await storage.list(scope,limit,cursor,roundGuard(c));if(!page.ok&&page.code==='UNAVAILABLE'||!await released(r,c))return fail('UNAVAILABLE',id);if(!page.ok)return fail(page.code,id);
  return ok({items:page.data.items.map(project),nextCursor:page.data.nextCursor});
 }catch{return fail('UNAVAILABLE',id)}};
 const mutate:ModuleHandler=async(r,c,id)=>{try{
  const u=new URL(r.url),m=/^\/api\/v1\/(tasks|goals)(?:\/([A-Za-z0-9_-]{1,128}))?$/.exec(u.pathname);
  if(u.pathname===TASK_SEALING_PATH)return sealing(r,c,id);
  if(!m||u.search||!(m[2]?['PATCH','DELETE']:['POST']).includes(r.method))return fail('INVALID_INPUT',id);
  if(r.headers.get('Origin')!==p.origin||r.headers.get('X-CSRF-Token')!==c.principal.csrf||!opaque(r.headers.get('Idempotency-Key')))return fail('FORBIDDEN',id);
  if(!admitted(r,c))return fail('UNAVAILABLE',id);
  const refused:{why:Refusal|null}={why:null},deadlineMs=Math.min(c.scopeExpiresAtMs,clock()+SAVE_MS);
  const x=await executeCapturedD1Productivity(db,c,r,clock,schedulerPolicy,deadlineMs,input=>allocate(r,c,input,deadlineMs,why=>{refused.why=why;}),false);
  if(!x.ok&&refused.why===null||!await released(r,c))return fail('UNAVAILABLE',id);
  if(x.ok)return savedReply(x.data,x.item,r.method==='POST'?201:200);
  const answer=fail(refused.why?.code??'UNAVAILABLE',id);if(refused.why?.full)answer.headers.set('X-PCC-Reason',PLANNER_FULL);return answer;
 }catch{return fail('UNAVAILABLE',id)}};
 // For a save without a receipt: whether the server is sure that nothing of it is stored now. It may still
 // be on its way, so only the page, which knows when it sent the save, can call this final. `reserved`:
 // the save did arrive. One that was stored, with its receipt gone, stays an unknown result.
 async function unrecorded(c:ApplicationContext,receipt:string):Promise<Readonly<{recorded:false;reserved:boolean}>|null>{
  const g=retainedGuards(c),[found]=await db.batch([db.prepare(`SELECT (SELECT execution_used FROM tx_attempt WHERE receipt_key=?) AS used WHERE ${g.sql} AND NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)`).bind(receipt,...g.args,receipt)]);
  const row=found?.success===true&&found.results?.length===1?found.results[0] as {used?:unknown}:null;
  return row&&(row.used===null||row.used===0)?{recorded:false,reserved:row.used===0}:null;
 }
 const reconcile:ModuleHandler=async(r,c,id)=>{try{
  const u=new URL(r.url),op=r.headers.get('X-PCC-Productivity-Operation'),key=r.headers.get('Idempotency-Key'),m=op===null?null:/^(POST|PATCH|DELETE):(task|goal):([A-Za-z0-9_-]{1,128})$/.exec(op);
  if(r.method!=='POST'||u.pathname!=='/api/v1/productivity/reconcile'||u.search||!m||op!==m[0]||!opaque(key)||(m[1]==='POST'&&m[3]!=='collection')||!await emptyBody(r))return fail('INVALID_INPUT',id);
  if(r.headers.get('Origin')!==p.origin||r.headers.get('X-CSRF-Token')!==c.principal.csrf)return fail('FORBIDDEN',id);
  if(!admitted(r,c)||!holds((await db.batch([retained(c)]))[0]))return fail('UNAVAILABLE',id);
  const receipt=JSON.stringify([p.ownerId,p.recipient,op,key]),x=await resolveAdmission(db,c,receipt,clock,c.scopeExpiresAtMs,'canonical-only');
  if(x.status!=='committed'){const none=await unrecorded(c,receipt);return none&&await released(r,c)?ok(none):fail('UNAVAILABLE',id);}
  if(x.receipt.kind!==m[2]||(m[1]==='POST'?x.receipt.revision!==1:x.receipt.id!==m[3])||!await released(r,c))return fail('UNAVAILABLE',id);
  return ok(x.receipt,200,x.receipt.revision);
 }catch{return fail('UNAVAILABLE',id)}};
 // One shared bounded scan for current reminders and homepage priorities.
 // Every page shares one D1 transaction with the owner, session, retention and
 // admission guards and the mutation epoch, so a page is never read apart from
 // its authority. The epoch must match on every page and in the final recheck.
 // Opening every sealed item would cost too much CPU, so only those named by `text` are opened.
 async function scanCurrentProductivity(r:Request,c:ApplicationContext,text:(items:readonly Item[],now:number)=>readonly Named[]):Promise<{items:Item[];now:number}|null>{
  if(!admitted(r,c))return null;
  const g=retainedGuards(c),clear=canonicalAdmissionRead(c,c.scopeExpiresAtMs);let epoch:number|null=null;
  const guard:RoundGuard={
   statements:[db.prepare('SELECT mutation_epoch FROM tx_authority WHERE owner=? AND recipient=? AND '+g.sql).bind(p.ownerId,p.recipient,...g.args),db.prepare(clear.sql).bind(...clear.args)],
   accept(results){
    if(results.length!==2||results.some(x=>x.success!==true||x.results?.length!==1))return false;
    const v=(results[0]?.results?.[0] as {mutation_epoch?:unknown}|undefined)?.mutation_epoch,admitted=(results[1]?.results?.[0] as {clear?:unknown}|undefined)?.clear;
    if(admitted!==1||typeof v!=='number'||!Number.isSafeInteger(v)||v<0||(epoch!==null&&epoch!==v))return false;
    epoch=v;return true;
   }
  };
  const storage=createPersistentProductivityRead(db,c,cursorKey,clock,box),items:Item[]=[],sealed:SealedItems=new Map();
  const remaining=new Map<'task'|'goal',string|null>([['task',null],['goal',null]]),counts={task:0,goal:0};
  for(let round=0;round<Math.ceil(cap/75)&&remaining.size;round++){
   const page=await storage.reminderRound([...remaining].map(([kind,next])=>({scope:{ownerScope:p.ownerId,kind},next})),guard,sealed);
   if(!page.ok||page.data.length!==remaining.size)return null;
   for(const {kind,page:result} of page.data){
    if(!remaining.has(kind))return null;
    counts[kind]+=result.items.length;if(counts[kind]>cap)return null;
    items.push(...result.items);if(result.nextCursor===null)remaining.delete(kind);else remaining.set(kind,result.nextCursor);
   }
  }
  if(remaining.size)return null;
  // As in released(): two independent proofs after the last page, so they run together.
  const [last,same]=await Promise.all([db.batch([...guard.statements]),fresh(r,c)]);if(!guard.accept(last)||!same)return null;
  const now=clock(),current=(at:number)=>!r.signal.aborted&&Number.isSafeInteger(at)&&at>=now&&at<c.scopeExpiresAtMs;
  if(now<c.requestNowMs||!current(now))return null;
  if(!sealed.size)return {items,now};
  const key=(x:Named)=>x.kind+':'+x.id,needed=new Set(text(items,now).map(key));
  const opened=await Promise.all(items.map(x=>needed.has(key(x))?sealed.get(x)?.()??x:x));
  return current(clock())?{items:opened,now}:null;
 }
 const reminders:ModuleHandler=async(r,c,id)=>{try{
  const u=new URL(r.url);if(p.dueReminders!==true||r.method!=='GET'||u.pathname!=='/api/v1/notifications'||u.search!=='?limit=25')return fail('NOT_FOUND',id);
  const result=await scanCurrentProductivity(r,c,remindersText);return result?ok(projectDueReminders(result.items,result.now)):fail('UNAVAILABLE',id);
 }catch{return fail('UNAVAILABLE',id)}};
 return Object.freeze({read,mutate,reconcile,...(p.dueReminders===true?{reminders}:{})});
}
export async function ownerPrimaryCursorKey(policy:Policy):Promise<CryptoKey>{
 const bytes=Uint8Array.from(policy.cursorKeyHex.match(/../g)!,v=>parseInt(v,16));
 try{return await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])}finally{bytes.fill(0)}
}
export type OwnerPrimaryProductivityPolicy=Policy;
