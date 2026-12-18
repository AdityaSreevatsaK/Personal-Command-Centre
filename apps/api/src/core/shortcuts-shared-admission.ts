// Allocated gateway variant of the existing owner-wide ledger. No route, DDL,
// caller SQL, default proof provider or alternate receipt store.
import type {ApplicationContext} from './application';
import type {AdmissionDatabase} from './productivity-admission';
import {canonicalProductivityGuard} from './productivity-canonical-guard';
import {noBlockingAttempts,validDigest} from './productivity-attempt-integrity';
import {deriveOwnerPrincipal} from '../security/session-guard';
import {createShortcutPreferences,bindingKey,sourceKey,type Binding,type Plan,type Row,type Ref,type SharedGuard,type Outcome,type Command} from '../modules/gateway/shortcut-preferences';
type V=string|number|null;
type Pred=Readonly<{sql:string;args:readonly V[]}>;
type ViewRow=Readonly<{id:string;kind:'link'|'category';revision:number;categoryId:string|null;approved:number}>;
type Snapshot=Readonly<{row:Row;view:readonly ViewRow[];directory:readonly Ref[]}>;
type Attempt=Readonly<{key:string;digest:string;expected:number;revision:number;capture:string|null}>;
type Authority=Readonly<{session:string;authority:string;mutation_epoch:number}>;
export type ShortcutProofQuery=Readonly<{phase:'read'|'reserve'|'execute'|'receipt';viewKey:string;sourceKey:string;attempt:Attempt|null;before:Row;after:Row;directory:readonly ViewRow[];bindingDigest:string}>;
export type ShortcutSharedProof=Readonly<{bindingDigest:string;policyId:string;observedAtMs:number;expiresAtMs:number}>;
export interface ShortcutSharedProofPort {
 // Must independently verify complete retained view, metadata/source, and exact
 // original capture and receipt/effect identity for the phase. No DB echo.
 currentView(context:ApplicationContext,signal:AbortSignal):Promise<string|null>;
 prove(context:ApplicationContext,query:ShortcutProofQuery,signal:AbortSignal):Promise<ShortcutSharedProof|null>;
}
const KIND='gateway-shortcuts',OP='PUT:gateway-shortcuts:preferences',TARGET='preferences';
const int=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,k:string[]):x is Record<string,unknown>=>obj(x)&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const pred=(sql:string,args:readonly V[]=[]):Pred=>({sql,args});
function all(...p:Pred[]):Pred{if(!p.length)return pred('1');if(p.length===1)return p[0]!;const n=Math.floor(p.length/2),a=all(...p.slice(0,n)),b=all(...p.slice(n));return pred('('+a.sql+') AND ('+b.sql+')',[...a.args,...b.args]);}
const hash=async(x:unknown)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),v=>v.toString(16).padStart(2,'0')).join('');
const binding=(c:ApplicationContext):Binding=>Object.freeze({ownerId:c.principal.ownerId,sessionId:c.principal.sessionId,issuer:c.principal.issuer,subject:c.principal.subject,sessionExpiresAtMs:c.principal.expiresAtMs,recipientScope:c.recipientScope,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,requestNowMs:c.requestNowMs,expiresAtMs:c.scopeExpiresAtMs});
const contextKey=(b:ApplicationContext)=>JSON.stringify([bindingKey(binding(b)),b.principal.kind,b.principal.revoked,b.principal.csrf]);
const ref=(x:unknown):x is Ref=>exact(x,['id','revision'])&&opaque(x.id)&&int(x.revision);
function parseRefs(raw:unknown,max:number):Ref[]|null{if(typeof raw!=='string'||raw.length>65536)return null;const a:unknown=JSON.parse(raw);if(!Array.isArray(a)||a.length>max||!a.every(ref)||new Set(a.map(x=>x.id)).size!==a.length||JSON.stringify(a.map(x=>({id:x.id,revision:x.revision})))!==raw)return null;return a;}
function validRow(x:unknown):x is Row{return exact(x,['revision','favourites','recent'])&&int(x.revision)&&parseRefs(x.favourites,300)!==null&&parseRefs(x.recent,20)!==null;}
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const validCommand=(x:unknown):x is Command=>exact(x,['kind'])&&x.kind==='clear-recent'||exact(x,['kind','link'])&&(x.kind==='launch'||x.kind==='toggle-favourite')&&ref(x.link);
function expectedAfter(row:Row,refs:readonly Ref[],c:Command):Row|null{
 const present=(r:Ref)=>refs.some(x=>x.id===r.id&&x.revision===r.revision);
 let f=parseRefs(row.favourites,300)!.filter(present),r=parseRefs(row.recent,20)!.filter(present);
 if(c.kind==='clear-recent')r=[];else{const l=c.link;if(!present(l))return null;if(c.kind==='toggle-favourite')f=f.some(x=>x.id===l.id)?f.filter(x=>x.id!==l.id):[...f,l];else r=[l,...r.filter(x=>x.id!==l.id)].slice(0,20);}
 const favourites=JSON.stringify(f),recent=JSON.stringify(r),revision=row.revision+Number(favourites!==row.favourites||recent!==row.recent);
 return int(revision)?{revision,favourites,recent}:null;
}
// Bound inventory: exact sorted IDs/revisions/category structure, no labels or URLs.
// Every row is retained and approved, or appears as a denied sentinel; never omitted.
const VIEW=`(SELECT COALESCE(json_group_array(json_object('id',id,'kind',kind,'revision',revision,'categoryId',category_id,'approved',approved)),'[]') FROM (SELECT g.id,g.kind,g.revision,g.category_id,CASE WHEN g.visibility='approved' AND EXISTS(SELECT 1 FROM tx_retention t WHERE t.source_key=json_array(g.owner_id,'gateway-'||g.kind,g.id) AND t.owner=g.owner_id AND t.recipient=? AND t.recovery_epoch=? AND t.allowed=1) THEN 1 ELSE 0 END AS approved FROM gateway_directory_rows g WHERE g.owner_id=? ORDER BY g.id COLLATE BINARY LIMIT 331))`;
function decodeView(raw:unknown):readonly ViewRow[]|null{
 if(typeof raw!=='string'||raw.length>131072)return null;const a:unknown=JSON.parse(raw);if(!Array.isArray(a)||a.length>330)return null;
 const out:ViewRow[]=[],ids=new Set<string>();let previous='';for(const v of a){if(!exact(v,['id','kind','revision','categoryId','approved'])||!opaque(v.id)||v.id<=previous||ids.has(v.id)||!int(v.revision)||v.approved!==1||(v.kind!=='link'&&v.kind!=='category')||(v.kind==='category'?v.categoryId!==null:!opaque(v.categoryId)))return null;previous=v.id;ids.add(v.id);out.push(Object.freeze({id:v.id,kind:v.kind,revision:v.revision,categoryId:v.categoryId as string|null,approved:1}));}
 if(out.filter(v=>v.kind==='link').length>300||out.filter(v=>v.kind==='category').length>30||out.some(v=>v.kind==='link'&&!out.some(c=>c.kind==='category'&&c.id===v.categoryId))||JSON.stringify(out)!==raw)return null;return Object.freeze(out);
}
const meta=(revision:number)=>JSON.stringify({kind:KIND,targetId:TARGET,revision});
const receipt=(key:string,digest:string,revision:number)=>JSON.stringify({recordKey:key,digest,data:{kind:KIND,revision}});
export function createShortcutsSharedPort(db:AdmissionDatabase,input:ApplicationContext,proofs:ShortcutSharedProofPort,current:()=>Promise<ApplicationContext|null>,clock:()=>number,signal:AbortSignal){
 const ctx=structuredClone(input),b=binding(ctx),owner=b.ownerId,source=sourceKey(b),viewArgs=[b.recipientScope,b.recoveryEpoch,owner] as const;
 const statement=(sql:string,args:readonly V[]=[])=>{if(args.length>100)throw Error('D1 bind bound');return db.prepare(sql).bind(...args);};
 async function one(sql:string,args:readonly V[]=[]){const r=await db.batch([statement(sql,args)]);return r.length===1&&r[0]?.success===true&&r[0].results?.length===1&&obj(r[0].results[0])?r[0].results[0]:null;}
 async function changed(sql:string,args:readonly V[]){const r=await db.batch([statement(sql,args)]);return r.length===1&&r[0]?.success===true&&r[0].meta?.changes===1;}
 let fixedView:string|null=null;
 async function fresh(deadline=b.expiresAtMs){if(signal.aborted)return false;const c=await current(),now=clock();return !!c&&!signal.aborted&&int(now,0)&&now>=b.requestNowMs&&now<deadline&&c.requestNowMs>=b.requestNowMs&&c.requestNowMs<=now&&contextKey(c)===contextKey(ctx);}
 async function viewFresh(deadline=b.expiresAtMs){if(!await fresh(deadline))return false;const v=await proofs.currentView(ctx,signal);if(!opaque(v)||!await fresh(deadline))return false;if(fixedView===null)fixedView=v;return fixedView===v;}
 const retention=pred('EXISTS(SELECT 1 FROM tx_retention WHERE source_key=? AND owner=? AND recipient=? AND recovery_epoch=? AND allowed=1)',[source,owner,b.recipientScope,b.recoveryEpoch]);
 const sourceAt=(revision:number)=>pred('EXISTS(SELECT 1 FROM tx_source WHERE source_key=? AND owner=? AND kind=\'gateway-shortcuts\' AND id=\'preferences\' AND revision=? AND generation IS NULL AND payload=?)',[source,owner,revision,meta(revision)]);
 const noOthers=(key?:string)=>pred(noBlockingAttempts(key!==undefined),key===undefined?[owner]:[owner,key]);
 const rowAt=(s:Snapshot,row=s.row)=>all(pred('EXISTS(SELECT 1 FROM gateway_shortcut_preferences WHERE owner_id=? AND revision=? AND favourites=? AND recent=?)',[owner,row.revision,row.favourites,row.recent]),pred(VIEW+'=?',[...viewArgs,JSON.stringify(s.view)]));
 async function snapshot(deadline=b.expiresAtMs):Promise<Snapshot|null>{
  if(!await viewFresh(deadline))return null;const g=all(canonicalProductivityGuard(ctx,deadline),retention,pred("EXISTS(SELECT 1 FROM tx_source s WHERE s.source_key=? AND s.owner=? AND s.kind='gateway-shortcuts' AND s.id='preferences' AND s.generation IS NULL AND s.revision=gateway_shortcut_preferences.revision AND s.payload=json_object('kind','gateway-shortcuts','targetId','preferences','revision',s.revision))",[source,owner]));
  const x=await one('SELECT revision,CASE WHEN length(CAST(favourites AS BLOB))<=65536 THEN favourites END AS favourites,CASE WHEN length(CAST(recent AS BLOB))<=65536 THEN recent END AS recent,'+VIEW+' AS directory FROM gateway_shortcut_preferences WHERE owner_id=? AND ('+g.sql+')',[...viewArgs,owner,...g.args]);
  if(!x||!await viewFresh(deadline))return null;const row={revision:x.revision,favourites:x.favourites,recent:x.recent},view=decodeView(x.directory);if(!validRow(row)||!view)return null;
  return Object.freeze({row:Object.freeze(row),view,directory:Object.freeze(view.filter(v=>v.kind==='link').map(v=>Object.freeze({id:v.id,revision:v.revision})))});
 }
 async function authority(deadline:number):Promise<Authority|null>{
  if(!await fresh(deadline))return null;const r=await one('SELECT session,authority,mutation_epoch FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND enabled=1 AND reconciled=1',[owner,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision]);
  if(!r||typeof r.session!=='string'||typeof r.authority!=='string'||new TextEncoder().encode(r.session).length>4096||new TextEncoder().encode(r.authority).length>4096||!int(r.mutation_epoch,0)||r.mutation_epoch>=Number.MAX_SAFE_INTEGER)return null;
  const a=JSON.parse(r.authority),s=JSON.parse(r.session),p=deriveOwnerPrincipal(s,a,null,clock());if(a.authorityEpoch!==b.authorityEpoch||!p||p.ownerId!==owner||p.sessionId!==b.sessionId||p.issuer!==b.issuer||p.subject!==b.subject||p.expiresAtMs!==b.sessionExpiresAtMs||p.csrf!==ctx.principal.csrf||!await fresh(deadline))return null;
  return Object.freeze({session:r.session,authority:r.authority,mutation_epoch:r.mutation_epoch});
 }
 function base(a:Authority,epoch:number,deadline:number){return all(canonicalProductivityGuard(ctx,deadline),retention,pred('EXISTS(SELECT 1 FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND session=? AND authority=? AND mutation_epoch=? AND enabled=1 AND reconciled=1)',[owner,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,a.session,a.authority,epoch]));}
 async function prove(phase:ShortcutProofQuery['phase'],s:Snapshot,after:Row,attempt:Attempt|null,limit:number,policy?:string){
  if(!await viewFresh(limit)||!fixedView)return null;
  const fields=Object.freeze({phase,viewKey:fixedView,sourceKey:source,attempt,before:s.row,after,directory:s.view});
  const bindingDigest=await hash(['pcc-shortcut-proof-v1',bindingKey(b),b.requestNowMs,fields]);
  if(!await viewFresh(limit))return null;const start=clock(),raw=await proofs.prove(ctx,Object.freeze({...fields,bindingDigest}),signal),end=clock();
  if(!exact(raw,['bindingDigest','policyId','observedAtMs','expiresAtMs'])||raw.bindingDigest!==bindingDigest||!opaque(raw.policyId)||(policy!==undefined&&raw.policyId!==policy)||!int(raw.observedAtMs,0)||raw.observedAtMs<start||raw.observedAtMs>end||!int(raw.expiresAtMs)||raw.expiresAtMs<=end)return null;
  const deadline=Math.min(limit,raw.expiresAtMs);return await viewFresh(deadline)?Object.freeze({bindingDigest,policyId:raw.policyId,observedAtMs:raw.observedAtMs,deadline}):null;
 }
 const rk=(key:string)=>JSON.stringify([owner,b.recipientScope,OP,key]);
 const unresolved=(attemptKey:string):Outcome=>({attemptKey,outcome:'unresolved'});
 const attemptAt=(a:Attempt,originalEpoch:number,state:'open'|'committed',used:number)=>pred('EXISTS(SELECT 1 FROM tx_attempt WHERE receipt_key=? AND owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND kind=\'gateway-shortcuts\' AND target_id=\'preferences\' AND operation=? AND idem_key=? AND digest=? AND expected_revision=? AND capture_binding_digest=? AND state=? AND execution_used=? AND finality_id IS NULL AND finality_digest IS NULL AND scheduled_capture IS NULL AND scheduled_settlement IS NULL)',[rk(a.key),owner,b.recipientScope,originalEpoch,b.recoveryEpoch,OP,a.key,a.digest,a.expected,a.capture,state,used]);
 const evidence=(a:Attempt)=>pred('EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=? AND owner=? AND recipient=? AND source_key=? AND digest=? AND payload=?)',[rk(a.key),owner,b.recipientScope,source,a.digest,receipt(rk(a.key),a.digest,a.revision)]);
 const absent=(key:string)=>pred('NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)',[key]);
 const marker=(n:1|3|4,p:Pred)=>statement('INSERT INTO tx_batch_guard(id,ok) VALUES('+n+',CASE WHEN ('+p.sql+') THEN 1 ELSE 0 END)',p.args);
 async function resolve(key:string,limit=b.expiresAtMs,policy?:string):Promise<Outcome>{
  try{if(!opaque(key)||!await viewFresh(limit))return unresolved(key);const g=canonicalProductivityGuard(ctx,limit),recordKey=rk(key);
   const x=await one('SELECT a.authority_epoch,a.expected_revision,a.digest,a.capture_binding_digest,a.state,r.payload FROM tx_attempt a JOIN tx_receipt r ON r.record_key=a.receipt_key AND r.owner=a.owner AND r.recipient=a.recipient AND r.digest=a.digest AND r.source_key=? WHERE a.receipt_key=? AND a.owner=? AND a.recipient=? AND a.recovery_epoch=? AND a.authority_epoch<=? AND a.kind=\'gateway-shortcuts\' AND a.operation=? AND a.target_id=\'preferences\' AND a.idem_key=? AND a.execution_used=1 AND a.state IN(\'open\',\'committed\') AND a.finality_id IS NULL AND a.finality_digest IS NULL AND a.scheduled_capture IS NULL AND a.scheduled_settlement IS NULL AND ('+g.sql+')',[source,recordKey,owner,b.recipientScope,b.recoveryEpoch,b.authorityEpoch,OP,key,...g.args]);
   if(!x||!int(x.authority_epoch)||!int(x.expected_revision)||!validDigest(x.digest)||!validDigest(x.capture_binding_digest)||(x.state!=='open'&&x.state!=='committed')||typeof x.payload!=='string'||x.payload.length>4096)return unresolved(key);
   const v=JSON.parse(x.payload),rev=v?.data?.revision;if(!int(rev)||(rev!==x.expected_revision&&rev!==x.expected_revision+1)||x.payload!==receipt(recordKey,x.digest,rev))return unresolved(key);
   const a:Attempt=Object.freeze({key,digest:x.digest,expected:x.expected_revision,revision:rev,capture:x.capture_binding_digest});
   const s=await snapshot(limit),auth=await authority(limit);if(!s||!auth||s.row.revision<rev)return unresolved(key);
   const p=await prove('receipt',s,s.row,a,limit,policy);if(!p)return unresolved(key);
   const common=all(base(auth,auth.mutation_epoch,p.deadline),rowAt(s),sourceAt(s.row.revision),evidence(a));
   if(x.state==='open'){const hold=all(common,attemptAt(a,x.authority_epoch,'open',1),noOthers(recordKey));if(!await changed('UPDATE tx_attempt SET state=\'committed\' WHERE receipt_key=? AND ('+hold.sql+')',[recordKey,...hold.args]))return unresolved(key);}
   const final=all(common,attemptAt(a,x.authority_epoch,'committed',1),noOthers());
   return (await one('SELECT 1 AS ok WHERE '+final.sql,final.args))?.ok===1&&await viewFresh(p.deadline)?{attemptKey:key,outcome:'committed'}:unresolved(key);
  }catch{return unresolved(key);}
 }
 const guard:SharedGuard={
  async admission(request){try{if(bindingKey(request)!==bindingKey(b)||!await viewFresh())return 'blocked';const a=await authority(b.expiresAtMs);if(!a)return 'blocked';const p=all(base(a,a.mutation_epoch,b.expiresAtMs),noOthers());return (await one('SELECT 1 AS ok WHERE '+p.sql,p.args))?.ok===1&&await viewFresh()?'clear':'blocked';}catch{return 'blocked';}},
  async commit(plan:Plan){const key=opaque(plan?.attemptKey)?plan.attemptKey:'';try{
   if(!key||!Object.isFrozen(plan)||!validCommand(plan.command)||!validDigest(plan.digest)||bindingKey(plan.binding)!==bindingKey(b)||plan.sourceKey!==source||!int(plan.expectedRevision)||!validRow(plan.before)||!validRow(plan.after)||plan.before.revision!==plan.expectedRevision)return unresolved(key);
   const s=await snapshot(),auth=await authority(b.expiresAtMs);if(!s||!auth||!equal(s.row,plan.before)||!equal(s.directory,plan.directory)||!equal(expectedAfter(s.row,s.directory,plan.command),plan.after))return unresolved(key);
   if(await hash(['gateway-shortcuts-v1',bindingKey(b),source,key,plan.expectedRevision,plan.command])!==plan.digest)return unresolved(key);
   const recordKey=rk(key),rev=plan.after.revision,original:Attempt=Object.freeze({key,digest:plan.digest,expected:plan.expectedRevision,revision:rev,capture:null});
   const p=await prove('reserve',s,plan.after,original,b.expiresAtMs);if(!p)return unresolved(key);
   const capture=await hash(['pcc-shortcuts-capture-v1',p.bindingDigest,p.policyId,p.deadline]),a:Attempt=Object.freeze({...original,capture});
   const pre=all(base(auth,auth.mutation_epoch,p.deadline),rowAt(s),sourceAt(a.expected),noOthers(),absent(recordKey));
   if(!await viewFresh(p.deadline)||!await changed('INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,expected_revision,capture_binding_digest,state) SELECT ?,?,?,?,?,\'gateway-shortcuts\',\'preferences\',?,?,?,?,?,\'open\' WHERE '+pre.sql+' ON CONFLICT DO NOTHING',[recordKey,owner,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,OP,key,a.digest,a.expected,capture,...pre.args]))return unresolved(key);
   // Only this positively acknowledged reservation can execute. No resumed write.
   const q=await prove('execute',s,plan.after,a,p.deadline,p.policyId);if(!q)return unresolved(key);
   const next=auth.mutation_epoch+1,event=JSON.stringify({kind:KIND,operation:OP,revision:rev});
   const before=all(base(auth,auth.mutation_epoch,q.deadline),rowAt(s),sourceAt(a.expected),noOthers(recordKey),absent(recordKey),attemptAt(a,b.authorityEpoch,'open',0));
   const used=attemptAt(a,b.authorityEpoch,'open',1);
   const after=all(base(auth,next,q.deadline),rowAt(s,plan.after),sourceAt(rev),evidence(a),noOthers(recordKey),used,pred('EXISTS(SELECT 1 FROM tx_event WHERE owner=? AND epoch=? AND source_key=? AND payload=?)',[owner,next,source,event]),pred('EXISTS(SELECT 1 FROM tx_outbox WHERE owner=? AND epoch=? AND source_key=?)',[owner,next,source]),pred('(SELECT COUNT(*) FROM tx_batch_guard WHERE id IN(1,3) AND ok=1)=2'));
   const statements=[marker(1,before),statement('UPDATE tx_attempt SET execution_used=1 WHERE receipt_key=? AND state=\'open\' AND execution_used=0',[recordKey]),marker(3,used),
    statement('UPDATE gateway_shortcut_preferences SET revision=?,favourites=?,recent=? WHERE owner_id=? AND revision=? AND favourites=? AND recent=?',[rev,plan.after.favourites,plan.after.recent,owner,a.expected,s.row.favourites,s.row.recent]),
    statement('UPDATE tx_source SET revision=?,payload=? WHERE source_key=? AND owner=? AND kind=\'gateway-shortcuts\' AND id=\'preferences\' AND revision=?',[rev,meta(rev),source,owner,a.expected]),
    statement('INSERT INTO tx_receipt(record_key,owner,recipient,source_key,digest,payload) VALUES(?,?,?,?,?,?)',[recordKey,owner,b.recipientScope,source,a.digest,receipt(recordKey,a.digest,rev)]),
    statement('INSERT INTO tx_event(owner,epoch,source_key,payload) VALUES(?,?,?,?)',[owner,next,source,event]),statement('INSERT INTO tx_outbox(owner,epoch,source_key) VALUES(?,?,?)',[owner,next,source]),statement('UPDATE tx_authority SET mutation_epoch=? WHERE owner=? AND mutation_epoch=?',[next,owner,auth.mutation_epoch]),marker(4,after),statement('DELETE FROM tx_batch_guard WHERE id IN(1,3,4)')];
   if(!await viewFresh(q.deadline))return unresolved(key);const results=await db.batch(statements);if(results.length!==statements.length||results.some(x=>x.success!==true)||!await viewFresh(q.deadline))return unresolved(key);
   return await resolve(key,q.deadline,q.policyId);
  }catch{return unresolved(key);}},
  async reconcile(request,key){return bindingKey(request)===bindingKey(b)?resolve(key):unresolved(key);}
 };
 // Reuse the existing domain planner and read/submit/reconcile interface.
 const readPort={current:async()=>await viewFresh()?b:null,directory:async(request:Binding)=>bindingKey(request)===bindingKey(b)?(await snapshot())?.directory??null:null,row:async(request:Binding)=>bindingKey(request)===bindingKey(b)?(await snapshot())?.row??null:null,retention:async(request:Binding,key:string,revision:number,inner:AbortSignal)=>{
  if(inner.aborted||bindingKey(request)!==bindingKey(b)||key!==source)return null;const s=await snapshot();if(!s||s.row.revision!==revision)return null;const p=await prove('read',s,s.row,null,b.expiresAtMs);if(!p||inner.aborted)return null;const same=await snapshot(p.deadline);if(!same||!equal(s,same)||inner.aborted)return null;const now=clock();if(now>=p.deadline)return null;return {bindingKey:bindingKey(b),sourceKey:source,revision,allowed:true as const,observedAtMs:p.observedAtMs,validUntilMs:p.deadline};
 }};
 const service=createShortcutPreferences(readPort,guard,clock);
 // Explicit server-only reload recovery. Never discover another domain's key,
 // release an unused reservation, or expose an attempt key to the browser.
 // Explicit null-key POST selects the exact current authority epoch only.
 async function recoverPending(){try{
  if(!await viewFresh())return null;const g=canonicalProductivityGuard(ctx,b.expiresAtMs);
  const r=await one("SELECT idem_key FROM tx_attempt WHERE owner=? AND recipient=? AND recovery_epoch=? AND authority_epoch=? AND kind='gateway-shortcuts' AND operation=? AND target_id='preferences' AND state='open' AND execution_used=1 AND finality_id IS NULL AND finality_digest IS NULL AND scheduled_capture IS NULL AND scheduled_settlement IS NULL AND ("+g.sql+") LIMIT 2",[owner,b.recipientScope,b.recoveryEpoch,b.authorityEpoch,OP,...g.args]);
  if(!r||!opaque(r.idem_key)||!await viewFresh())return null;
  const result=await resolve(r.idem_key);if(result.outcome!=='committed')return null;
  const s=await service.read();return s?.admission==='clear'&&await viewFresh()?s:null;
 }catch{return null;}}
 return Object.freeze({...service,recoverPending});
}
