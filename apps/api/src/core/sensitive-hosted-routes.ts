import {parseMedicalOperation} from '../modules/health/api-contract';
import {medicalId} from '../modules/health/medical';
import {createPrimaryMedical} from './sensitive-medical';
// Explicit hosted primary-sensitive mount. No independently witnessed proof
// substitution. An absent/invalid binding never changes ordinary feature access.
import type {ApplicationContext,ModuleHandler} from './application';
import type {AuthDatabase} from '../auth/auth-storage';
import type {PilotConfig} from '../auth/pilot-readiness';
import {createSensitiveEnrolment,describeSensitiveEnrolment} from './sensitive-enrolment';
import {createSensitivePrimaryStepup} from './sensitive-primary-stepup';
import {createSensitivePrimaryReadAdmission,readSensitivePrimaryPolicy,type SensitiveDomain,type SensitiveMutationPurpose} from './sensitive-primary-read-admission';
import {selectSensitiveProfile} from './sensitive-profile-selection';
import {createSensitiveWellnessReader} from './sensitive-wellness-custody';
import {createSensitiveWellnessWriter} from './sensitive-wellness-writer';
import {createSensitiveDocumentStorage} from './sensitive-document-storage';
import {importSensitiveReceiptKey,createSensitiveMutationExecutor} from './sensitive-mutation-executor';
import {createNotesRoute} from '../modules/productivity/notes-route';
import {envelopeBytes} from '../modules/productivity/note-envelope';
import {aggregate,date,metric,revision,validValue,windowFor,shift,type Settings,type Observation} from '../modules/health/domain';
import {MAX_BATCH,validImportRow} from '../modules/health/pacer-import';
import type {ImportCommand,ImportReceipt} from '../modules/health/pacer-persistence';
type Resolve=(r:Request)=>Promise<ApplicationContext|null>;
export type SensitiveHostedOptions=Readonly<{db:AuthDatabase;config:PilotConfig;policy:unknown;enrolment:unknown;wellnessRing:unknown;receiptKey:unknown;writeVersion:unknown}>;
export type SensitiveHostedMount=Readonly<{health:boolean;documents:boolean;enrolment:boolean;matches(path:string):boolean;handle:ModuleHandler}>;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const domain=(v:unknown):v is SensitiveDomain=>v==='documents'||v==='wellness';
const purpose=(v:unknown):v is 'read'|'write'|'import'|'delete'|'consent'|'key-recovery'=>typeof v==='string'&&['read','write','import','delete','consent','key-recovery'].includes(v);
const ok=(data:unknown)=>Response.json({ok:true,data},{headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const denied=(id:string,status=403)=>Response.json({ok:false,error:{code:status===404?'NOT_FOUND':status===400?'INVALID_INPUT':status===503?'UNAVAILABLE':'FORBIDDEN',correlationId:id}},{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const fail=()=>Error('SENSITIVE_UNAVAILABLE');
const ctxKey=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
async function json(r:Request,max=20000){
 if(r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body)throw fail();
 const reader=r.body.getReader(),parts:Uint8Array[]=[];let n=0;
 try{for(;;){if(r.signal.aborted)throw fail();const x=await reader.read();if(x.done)break;n+=x.value.length;if(n>max){void reader.cancel();throw fail();}parts.push(x.value);}}finally{reader.releaseLock();}
 const b=new Uint8Array(n);let i=0;for(const x of parts){b.set(x,i);i+=x.length;}try{const raw=new TextDecoder('utf-8',{fatal:true}).decode(b),v:unknown=JSON.parse(raw);if(JSON.stringify(v)!==raw)throw fail();return v;}finally{b.fill(0);}
}
const importReceipt=(v:unknown):v is ImportReceipt=>exact(v,['key','profileId','inserted','duplicate','conflicts','dataEpoch'])&&opaque(v.key)&&opaque(v.profileId)&&integer(v.inserted)&&integer(v.duplicate)&&integer(v.conflicts)&&integer(v.dataEpoch);
export function createSensitiveHostedRoutes(o:SensitiveHostedOptions,resolve:Resolve,clock:()=>number=Date.now):SensitiveHostedMount|null{
 const {db,config:c}=o,p=readSensitivePrimaryPolicy(o.policy,c,clock());
 const enabled=!!p&&!p.recoveryHold,health=enabled&&p.domains.wellness,documents=enabled&&p.domains.documents;
 const enrolment=!!describeSensitiveEnrolment(o.enrolment,c,clock());
 if(!health&&!documents&&!enrolment)return null;
 const matches=(path:string)=>/^\/api\/v1\/sensitive\//.test(path)||documents&&/^\/api\/v1\/notes(?:\/|$)/.test(path)||health&&/^\/api\/v1\/health(?:\/|$)/.test(path);
 const handle:ModuleHandler=async(r,ctx,id)=>{
  try{
   const u=new URL(r.url),path=u.pathname,method=r.method,write=method!=='GET';
   if(!matches(path)||u.origin!==c.origin||r.signal.aborted||u.search.length>256||!['GET','POST','PATCH','DELETE','PUT'].includes(method)||!['same-origin','none',null].includes(r.headers.get('Sec-Fetch-Site'))||write&&(r.headers.get('Origin')!==c.origin||r.headers.get('X-CSRF-Token')!==ctx.principal.csrf||ctx.principal.csrf.length<32))return denied(id);
   const initial=ctxKey(ctx),fresh=async()=>{const n=await resolve(r);return !!n&&!r.signal.aborted&&ctxKey(n)===initial&&n.requestNowMs>=ctx.requestNowMs&&clock()<ctx.scopeExpiresAtMs?n:null;};
   if(!await fresh())return denied(id);
   const signal=r.signal,admission=createSensitivePrimaryReadAdmission(db,o.policy,c,clock),step=createSensitivePrimaryStepup(db,o.policy,c,clock);
   const post=async()=>{if(method!=='POST'||u.search)throw fail();return json(r);};
   if(path==='/api/v1/sensitive/enrol/plan'&&method==='GET'&&!u.search){const desc=describeSensitiveEnrolment(o.enrolment,c,clock());return desc&&await fresh()?ok(desc):denied(id);}
   if(path==='/api/v1/sensitive/enrol/begin'||path==='/api/v1/sensitive/enrol/finish'){
    const x=await post(),port=createSensitiveEnrolment(db,o.enrolment,c,clock);
    if(path.endsWith('/begin')){if(!exact(x,['ticket','consent'])||!opaque(x.ticket))return denied(id,400);const result=await port.begin(r,ctx,x.ticket,x.consent,fresh);return result?ok(result):denied(id);}
    if(!exact(x,['ticket','consent','challengeId','response'])||!opaque(x.ticket)||!opaque(x.challengeId))return denied(id,400);
    const result=await port.finish(r,ctx,x.ticket,x.consent,x.challengeId,x.response,fresh);return result?ok(result):denied(id);
   }
   if(!p||!enabled||!readSensitivePrimaryPolicy(o.policy,c,clock()))return denied(id);
   const domainOn=(d:SensitiveDomain)=>p.domains[d]===true;
   if(path==='/api/v1/sensitive/config'){
    if(method!=='GET'||u.search||!await fresh())return denied(id);
    return ok({domains:p.domains,fingerprints:p.enrolledFingerprints});
   }
   if(path==='/api/v1/sensitive/select'){
    const x=await post();if(!exact(x,['domain','profileId'])||!domain(x.domain)||!domainOn(x.domain)||!opaque(x.profileId))return denied(id,400);
    const result=await selectSensitiveProfile(db,o.policy,c,r,ctx,x.domain,x.profileId,fresh,clock);return result?ok(result):denied(id);
   }
   if(path==='/api/v1/sensitive/stepup/begin'||path==='/api/v1/sensitive/stepup/finish'||path==='/api/v1/sensitive/consent/revoke'){
    const x=await post(),begin=path.endsWith('/begin'),revoke=path.endsWith('/revoke');
    if(!exact(x,begin?['domain','profileId','fingerprint','purpose']:revoke?['domain','profileId','fingerprint','grantId']:['domain','profileId','fingerprint','purpose','challengeId','response'])||!domain(x.domain)||!domainOn(x.domain)||!opaque(x.profileId)||!hex(x.fingerprint))return denied(id,400);
    if(revoke){if(!opaque(x.grantId))return denied(id,400);return await step.revokeConsent(r,ctx,x.domain,x.profileId,x.fingerprint,x.grantId,fresh)?ok({revoked:true}):denied(id);}
    if(!purpose(x.purpose))return denied(id,400);
    const result=begin?await step.begin(r,ctx,x.domain,x.profileId,x.fingerprint,x.purpose,fresh):opaque(x.challengeId)?await step.finish(r,ctx,x.domain,x.profileId,x.fingerprint,x.purpose,x.challengeId,x.response,fresh):null;
    return result?ok(result):denied(id);
   }
   const profile=r.headers.get('X-PCC-Profile')??'self',readId=r.headers.get('X-PCC-Sensitive-Read'),writeId=r.headers.get('X-PCC-Sensitive-Write');
   if(!opaque(profile)||!opaque(readId))return denied(id);
   const d:SensitiveDomain=path.startsWith('/api/v1/health/')?'wellness':path.startsWith('/api/v1/notes')?'documents':r.headers.get('X-PCC-Sensitive-Domain')==='wellness'?'wellness':'documents';
   if(!domainOn(d)||d==='documents'&&profile!=='self')return denied(id);
   const a=await admission.admitRead(ctx,d,profile,readId,fresh,signal);if(!a)return denied(id);
   const mutation=(purpose:SensitiveMutationPurpose)=>opaque(writeId)?admission.admitMutation(r,ctx,d,profile,writeId,purpose,fresh,signal):Promise.resolve(null);
   if(path==='/api/v1/sensitive/scope'&&method==='GET'&&!u.search)return await a.current()?ok({ownerScope:a.ownerId,recipient:a.recipient,profileId:a.profileId,generation:a.recoveryGeneration,selectionRevision:a.selectionRevision,consentRevision:a.consentRevision,keyVersions:a.keyVersions,expiresAtMs:a.expiresAtMs}):denied(id);
   const key=await importSensitiveReceiptKey(o.receiptKey);if(!key||!await a.current())return denied(id,503);
   if(d==='documents'){
    const store=createSensitiveDocumentStorage(db,key,c.recoveryEpoch,clock);
    if(path==='/api/v1/sensitive/documents/keyring'&&method==='GET'&&!u.search)return ok(await store.keyring(a,signal));
    if(path==='/api/v1/sensitive/documents/keyring'&&method==='POST'){
     const x=await post(),m=await mutation('key-recovery');if(!m||!exact(x,['key','wrapped'])||!opaque(x.key))return denied(id);
     const result=await store.addWrappedKey(m,x.key,x.wrapped,signal);return result.state==='committed'?ok(result.receipt):denied(id,503);
    }
    if(!/^\/api\/v1\/notes(?:\/|$)/.test(path))return denied(id,404);
    const m=write&&path!=='/api/v1/notes/reconcile'?await mutation(method==='DELETE'?'delete':'write'):null;
    if(write&&path!=='/api/v1/notes/reconcile'&&!m)return denied(id);
    const taskId=r.headers.get('X-PCC-Task-Note');if(taskId!==null&&!opaque(taskId))return denied(id,400);
    const port=store.open(a,m,r.headers.get('X-PCC-Key-Ref'),taskId);if(!port)return denied(id);
    const handler=createNotesRoute(async()=>port,freshRequest=>resolve(freshRequest),envelopeBytes,c.origin,clock);
    return method==='GET'?handler.read(r,ctx,id):handler.mutate(r,ctx,id);
   }
   const med=parseMedicalOperation(path);
   if(med){
    if(med.profileId!==profile||!med.methods.includes(method))return denied(id,403);
    const readOnly=method==='GET'||med.tail==='reconcile',m=readOnly?null:await mutation(method==='DELETE'?'delete':'write');
    if(!readOnly&&!m)return denied(id);
    const port=await createPrimaryMedical(db,a,m,o.wellnessRing,key,Number(o.writeVersion),med.kind,clock);if(!port)return denied(id,503);
    if(method==='GET'){
     if(med.tail==='write-status'&&!u.search)return ok(await port.status(signal));
     if(med.tail!==null||!/^\?limit=10(?:&cursor=[A-Za-z0-9_-]{1,128})?$/.test(u.search))return denied(id,400);
     return ok(await port.list(u.searchParams.get('cursor'),signal));
    }
    if(u.search)return denied(id,400);
    if(med.tail==='create-target'){if(!exact(await post(),[]))return denied(id,400);return ok(await port.allocate(signal));}
    if(med.tail==='reconcile'){const x=await post();if(!exact(x,['key'])||!opaque(x.key))return denied(id,400);return ok(await port.reconcile(x.key,signal));}
    const idem=r.headers.get('Idempotency-Key'),match=r.headers.get('If-Match');if(!opaque(idem))return denied(id,400);
    if(method==='POST'){const x=await json(r,4096);if(!exact(x,['id','allocationId','data'])||!medicalId(x.id)||!opaque(x.allocationId)||r.headers.get('If-None-Match')!=='*'||match!==null)return denied(id,400);return ok(await port.submit('create',x.id,x.allocationId,idem,null,x.data,signal));}
    if(!medicalId(med.tail)||match===null||!/^"[1-9][0-9]{0,15}"$/.test(match))return denied(id,400);
    const expected=Number(match.slice(1,-1));if(!revision(expected))return denied(id,400);
    if(method==='PATCH'){const x=await json(r,4096);if(!exact(x,['data']))return denied(id,400);return ok(await port.submit('replace',med.tail,null,idem,expected,x.data,signal));}
    if(method==='DELETE'){if(r.body){const rd=r.body.getReader();try{const x=await rd.read();if(!x.done)return denied(id,400);}finally{await rd.cancel().catch(()=>{});rd.releaseLock();}}return ok(await port.submit('delete',med.tail,null,idem,expected,null,signal));}
    return denied(id,400);
   }
   const today=new Date(clock()+19800000).toISOString().slice(0,10),base='/api/v1/health/'+profile;
   if(path===base+'/summary'&&method==='GET'){
    if(!/^\?days=(7|30)$/.test(u.search))return denied(id,400);const days=u.search==='?days=7'?7:30,w=windowFor(today,days);
    const reader=await createSensitiveWellnessReader(db,a,ctx,o.wellnessRing,p.recoveryGeneration,today,clock);if(!reader)return denied(id,503);
    const settings=await reader.settings(),rows:Observation[]=[];
    for(let i=0;i<days;i+=4){const from=shift(w.from,i),to=shift(w.from,Math.min(days-1,i+3));rows.push(...await reader.observations(from,to));}
    const summary=aggregate({ownerId:a.ownerId,profileId:profile},today,days,settings,rows,clock());return await a.current()?ok(summary):denied(id,503);
   }
   const epochSQL='SELECT data_epoch FROM pcc_sensitive_health_epoch WHERE owner=? AND recipient=? AND profile_id=? AND generation=? AND '+a.readPredicate.sql;
   const epoch=async()=>{const z=await db.batch([db.prepare(epochSQL).bind(a.ownerId,a.recipient,profile,a.recoveryGeneration,...a.readPredicate.args)]);if(z.length!==1||z[0]?.success!==true||!Array.isArray(z[0].results)||z[0].results.length>1)throw fail();const x=z[0].results[0];return x===undefined?null:exact(x,['data_epoch'])&&integer(x.data_epoch)?x.data_epoch:null;};
   if(path===base+'/write-status'&&method==='GET'&&!u.search){
    const n=await epoch(),z=await db.batch([db.prepare("SELECT idem_key FROM pcc_sensitive_attempt WHERE owner=? AND state='open' AND "+a.readPredicate.sql).bind(a.ownerId,...a.readPredicate.args)]);
    if(z.length!==1||z[0]?.success!==true||!Array.isArray(z[0].results)||z[0].results.length>1||!await a.current())return denied(id,503);
    return ok({state:z[0].results.length?'held':'ready',dataEpoch:n});
   }
   if(path===base+'/import/reconcilePacerImport'){
    const x=await post(),k=r.headers.get('X-PCC-Import-Scope');if(!exact(x,['key'])||!opaque(x.key)||!opaque(k))return denied(id,400);
    const result=await createSensitiveMutationExecutor(db,key).reconcile(a,x.key,importReceipt,signal);
    return result.state==='committed'&&result.receipt.profileId===profile?ok(result.receipt):denied(id,503);
   }
   if(!/^[1-9][0-9]{0,15}$/.test(String(o.writeVersion)))return denied(id,503);
   const writeVersion=Number(o.writeVersion),isImport=path.startsWith(base+'/import/'),m=await mutation(isImport?'import':'write');if(!m)return denied(id);
   const writer=await createSensitiveWellnessWriter(db,m,o.wellnessRing,key,writeVersion,today,clock);if(!writer)return denied(id,503);
   if(path===base+'/settings/initialize'){const x=await post();if(!exact(x,['key','settings'])||!opaque(x.key)||!obj(x.settings))return denied(id,400);const result=await writer.initialize(x.key,x.settings as unknown as Settings,signal);return result.state==='committed'?ok(result.receipt):denied(id,503);}
   if(path===base+'/manual'){const x=await post();if(!exact(x,['key','day','metric','value','expected','expectedDataEpoch'])||!opaque(x.key)||x.day!==today||!metric(x.metric)||!validValue(x.metric,x.value)||!(x.expected===null||revision(x.expected))||!integer(x.expectedDataEpoch))return denied(id,400);const result=await writer.writeObservation(x.key,today,x.metric,x.value,x.expected,x.expectedDataEpoch,signal);return result.state==='committed'?ok(result.receipt):denied(id,503);}
   if(path===base+'/import/approve'){const x=await post();if(!exact(x,['zone','from','to'])||typeof x.zone!=='string'||!date(x.from)||!date(x.to))return denied(id,400);const result=await writer.approveImportScope(x.zone,x.from,x.to,signal);return result?ok(result):denied(id);}
   if(path===base+'/import/importPacerBatch'){const x=await post(),scopeId=r.headers.get('X-PCC-Import-Scope');if(!opaque(scopeId)||!exact(x,['key','expectedDataEpoch','rows'])||!opaque(x.key)||!integer(x.expectedDataEpoch)||!Array.isArray(x.rows)||x.rows.length<1||x.rows.length>MAX_BATCH||!x.rows.every(validImportRow))return denied(id,400);const result=await writer.importPacer(scopeId,x as unknown as ImportCommand,signal);return result.state==='committed'?ok(result.receipt):denied(id,503);}
   return denied(id,404);
  }catch{return denied(id,503);}
 };
 return Object.freeze({health,documents,enrolment,matches,handle});
}
