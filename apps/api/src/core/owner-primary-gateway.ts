// Explicit owner-primary ordinary Gateway. This is the approved primary
// transaction model, NOT an independent inventory or recovery proof.
import type {ApplicationContext,ModuleHandler} from './application';
import type {AdmissionDatabase} from './productivity-admission';
import {canonicalProductivityGuard} from './productivity-canonical-guard';
import {noBlockingAttempts} from './productivity-attempt-integrity';
import {settleOpenAttempt} from './productivity-settlement';
import type {PilotConfig} from '../auth/pilot-readiness';
import {apply,httpsUrl,LIMITS,type Directory,type Command} from '../modules/gateway/domain';
import {projectDirectory,type ViewScope} from '../modules/gateway/view-acceptance';
import {decodeDirectoryRequest} from '../modules/gateway/directory-request';
import {createLinkIconStorage} from '../modules/gateway/icon-storage';
import {ICON_LIMITS,ICON_PATH,iconChanges} from '../../../../packages/shared-core/link-icons';

export type OwnerPrimaryGatewayPolicy=Readonly<{mode:'owner-primary-gateway-v1';origin:string;ownerId:string;recipient:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;importEnabled:boolean}>;
type V=string|number|null;
type Ref=Readonly<{id:string;revision:number}>;
type Row=Readonly<{id:string;kind:'category'|'link';label:string;order:number;revision:number;categoryId:string|null;destination:string|null}>;
type Retained=Readonly<{sourceKey:string;allowed:number;recoveryEpoch:number}>;
type Meta=Readonly<{kind:'gateway-directory';targetId:'directory';revision:number;directoryDigest:string;favourites:readonly Ref[];recent:readonly Ref[]}>;
type Receipt=Readonly<{key:string;digest:string;revision:number;action:Action;created:readonly Ref[]}>;
type Loaded=Readonly<{snapshot:Snapshot;receipt:Receipt|null}>;
type Snapshot=Readonly<{epoch:number;meta:Meta;payload:string;rows:readonly Row[];rowsJson:string;retention:readonly Retained[];retentionJson:string;directory:Directory;clear:boolean;open:boolean;rollback:Receipt|null}>;
type Action='directory'|'shortcut'|'import'|'rollback';
type Change=Readonly<{rows:readonly Row[];retention:readonly Retained[];favourites:readonly Ref[];recent:readonly Ref[];created:readonly Ref[];action:Action}>;
const KIND='gateway-directory',TARGET='directory',OP='POST:gateway-directory:command';
const max=Number.MAX_SAFE_INTEGER,cap=20,importBytes=65536;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,k:readonly string[]):x is Record<string,unknown>=>object(x)&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const positive=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sort=<T extends {id:string}>(x:readonly T[])=>[...x].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
const retSort=(x:readonly Retained[])=>[...x].sort((a,b)=>a.sourceKey<b.sourceKey?-1:a.sourceKey>b.sourceKey?1:0);
const norm=(x:string)=>x.trim().toLowerCase();
const fail=(id:string,status=503,code='UNAVAILABLE')=>Response.json({ok:false,error:{code,correlationId:id}},{status,headers:{'Cache-Control':'private, no-store'}});
const ok=(data:unknown)=>Response.json({ok:true,data},{headers:{'Cache-Control':'private, no-store'}});
const held=(attemptKey:string)=>({attemptKey,outcome:'unresolved' as const});
async function hash(x:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),v=>v.toString(16).padStart(2,'0')).join('');}
const ordinary=(url:unknown)=>{
 const safe=httpsUrl(url);if(!safe)return null;
 const host=new URL(safe.url).hostname.toLowerCase().replace(/\.$/,'');
 // No local/IP/single-label destinations, credentials, query or fragment.
 // The owner must additionally confirm that public-looking URLs are non-sensitive.
 return host.includes('.')&&!/^[0-9.]+$/.test(host)&&!host.includes(':')&&!/(^|\.)(localhost|local|internal|lan|home|onion)$/.test(host)?safe.url:null;
};
function refs(x:unknown,limit:number):readonly Ref[]|null{
 if(!Array.isArray(x)||x.length>limit)return null;const seen=new Set<string>(),out:Ref[]=[];
 for(const r of x){if(!exact(r,['id','revision'])||!opaque(r.id)||!positive(r.revision)||seen.has(r.id))return null;seen.add(r.id);out.push({id:r.id,revision:r.revision});}return out;
}
function retainedRefs(x:readonly Ref[],d:Directory){return x.filter(r=>d.links.some(l=>l.id===r.id&&l.revision===r.revision));}
function rows(d:Directory):readonly Row[]{return sort([...d.categories.map(c=>({id:c.id,kind:'category' as const,label:c.label,order:c.order,revision:c.revision,categoryId:null,destination:null})),...d.links.map(l=>({id:l.id,kind:'link' as const,label:l.label,order:l.order,revision:l.revision,categoryId:l.categoryId,destination:l.url}))]);}
function projection(s:ViewScope,r:readonly Row[]){
 const base=(x:Row)=>({ownerId:s.ownerId,visibility:'approved',id:x.id,label:x.label,order:x.order,revision:x.revision});
 return {scope:s,complete:true,categories:r.filter(x=>x.kind==='category').map(base),links:r.filter(x=>x.kind==='link').map(x=>({...base(x),categoryId:x.categoryId,url:x.destination}))};
}
export function parseOwnerPrimaryGatewayPolicy(raw:unknown,c:Pick<PilotConfig,'mode'|'origin'|'ownerId'|'recipient'|'authorityEpoch'|'recoveryEpoch'|'configRevision'>):OwnerPrimaryGatewayPolicy|null{
 try{if(c.mode!=='owner-read-only'||!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.pages\.dev$/.test(c.origin)||typeof raw!=='string'||raw.length>2048)return null;const x:unknown=JSON.parse(raw);
 if(!exact(x,['mode','origin','ownerId','recipient','authorityEpoch','recoveryEpoch','configRevision','importEnabled'])||x.mode!=='owner-primary-gateway-v1'||x.origin!==c.origin||x.ownerId!==c.ownerId||x.recipient!==c.recipient||x.authorityEpoch!==c.authorityEpoch||x.recoveryEpoch!==c.recoveryEpoch||x.configRevision!==c.configRevision||typeof x.importEnabled!=='boolean')return null;
 return Object.freeze({mode:x.mode,origin:c.origin,ownerId:c.ownerId,recipient:c.recipient,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,importEnabled:x.importEnabled});}catch{return null;}
}
// Canonical JSON order is fixed in both SQL and the domain serializer.
const ROWS="(SELECT COALESCE(json_group_array(json_object('id',id,'kind',kind,'label',label,'order',sort_order,'revision',revision,'categoryId',category_id,'destination',destination)),'[]') FROM (SELECT id,kind,label,sort_order,revision,category_id,destination FROM gateway_directory_rows WHERE owner_id=? ORDER BY id COLLATE BINARY LIMIT 331))";
// Retention of what exists now: the directory itself and at most LIMITS.categories+LIMITS.links rows. One more
// is read, so that a surplus shows. Rows of deleted entries stay in the table, but no longer count or grow a read.
const RETAINED=1+LIMITS.categories+LIMITS.links;
const RET="(SELECT COALESCE(json_group_array(json_object('sourceKey',source_key,'allowed',allowed,'recoveryEpoch',recovery_epoch)),'[]') FROM (SELECT source_key,allowed,recovery_epoch FROM tx_retention WHERE owner=? AND recipient=? AND allowed=1 AND CASE WHEN json_valid(source_key) THEN json_extract(source_key,'$[1]') IN('gateway-directory','gateway-category','gateway-link') ELSE 0 END ORDER BY source_key COLLATE BINARY LIMIT "+(RETAINED+1)+"))";
const AUTH="EXISTS(SELECT 1 FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND session IS NULL AND authority IS NULL AND enabled=1 AND reconciled=1 AND mutation_epoch=?)";
// The current write authority and the one directory record. Every snapshot and scope read requires both.
const CURRENT="FROM tx_authority a JOIN tx_source s ON s.owner=a.owner AND s.source_key=? AND s.kind='gateway-directory' AND s.id='directory' AND s.generation IS NULL WHERE a.owner=? AND a.recipient=? AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=? AND a.session IS NULL AND a.authority IS NULL AND a.enabled=1 AND a.reconciled=1 AND NOT EXISTS(SELECT 1 FROM gateway_directory_rows WHERE owner_id=a.owner AND visibility<>'approved') AND NOT EXISTS(SELECT 1 FROM tx_source WHERE owner=a.owner AND kind='gateway-shortcuts') AND ";
// A page asks for the saved shortcuts with a directory reply. Older pages do not, and would refuse the extra part.
const INCLUDE='X-PCC-Include';
async function bounded(r:Request,limit:number,remaining:number):Promise<unknown>{
 if(!r.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(r.headers.get('Content-Type')??''))throw Error('invalid');
 const declared=r.headers.get('Content-Length');if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw Error('limit');
 const signal=AbortSignal.any([r.signal,AbortSignal.timeout(Math.max(1,remaining))]),rd=r.body.getReader(),chunks:Uint8Array[]=[];let n=0;
 const stop=()=>{void rd.cancel().catch(()=>{});};signal.addEventListener('abort',stop,{once:true});
 try{for(;;){if(signal.aborted)throw Error('aborted');const p=await rd.read();if(signal.aborted)throw Error('aborted');if(p.done)break;n+=p.value.byteLength;if(n>limit){stop();throw Error('limit');}chunks.push(p.value);}}finally{signal.removeEventListener('abort',stop);rd.releaseLock();}
 if(signal.aborted||declared!==null&&Number(declared)!==n)throw Error('invalid length');
 const b=new Uint8Array(n);let offset=0;for(const x of chunks){b.set(x,offset);offset+=x.byteLength;}return JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b));
}
export function createOwnerPrimaryGateway(db:AdmissionDatabase,policy:OwnerPrimaryGatewayPolicy,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number=Date.now):Readonly<{directory:ModuleHandler;shortcuts:ModuleHandler;applications:ModuleHandler}>{
 const p=Object.freeze({...policy}),owner=p.ownerId,recipient=p.recipient,source=JSON.stringify([owner,KIND,TARGET]),scopeArgs=[owner,recipient,p.authorityEpoch,p.recoveryEpoch,p.configRevision] as const;
 const sourceOf=(r:Row)=>JSON.stringify([owner,'gateway-'+r.kind,r.id]);
 const receiptKey=(key:string)=>JSON.stringify([owner,recipient,OP,key]);
 const scope:ViewScope=Object.freeze({ownerId:owner,viewKey:'owner-primary-gateway-v1-'+p.recoveryEpoch+'-'+p.configRevision,authorityEpoch:p.authorityEpoch,visibility:'approved'});
 const matches=(c:ApplicationContext)=>c.principal.kind==='owner'&&c.principal.revoked===false&&c.principal.ownerId===owner&&c.recipientScope===recipient&&c.authorityEpoch===p.authorityEpoch&&c.recoveryEpoch===p.recoveryEpoch&&c.configRevision===p.configRevision;
 const identity=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
 // The request, its verified context and its time limit, without asking the database.
 function live(r:Request,c:ApplicationContext,deadline:number){const now=clock();return !r.signal.aborted&&new URL(r.url).origin===p.origin&&matches(c)&&Number.isSafeInteger(now)&&now>=c.requestNowMs&&now<deadline;}
 async function fresh(r:Request,c:ApplicationContext,deadline:number){if(!live(r,c,deadline))return false;const n=await resolve(r);return !!n&&matches(n)&&identity(n)===identity(c)&&live(r,c,deadline);}
 const stmt=(sql:string,args:readonly V[]=[])=>{if(args.length>100||new TextEncoder().encode(sql).length>49152)throw Error('D1 bound');return db.prepare(sql).bind(...args);};
 const only=(x:Awaited<ReturnType<AdmissionDatabase['batch']>>[number]|undefined)=>x?.success===true&&x.results?.length===1&&object(x.results[0])?x.results[0]:null;
 function snapshotRead(s:Snapshot){return {scope,projection:projection(scope,s.rows),writeAdmission:s.clear?'clear':'blocked',...(p.importEnabled?{importReady:true,rollbackKey:s.rollback?.key??null}:{})};}
 const shortcutRead=(s:Snapshot)=>({preferences:{revision:s.meta.revision,favourites:s.meta.favourites,recent:s.meta.recent},admission:s.clear?'clear':'blocked'});
 // One committed attempt with its receipt, event and outbox row: by key, or the latest one when it was an import.
 function receiptStatement(c:ApplicationContext,deadline:number,key:string|null){
  const g=canonicalProductivityGuard(c,deadline),which=key===null?"t.expected_revision=(SELECT revision-1 FROM tx_source WHERE source_key=?) AND json_extract(r.payload,'$.data.action')='import'":'t.receipt_key=? AND t.idem_key=?';
  return stmt("SELECT t.idem_key,t.expected_revision,t.digest,r.payload FROM tx_attempt t JOIN tx_receipt r ON r.record_key=t.receipt_key AND r.owner=t.owner AND r.recipient=t.recipient AND r.digest=t.digest AND r.source_key=? WHERE "+which+" AND t.owner=? AND t.recipient=? AND t.authority_epoch=? AND t.recovery_epoch=? AND t.kind='gateway-directory' AND t.target_id='directory' AND t.operation=? AND t.state='committed' AND t.execution_used=1 AND (SELECT COUNT(*)=1 AND COUNT(o.epoch)=1 FROM tx_event e LEFT JOIN tx_outbox o ON o.owner=e.owner AND o.epoch=e.epoch AND o.source_key=e.source_key WHERE e.owner=t.owner AND e.source_key=r.source_key AND e.payload=json_object('kind','gateway-directory','operation',t.operation,'revision',t.expected_revision+1)) AND "+g.sql,[source,...(key===null?[source]:[receiptKey(key),key]),owner,recipient,p.authorityEpoch,p.recoveryEpoch,OP,...g.args]);
 }
 function decodeReceipt(x:Record<string,unknown>|null):Receipt|null{
  if(!x||!opaque(x.idem_key)||!positive(x.expected_revision)||!digest(x.digest)||typeof x.payload!=='string')return null;
  const key=x.idem_key,q:unknown=JSON.parse(x.payload);
  if(!exact(q,['recordKey','digest','data'])||q.recordKey!==receiptKey(key)||q.digest!==x.digest||!exact(q.data,['kind','revision','action','created'])||q.data.kind!==KIND||q.data.revision!==x.expected_revision+1||!['directory','shortcut','import','rollback'].includes(String(q.data.action)))return null;
  const created=refs(q.data.created,cap);if(!created||(q.data.action==='import'?created.length===0:created.length!==0))return null;
  return {key,digest:x.digest,revision:q.data.revision as number,action:q.data.action as Action,created};
 }
 // Everything one answer needs, in one transaction: the snapshot, the import that can still be undone and,
 // for a write or a receipt check, that attempt. Each statement carries its own session and scope guard.
 function readStatements(c:ApplicationContext,deadline:number,key:string|null){
  const g=canonicalProductivityGuard(c,deadline);
  return [stmt("SELECT a.mutation_epoch AS epoch,s.revision,s.payload,"+ROWS+" AS rows,"+RET+" AS retained,CASE WHEN "+noBlockingAttempts(false,true)+" THEN 1 ELSE 0 END AS clear,EXISTS(SELECT 1 FROM tx_attempt WHERE owner=a.owner AND state='open') AS open "+CURRENT+g.sql,[owner,owner,recipient,owner,source,...scopeArgs,...g.args]),
   receiptStatement(c,deadline,null),...(key===null?[]:[receiptStatement(c,deadline,key)])];
 }
 async function decodeRead(results:Awaited<ReturnType<AdmissionDatabase['batch']>>,key:string|null):Promise<Loaded|null>{
  if(results.length!==(key===null?2:3)||!results.every(x=>x.success===true))return null;
  const snapshot=await decodeSnapshot(only(results[0]),decodeReceipt(only(results[1]))),found=key===null?null:decodeReceipt(only(results[2]));
  return snapshot&&{snapshot,receipt:found?.key===key?found:null};
 }
 async function decodeSnapshot(x:Record<string,unknown>|null,latest:Receipt|null):Promise<Snapshot|null>{
  if(!x||!Number.isSafeInteger(x.epoch)||Number(x.epoch)<0||!positive(x.revision)||typeof x.payload!=='string'||typeof x.rows!=='string'||typeof x.retained!=='string'||(x.clear!==0&&x.clear!==1)||(x.open!==0&&x.open!==1))return null;
  const meta:unknown=JSON.parse(x.payload),raw:unknown=JSON.parse(x.rows),rr:unknown=JSON.parse(x.retained);
  if(!exact(meta,['kind','targetId','revision','directoryDigest','favourites','recent'])||meta.kind!==KIND||meta.targetId!==TARGET||meta.revision!==x.revision||!digest(meta.directoryDigest)||await hash(x.rows)!==meta.directoryDigest||!Array.isArray(raw)||raw.length>330||!Array.isArray(rr)||rr.length>RETAINED)return null;
  const parsed:Row[]=[];
  for(const v of raw){if(!exact(v,['id','kind','label','order','revision','categoryId','destination'])||!opaque(v.id)||(v.kind!=='category'&&v.kind!=='link')||typeof v.label!=='string'||typeof v.order!=='number'||!positive(v.revision))return null;
   if(v.kind==='category'?(v.categoryId!==null||v.destination!==null):(!opaque(v.categoryId)||ordinary(v.destination)!==v.destination))return null;
   parsed.push(v as Row);}
  const d=projectDirectory(scope,projection(scope,parsed));if(!d||JSON.stringify(rows(d))!==x.rows)return null;
  const favourites=refs(meta.favourites,300),recent=refs(meta.recent,20);if(!favourites||!recent||retainedRefs(favourites,d).length!==favourites.length||retainedRefs(recent,d).length!==recent.length)return null;
  const retention:Retained[]=[],live=new Set(parsed.map(sourceOf)),seen=new Set<string>();let aggregate=false;
  for(const v of rr){if(!exact(v,['sourceKey','allowed','recoveryEpoch'])||typeof v.sourceKey!=='string'||v.allowed!==1||v.recoveryEpoch!==p.recoveryEpoch||seen.has(v.sourceKey))return null;seen.add(v.sourceKey);
   const tuple:unknown=JSON.parse(v.sourceKey);if(!Array.isArray(tuple)||tuple.length!==3||JSON.stringify(tuple)!==v.sourceKey||tuple[0]!==owner||!opaque(tuple[2]))return null;
   if(tuple[1]===KIND){if(v.sourceKey!==source)return null;aggregate=true;}
   else if(!live.has(v.sourceKey))return null;
   retention.push({sourceKey:v.sourceKey,allowed:v.allowed,recoveryEpoch:p.recoveryEpoch});
  }
  if(!aggregate||[...live].some(k=>!seen.has(k))||JSON.stringify(retSort(retention))!==x.retained)return null;
  const normalized:Meta={kind:KIND,targetId:TARGET,revision:x.revision,directoryDigest:meta.directoryDigest,favourites,recent};
  if(JSON.stringify(normalized)!==x.payload)return null;
  const rollback=p.importEnabled&&latest?.action==='import'&&latest.revision===normalized.revision?latest:null;
  return {epoch:Number(x.epoch),meta:normalized,payload:x.payload,rows:parsed,rowsJson:x.rows,retention,retentionJson:x.retained,directory:d,clear:x.clear===1,open:x.open===1,rollback};
 }
 // Not yet releasable: the caller still owes a session and scope check made after this read.
 const read=async(c:ApplicationContext,deadline:number,key:string|null=null)=>decodeRead(await db.batch(readStatements(c,deadline,key)),key);
 async function load(r:Request,c:ApplicationContext,deadline:number,key:string|null=null):Promise<Loaded|null>{
  const x=await read(c,deadline,key);return x&&await fresh(r,c,deadline)?x:null;
 }
 // The answer is fixed by the deployment, so one guarded statement proves it is still current.
 async function currentScope(r:Request,c:ApplicationContext,deadline:number){
  const g=canonicalProductivityGuard(c,deadline),x=await db.batch([stmt('SELECT 1 AS current '+CURRENT+g.sql,[source,...scopeArgs,...g.args])]);
  return x.length===1&&only(x[0])?.current===1&&live(r,c,deadline);
 }
 const linkIcons=createLinkIconStorage(db);
 // Origin and fetch-site are already checked. Writes also need the CSRF token.
 async function icons(r:Request,c:ApplicationContext,id:string,deadline:number){
  if(r.method==='PUT'){
   if(r.headers.get('Origin')!==p.origin||r.headers.get('X-CSRF-Token')!==c.principal.csrf||c.principal.csrf.length<32)return fail(id,403,'FORBIDDEN');
   let changes;try{changes=iconChanges(await bounded(r,ICON_LIMITS.requestBytes,deadline-clock()));}catch{changes=null;}
   if(!changes)return fail(id,400,'INVALID_INPUT');
   if(!await fresh(r,c,deadline))return fail(id);
   const saved=await linkIcons.save(c,changes,deadline);
   if(saved!=='saved')return fail(id,saved==='full'?409:503,saved==='full'?'CONFLICT':'UNAVAILABLE');
  }else if(r.method!=='GET'||r.body)return fail(id,400,'INVALID_INPUT');
  const stored=await linkIcons.list(c,deadline);
  // The read names its scope, so a page can drop icons that do not belong to its list.
  return await fresh(r,c,deadline)?ok(r.method==='GET'?{scope,...stored}:stored):fail(id);
 }
 // All mutations, including import and shortcuts, advance the same explicit aggregate.
 // The domain limits what exists. A deleted entry leaves the list here; its row stays, no longer allowed.
 function next(s:Snapshot,d:Directory,action:Action,created:readonly Ref[]=[],fav=s.meta.favourites,recent=s.meta.recent):Change|null{
  const nextRows=rows(d),after=new Set(nextRows.map(sourceOf)),old=new Set(s.rows.map(sourceOf)),ret=s.retention.filter(t=>!old.has(t.sourceKey)||after.has(t.sourceKey));
  for(const row of nextRows){const k=sourceOf(row);if(!old.has(k)){if(ret.some(t=>t.sourceKey===k))return null;ret.push({sourceKey:k,allowed:1,recoveryEpoch:p.recoveryEpoch});}}
  return {rows:nextRows,retention:retSort(ret),favourites:retainedRefs(fav,d),recent:retainedRefs(recent,d),created,action};
 }
 function directoryChange(s:Snapshot,command:Readonly<Command>):Change|null{
  if('url' in command&&!ordinary(command.url))return null;
  const result=apply({ownerId:owner,directory:s.directory},owner,command,command.kind.startsWith('create')?crypto.randomUUID():undefined);
  if(!result.ok||!result.changed)return null;
  // An edit gives the link its next revision. A favourite moves with it, in the same write, so the star stays.
  const favourites=command.kind==='editLink'?s.meta.favourites.map(f=>f.id===command.id?{id:f.id,revision:f.revision+1}:f):s.meta.favourites;
  return next(s,result.state.directory,'directory',[],favourites);
 }
 function shortcutChange(s:Snapshot,raw:unknown):Change|null{
  let favourites=[...s.meta.favourites],recent=[...s.meta.recent];
  if(exact(raw,['kind'])&&raw.kind==='clear-recent')recent=[];
  else if(exact(raw,['kind','link'])&&(raw.kind==='launch'||raw.kind==='toggle-favourite')){
   const x=refs([raw.link],1)?.[0];if(!x||!s.directory.links.some(l=>l.id===x.id&&l.revision===x.revision))return null;
   if(raw.kind==='launch')recent=[x,...recent.filter(r=>r.id!==x.id)].slice(0,20);
   else favourites=favourites.some(r=>r.id===x.id)?favourites.filter(r=>r.id!==x.id):[...favourites,x];
  }else return null;
  return next(s,s.directory,'shortcut',[],favourites,recent);
 }
 function importChange(s:Snapshot,raw:unknown):Change|null{
  if(!p.importEnabled||!exact(raw,['expected','portable'])||!exact(raw.portable,['version','categories'])||raw.portable.version!==1||!Array.isArray(raw.portable.categories)||raw.portable.categories.length>LIMITS.categories)return null;
  const expected=refs(raw.expected,330);if(!expected||JSON.stringify(sort(expected))!==JSON.stringify(s.rows.map(r=>({id:r.id,revision:r.revision}))))return null;
  let state={ownerId:owner,directory:s.directory};const created:Ref[]=[],seen=new Set<string>();let total=0;
  const add=(command:Command)=>{if(created.length>=cap)return null;const id=crypto.randomUUID(),a=apply(state,owner,command,id);if(!a.ok||!a.changed)return null;state=a.state;created.push({id,revision:1});return id;};
  for(const c of raw.portable.categories){
   if(!exact(c,['label','order','links'])||typeof c.label!=='string'||typeof c.order!=='number'||!Array.isArray(c.links)||seen.has(norm(c.label)))return null;seen.add(norm(c.label));
   const valid=apply({ownerId:owner,directory:{categories:[],links:[]}},owner,{kind:'createCategory',label:c.label,order:c.order},'validation');if(!valid.ok)return null;
   const categoryLabel=c.label;const matches=state.directory.categories.filter(x=>norm(x.label)===norm(categoryLabel));if(matches.length>1)return null;
   const id=matches[0]?.id??add({kind:'createCategory',label:c.label,order:c.order});if(!id)return null;
   for(const l of c.links){if(++total>300||!exact(l,['label','url','order'])||typeof l.label!=='string'||typeof l.order!=='number')return null;const label=l.label,url=ordinary(l.url);if(!url)return null;
    const command:Command={kind:'createLink',categoryId:id,label,url,order:l.order};
    if(!apply({ownerId:owner,directory:{categories:[{id,label:'Validation',order:0,revision:1}],links:[]}},owner,command,'validation-link').ok)return null;
    const matches=state.directory.links.filter(x=>x.categoryId===id&&(norm(x.label)===norm(label)||x.url===url));
    if(matches.length){if(matches.length!==1||matches[0]!.url!==url||norm(matches[0]!.label)!==norm(label))return null;continue;}
    if(!add(command))return null;
   }
  }
  return created.length?next(s,state.directory,'import',created):null;
 }
 function rollbackChange(s:Snapshot,raw:unknown):Change|null{
  const original=s.rollback;if(!original||!exact(raw,['originalKey'])||raw.originalKey!==original.key)return null;
  let state={ownerId:owner,directory:s.directory};
  const targets=original.created.map(x=>s.rows.find(r=>r.id===x.id&&r.revision===x.revision));if(targets.some(x=>!x))return null;
  for(const r of [...targets].sort((a,b)=>a?.kind===b?.kind?0:a?.kind==='link'?-1:1)){if(!r)return null;const a=apply(state,owner,{kind:r.kind==='link'?'deleteLink':'deleteCategory',id:r.id,revision:r.revision});if(!a.ok)return null;state=a.state;}
  return next(s,state.directory,'rollback');
 }
 // The caller has just checked the session and scope. The first statement checks both again inside the
 // transaction, and the last ones read back what it stored, so a returned value describes the commit itself.
 async function commit(r:Request,c:ApplicationContext,deadline:number,s:Snapshot,key:string,commandDigest:string,change:Change):Promise<Loaded|null>{
  if(!s.clear||s.epoch>=max||s.meta.revision>=max)return null;
  const k=receiptKey(key),rev=s.meta.revision+1,epoch=s.epoch+1,g=canonicalProductivityGuard(c,deadline),afterRows=JSON.stringify(change.rows),afterRet=JSON.stringify(change.retention);
  const meta:Meta={kind:KIND,targetId:TARGET,revision:rev,directoryDigest:await hash(afterRows),favourites:change.favourites,recent:change.recent};
  const payload=JSON.stringify(meta),receiptPayload=JSON.stringify({recordKey:k,digest:commandDigest,data:{kind:KIND,revision:rev,action:change.action,created:change.created}}),event=JSON.stringify({kind:KIND,operation:OP,revision:rev});
  const capture=await hash(JSON.stringify(['pcc-gateway-primary-v1',owner,recipient,p.authorityEpoch,p.recoveryEpoch,p.configRevision,c.principal.sessionId,s.meta.revision,key,commandDigest]));
  if(new TextEncoder().encode(payload).length>65536||new TextEncoder().encode(receiptPayload).length>4096)return null;
  const mark=(id:number,sql:string,args:readonly V[])=>stmt("INSERT INTO tx_batch_guard(id,ok) VALUES("+id+",CASE WHEN ("+sql+") THEN 1 ELSE 0 END)",args);
  const same=(revision:number,raw:string,rowJson:string,retJson:string,e:number)=>({sql:g.sql+" AND "+AUTH+" AND EXISTS(SELECT 1 FROM tx_source WHERE source_key=? AND owner=? AND kind='gateway-directory' AND id='directory' AND generation IS NULL AND revision=? AND payload=?) AND "+ROWS+"=? AND "+RET+"=? AND NOT EXISTS(SELECT 1 FROM gateway_directory_rows WHERE owner_id=? AND visibility<>'approved') AND NOT EXISTS(SELECT 1 FROM tx_source WHERE owner=? AND kind='gateway-shortcuts')",args:[...g.args,...scopeArgs,e,source,owner,revision,raw,owner,rowJson,owner,recipient,retJson,owner,owner] as V[]});
  const before=same(s.meta.revision,s.payload,s.rowsJson,s.retentionJson,s.epoch),after=same(rev,payload,afterRows,afterRet,epoch);
  const batch=[mark(1,before.sql,before.args),mark(2,noBlockingAttempts()+" AND NOT EXISTS(SELECT 1 FROM tx_attempt WHERE receipt_key=?) AND NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)",[owner,k,k]),
   stmt("INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,expected_revision,capture_binding_digest,state) VALUES(?,?,?,?,?,'gateway-directory','directory',?,?,?,?,?,'open')",[k,owner,recipient,p.authorityEpoch,p.recoveryEpoch,OP,key,commandDigest,s.meta.revision,capture])];
  const byId=new Map(change.rows.map(x=>[x.id,x])),prior=new Map(s.rows.map(x=>[x.id,x]));
  const deleted=s.rows.filter(x=>!byId.has(x.id)),inserted=change.rows.filter(x=>!prior.has(x.id));
  // Group bounded effects into a few D1 statements, not a query per imported link.
  // Exact full pre/post-image guards independently reject missing or extra effects.
  for(const kind of ['link','category'] as const){const targets=deleted.filter(x=>x.kind===kind).map(x=>({id:x.id,revision:x.revision}));if(targets.length)batch.push(stmt("DELETE FROM gateway_directory_rows WHERE owner_id=? AND kind=? AND EXISTS(SELECT 1 FROM json_each(?) q WHERE json_extract(q.value,'$.id')=gateway_directory_rows.id AND json_extract(q.value,'$.revision')=gateway_directory_rows.revision)",[owner,kind,JSON.stringify(targets)]));}
  for(const kind of ['category','link'] as const){const values=inserted.filter(x=>x.kind===kind);if(values.length)batch.push(stmt("INSERT INTO gateway_directory_rows(owner_id,id,kind,visibility,label,sort_order,revision,category_id,destination) SELECT ?,json_extract(q.value,'$.id'),?,'approved',json_extract(q.value,'$.label'),json_extract(q.value,'$.order'),json_extract(q.value,'$.revision'),json_extract(q.value,'$.categoryId'),json_extract(q.value,'$.destination') FROM json_each(?) q",[owner,kind,JSON.stringify(values)]));}
  const edited=change.rows.filter(x=>prior.has(x.id)&&JSON.stringify(prior.get(x.id))!==JSON.stringify(x));if(edited.length>1)return null;
  for(const x of edited){const old=prior.get(x.id)!;batch.push(stmt('UPDATE gateway_directory_rows SET label=?,sort_order=?,revision=?,category_id=?,destination=? WHERE owner_id=? AND id=? AND revision=?',[x.label,x.order,x.revision,x.categoryId,x.destination,owner,x.id,old.revision]));}
  const prevRet=new Set(s.retention.map(t=>t.sourceKey)),nextRet=new Set(change.retention.map(t=>t.sourceKey)),addedRet=change.retention.filter(x=>!prevRet.has(x.sourceKey)),retired=[...prevRet].filter(k=>!nextRet.has(k));
  if(addedRet.length)batch.push(stmt("INSERT INTO tx_retention(source_key,owner,recipient,recovery_epoch,allowed) SELECT json_extract(q.value,'$.sourceKey'),?,?,?,1 FROM json_each(?) q",[owner,recipient,p.recoveryEpoch,JSON.stringify(addedRet)]));
  if(retired.length)batch.push(stmt("UPDATE tx_retention SET allowed=0 WHERE owner=? AND recipient=? AND recovery_epoch=? AND allowed=1 AND source_key IN(SELECT value FROM json_each(?))",[owner,recipient,p.recoveryEpoch,JSON.stringify(retired)]));
  batch.push(stmt('UPDATE tx_source SET revision=?,payload=? WHERE source_key=? AND revision=? AND payload=?',[rev,payload,source,s.meta.revision,s.payload]),
   stmt('INSERT INTO tx_receipt(record_key,owner,recipient,source_key,digest,payload) VALUES(?,?,?,?,?,?)',[k,owner,recipient,source,commandDigest,receiptPayload]),
   stmt('INSERT INTO tx_event(owner,epoch,source_key,payload) VALUES(?,?,?,?)',[owner,epoch,source,event]),
   stmt('INSERT INTO tx_outbox(owner,epoch,source_key) VALUES(?,?,?)',[owner,epoch,source]),
   stmt('UPDATE tx_authority SET mutation_epoch=? WHERE owner=? AND mutation_epoch=?',[epoch,owner,s.epoch]),
   stmt("UPDATE tx_attempt SET state='committed',execution_used=1 WHERE receipt_key=? AND state='open' AND execution_used=0",[k]),
   mark(3,after.sql+" AND EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=? AND owner=? AND recipient=? AND source_key=? AND digest=? AND payload=?) AND EXISTS(SELECT 1 FROM tx_event WHERE owner=? AND epoch=? AND source_key=? AND payload=?) AND EXISTS(SELECT 1 FROM tx_outbox WHERE owner=? AND epoch=? AND source_key=?)",[...after.args,k,owner,recipient,source,commandDigest,receiptPayload,owner,epoch,source,event,owner,epoch,source]),
   mark(4,noBlockingAttempts(),[owner]),stmt('DELETE FROM tx_batch_guard WHERE id IN(1,2,3,4)'));
  const writes=batch.length;batch.push(...readStatements(c,deadline,key));if(batch.length>25||!live(r,c,deadline))return null;
  const result=await db.batch(batch);return result.length===batch.length&&result.every(x=>x.success===true)?decodeRead(result.slice(writes),key):null;
 }
 async function handle(r:Request,c:ApplicationContext,id:string,shortcuts:boolean,combined=false){
  try{const start=clock(),deadline=Math.min(c.scopeExpiresAtMs,start+15000),u=new URL(r.url),path=u.pathname;
   if(u.search||u.hash||!live(r,c,deadline))return fail(id);
   // The application verified this session just before calling, so nothing asks again before the first read.
   // Every read statement proves the session and scope itself, and a read other than the scope is checked once
   // more before release. A write is also checked after its body has arrived and before it is stored.
   const scopeOnly=r.method==='GET'&&path==='/api/v1/launcher/scope'&&!shortcuts&&!combined;
   if(r.headers.has('Origin')&&r.headers.get('Origin')!==p.origin||r.headers.has('Sec-Fetch-Site')&&!['same-origin','none'].includes(r.headers.get('Sec-Fetch-Site')!))return fail(id,403,'FORBIDDEN');
   if(path===ICON_PATH)return await icons(r,c,id,deadline);
   if(r.method==='GET'){if(r.body||r.headers.has('Idempotency-Key')||r.headers.has('If-Match'))return fail(id,400,'INVALID_INPUT');
    if(scopeOnly)return await currentScope(r,c,deadline)?ok(scope):fail(id);
    const s=(await load(r,c,deadline))?.snapshot;if(!s)return fail(id);
    // Both parts come from the one snapshot load() has just validated and rechecked.
    if(combined)return ok({directory:snapshotRead(s),shortcuts:shortcutRead(s)});
    if(shortcuts)return ok(path.endsWith('/write-status')?{writable:s.clear}:shortcutRead(s));
    return ok(snapshotRead(s));}
   if(combined)return fail(id,400,'INVALID_INPUT');
   if(r.headers.get('Origin')!==p.origin||r.headers.get('X-CSRF-Token')!==c.principal.csrf||c.principal.csrf.length<32)return fail(id,403,'FORBIDDEN');
   let key:string,raw:unknown,action:Action,reconcile=false,expected:number|null=null;
   if(shortcuts){if(path.endsWith('/reconcile')){if(r.method!=='POST'||r.headers.has('Idempotency-Key')||r.headers.has('If-Match'))return fail(id,400,'INVALID_INPUT');raw=await bounded(r,4096,deadline-clock());if(!exact(raw,['attemptKey']))return fail(id,400,'INVALID_INPUT');
     if(raw.attemptKey===null){const s=(await load(r,c,deadline))?.snapshot;return s?.clear?ok(shortcutRead(s)):fail(id);}
     if(!opaque(raw.attemptKey))return fail(id,400,'INVALID_INPUT');key=raw.attemptKey;reconcile=true;
    }else{const k=r.headers.get('Idempotency-Key'),h=r.headers.get('If-Match');if(r.method!=='PUT'||!opaque(k)||!h||!/^"[1-9][0-9]*"$/.test(h)||!positive(Number(h.slice(1,-1))))return fail(id,400,'INVALID_INPUT');key=k;expected=Number(h.slice(1,-1));raw=await bounded(r,4096,deadline-clock());}action='shortcut';
   }else if(path==='/api/v1/launcher/import'||path==='/api/v1/launcher/import/rollback'){const k=r.headers.get('Idempotency-Key');if(!p.importEnabled||r.method!=='POST'||!opaque(k)||r.headers.has('If-Match'))return fail(id,400,'INVALID_INPUT');key=k;raw=await bounded(r,importBytes,deadline-clock());action=path.endsWith('/rollback')?'rollback':'import';
   }else{const d=await decodeDirectoryRequest(r,AbortSignal.timeout(Math.max(1,deadline-clock())));if(!d.ok)return fail(id,d.code==='PRECONDITION_REQUIRED'?428:d.code==='UNAVAILABLE'?503:400,d.code);key=d.request.attemptKey;reconcile=d.request.kind==='reconcile';raw=d.request.kind==='mutation'?d.request.command:null;action='directory';}
   let before=await load(r,c,deadline,key);if(!before)return fail(id);
   // A planner save broke off, or is still on its way. Settle it, then read once more.
   if(!reconcile&&!before.receipt&&before.snapshot.clear&&before.snapshot.open&&await settleOpenAttempt(db,c,deadline)){before=await load(r,c,deadline,key);if(!before)return fail(id);}
   const {snapshot:s,receipt:saved}=before;
   const answer=(v:Snapshot)=>shortcuts?{snapshot:shortcutRead(v)}:{snapshot:snapshotRead(v),...(r.headers.get(INCLUDE)==='shortcuts'?{shortcuts:shortcutRead(v)}:{})};
   const terminal=(v:Snapshot)=>({attemptKey:key,outcome:'committed' as const,...answer(v)});
   if(reconcile)return ok(saved&&shortcuts===(saved.action==='shortcut')?terminal(s):held(key));
   const commandDigest=await hash(JSON.stringify([KIND,action,expected,raw]));
   if(saved)return ok(saved.digest===commandDigest&&shortcuts===(saved.action==='shortcut')?terminal(s):held(key));
   if(!s.clear||s.open)return ok(held(key));
   const change=action==='shortcut'?(expected===s.meta.revision?shortcutChange(s,raw):null):action==='import'?importChange(s,raw):action==='rollback'?rollbackChange(s,raw):directoryChange(s,raw as Command);
   if(!change)return ok({attemptKey:key,outcome:'not-applied',...answer(s),...(shortcuts?{}:{code:'CONFLICT'})});
   // No automatic replay on ambiguous dispatch. Exact receipt lookup only.
   let after:Loaded|null=null;try{after=await commit(r,c,deadline,s,key,commandDigest,change);}catch{/* held until durable readback */}
   after??=await read(c,deadline,key);
   return after?.receipt?.digest===commandDigest&&after.receipt.revision<=after.snapshot.meta.revision&&await fresh(r,c,deadline)?ok(terminal(after.snapshot)):ok(held(key));
  }catch{return fail(id);}
 }
 const directory:ModuleHandler=(r,c,id)=>handle(r,c,id,false),shortcuts:ModuleHandler=(r,c,id)=>handle(r,c,id,true),applications:ModuleHandler=(r,c,id)=>handle(r,c,id,false,true);
 return Object.freeze({directory,shortcuts,applications});
}
