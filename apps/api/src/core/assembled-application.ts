import {createOwnerPrimaryProductivity,type OwnerPrimaryProductivityPolicy} from './owner-primary-productivity';
import {createOwnerPrimaryGateway,type OwnerPrimaryGatewayPolicy} from './owner-primary-gateway';
import {createMountedDirectoryRoute,type GatewayDirectoryWritePort} from '../modules/gateway/directory-route';
import {createNotesRoute} from '../modules/productivity/notes-route';
import {envelopeBytes} from '../modules/productivity/note-envelope';
import type {PrivateRecordBox} from './private-records';
import {createLibraryRoute} from '../modules/library/library-route';
import {createBillsRoute,isBillsPath} from '../modules/library/bills-route';
import {createOutingsRoute,isOutingsPath} from '../modules/library/outings-route';
import {createLearningRoute,isLearningPath} from '../modules/library/learning-route';
import {createExpensesRoute,isExpensesPath} from '../modules/library/expenses-route';
import {createHiddenFestivalsRoute,isHiddenFestivalsPath} from '../modules/library/hidden-festivals-route';
import {createNotesSharedPort,type NotesSharedProofPort} from './notes-shared-admission';
// Explicit authenticated composition. All feature reads use existing services and primary storage.
// No default authority, provider, credential, mutation admission or scheduler.
import {createMountedShortcutRoute} from '../modules/gateway/shortcut-route';
import type {ShortcutSharedProofPort} from './shortcuts-shared-admission';
import type {AdmissionDatabase} from './productivity-admission';
import {createFinanceRoute,type FinanceRoutePort} from '../modules/finance/route';
import {createHealthWriteRoute,type HealthWritePort} from './health-write-route';
import {handleHealthSelection,type HealthSelectionAuthority} from './health-selection-route';
import {createHealthSelectionFence} from './health-selection-fence';
import {createProductivityWriteRoute,type ProductivityWritePort} from './productivity-write-route';
import {createAuthenticatedApplication,type CompositionOptions} from './authenticated-application';
import type {ApplicationContext,FeatureRegistry,ModuleHandler} from './application';
import {createWellnessRecords} from './wellness-records';
import {stepsArrived} from '../modules/notifications/steps-reminder';
import {createGatewayStorage,type GatewayDatabase,type GatewayGuard,type GatewayRetentionProof} from '../modules/gateway/storage';
import type {GatewayPrimaryBinding} from '../modules/gateway/primary-read';
import {createPersistentProductivityRead,type ProductivityReadBinding} from '../modules/productivity/read-storage';
import type {ReadDatabase} from './productivity-reconciliation';
import type {Item,Kind} from '../modules/productivity/domain';
import {createHealthPersistence,type HealthAdmission} from '../modules/health/storage';
import {handleHealth,type Grant} from '../modules/health/service';
import type {Database} from './productivity-d1-batch';
import {createInboxPageReadStorage} from '../jobs/storage';
import {createInboxService,type InboxBinding} from '../jobs/inbox';
import type {PreferencesDatabase} from './preferences-storage';
import {createFestivalRead,createPublicNewsRead,createPublicNewsCacheRefresh,type PublicNewsCachePort} from '../modules/intelligence/public-news-cache';
import {createV2PrimaryPort,type V2PrimaryDatabase} from '../modules/intelligence/v2-primary-read';
import {readAuthenticatedPublicV2} from '../modules/intelligence/public-v2-read';
import {V2_PRIMARY_SELECT} from '../modules/intelligence/v2-primary-query';
import type {PublicV2Port} from '../modules/intelligence/upstream/v2-projection';
import {readAuthenticatedIntelligence,type RequestBinding} from '../modules/intelligence/persistent-read';
import {prepareAuthenticatedBriefingHome} from '../modules/intelligence/authenticated-home-summary';
import {INTELLIGENCE_PRIMARY_SELECT} from '../modules/intelligence/primary-query';
import {createPersistentIntelligenceStore,type PrimaryDatabase,type IndependentAuthority} from '../modules/intelligence/upstream/persistent-store';
import {readIntelligence} from '../modules/intelligence/upstream/read-service';
import {HTTP_STATUS,parsePageSize,revisionHeader,type ErrorCode} from '../../../../packages/shared-core/contracts';
import {provePage,type PageQuery,type PageTarget,type PageProof} from './page-proof';
type Resolve=(request:Request)=>Promise<ApplicationContext|null>;
export type ReadBinding=ProductivityReadBinding & RequestBinding;
export interface PageRetention {
 // Derive the exact ordered window, absence and lookahead independently of the primary DB.
 verify(binding:ReadBinding,query:PageQuery,bindingKey:string,targets:readonly PageTarget[],signal:AbortSignal):Promise<PageProof|null>;
}
type IntelligenceV2ReadPort=Readonly<{db:V2PrimaryDatabase;readAuthority:PublicV2Port['readAuthority']}>;
// A V2-only host needs no legacy inventory or fabricated V1 authority.
// Existing V1 and dual-version mounts keep their original contracts.
type IntelligenceReadPort=Readonly<{db:PrimaryDatabase;authority:IndependentAuthority;v2?:IntelligenceV2ReadPort}>|Readonly<{db:V2PrimaryDatabase;authority?:never;v2:IntelligenceV2ReadPort}>;
export type ReadPorts=Readonly<{
 gateway?:Readonly<{db:GatewayDatabase;viewKey(binding:ReadBinding):Promise<string|null>;retention:GatewayRetentionProof}>;
 productivity?:Readonly<{db:ReadDatabase;cursorKey:CryptoKey;retention:PageRetention}>;
 health?:Readonly<{db:Database;profile(binding:ReadBinding):Promise<string|null>;authority:HealthAdmission;selection?:HealthSelectionAuthority<ReadBinding>}>;
 automation?:Readonly<{db:PreferencesDatabase;retention:PageRetention}>;
 intelligence?:IntelligenceReadPort;
 publicNewsCache?:PublicNewsCachePort;
}>;
export type AssemblyOptions=Omit<CompositionOptions,'features'|'featureFactory'>&{readPorts:ReadPorts;productivityWrites?:ProductivityWritePort;ownerPrimaryProductivity?:Readonly<{db:AdmissionDatabase;policy:OwnerPrimaryProductivityPolicy;cursorKey:CryptoKey}>;healthWrites?:HealthWritePort;finance?:FinanceRoutePort;notes?:Readonly<{db:AdmissionDatabase;proof:NotesSharedProofPort}>;gatewayShortcuts?:Readonly<{db:AdmissionDatabase;proof:ShortcutSharedProofPort}>;gatewayDirectory?:GatewayDirectoryWritePort;ownerPrimaryGateway?:Readonly<{db:AdmissionDatabase;policy:OwnerPrimaryGatewayPolicy}>;privateRecords?:Readonly<{db:AdmissionDatabase;box:PrivateRecordBox}>;ownerNotes?:boolean;festivals?:boolean};
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
function binding(c:ApplicationContext):ReadBinding{
 const {kind,ownerId,sessionId,issuer,subject,expiresAtMs,revoked}=c.principal;
 if(revoked!==false)throw Error('UNAVAILABLE');
 return Object.freeze({principal:Object.freeze({kind,ownerId,sessionId,issuer,subject,expiresAtMs,revoked:false as const}),recipientScope:c.recipientScope,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,requestNowMs:c.requestNowMs,scopeExpiresAtMs:c.scopeExpiresAtMs});
}
const identity=(b:ReadBinding)=>JSON.stringify([b.principal,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs]);
async function fresh(resolve:Resolve,r:Request,expected:ReadBinding,clock:()=>number):Promise<ReadBinding|null>{
 if(r.signal.aborted)return null;
 const c=await resolve(r);if(!c)return null;const b=binding(c),now=clock();
 return !r.signal.aborted&&identity(b)===identity(expected)&&Number.isSafeInteger(now)&&now>=expected.requestNowMs&&now<b.scopeExpiresAtMs?b:null;
}
const fail=(code:ErrorCode,id:string)=>Response.json({ok:false,error:{code,correlationId:id}},{status:HTTP_STATUS[code]});
const ok=(data:unknown,revision?:number)=>Response.json({ok:true,data},{headers:revision===undefined?{}:{ETag:revisionHeader(revision)}});
const blocked:GatewayGuard={admission:async()=> 'blocked',commit:async p=>({attemptKey:p.capture.attemptKey,outcome:'unresolved'}),reconcile:async(_b,attemptKey)=>({attemptKey,outcome:'unresolved'})};
function gatewayRead(port:NonNullable<ReadPorts['gateway']>,resolve:Resolve,clock:()=>number):ModuleHandler{
 return async(r,c,id)=>{
  const initial=binding(c);
  async function current():Promise<GatewayPrimaryBinding|null>{
   const b=await fresh(resolve,r,initial,clock);if(!b)return null;
   const viewKey=await port.viewKey(b);if(!opaque(viewKey)||!await fresh(resolve,r,initial,clock))return null;
   // Independent non-secret view key; never a raw session secret or CSRF.
   return Object.freeze({...b,viewKey});
  }
  const path=new URL(r.url).pathname;
  if(path==='/api/v1/launcher/scope'){
   const b=await current();return b?ok({ownerId:b.principal.ownerId,viewKey:b.viewKey,authorityEpoch:b.authorityEpoch,visibility:'approved'}):fail('UNAVAILABLE',id);
  }
  if(path!=='/api/v1/launcher/directory')return fail('NOT_FOUND',id);
  const result=await createGatewayStorage(port.db,{current},blocked,clock,port.retention).read();
  return result&&!r.signal.aborted?ok(result):fail('UNAVAILABLE',id);
 };
}
const detail=(r:Item)=>({id:r.id,kind:r.kind,title:r.title,due:r.due,priority:r.priority,category:r.category,status:r.status,revision:r.revision,milestones:r.milestones.map(m=>({id:m.id,title:m.title,done:m.done}))});
function productivityRead(port:NonNullable<ReadPorts['productivity']>,resolve:Resolve,clock:()=>number):ModuleHandler{
 return async(r,c,id)=>{
  const u=new URL(r.url),m=/^\/api\/v1\/(tasks|goals)(?:\/([A-Za-z0-9_-]{1,128}))?$/.exec(u.pathname);
  if(!m)return fail('NOT_FOUND',id);
  const kind:Kind=m[1]==='tasks'?'task':'goal',itemId=m[2]??null,initial=binding(c),scope={ownerScope:initial.principal.ownerId,kind};
  let invalid=false;u.searchParams.forEach((_v,k)=>{if(k!=='limit'&&k!=='cursor')invalid=true});
  const limit=parsePageSize(u.searchParams.get('limit')??undefined),cursor=u.searchParams.get('cursor');
  if(invalid||u.searchParams.getAll('limit').length>1||u.searchParams.getAll('cursor').length>1||limit===null||limit>25||(itemId!==null&&u.search))return fail('INVALID_INPUT',id);
  const storage=createPersistentProductivityRead(port.db,initial,port.cursorKey,clock);
  async function read():Promise<{items:Item[];nextCursor:string|null;after:string|null;error?:ErrorCode}>{
   if(itemId!==null){const x=await storage.read(scope,itemId);return x.ok?{items:x.data?[x.data]:[],nextCursor:null,after:null}:{items:[],nextCursor:null,after:null,error:x.code};}
   const x=await storage.listWindow(scope,limit!,cursor);return x.ok?x.data:{items:[],nextCursor:null,after:null,error:x.code};
  }
  const first=await read();if(first.error)return fail(first.error,id);
  const targets=first.items.map(x=>{const sourceKey=JSON.stringify([x.ownerScope,x.kind,x.id]);return {sourceKey,recordKey:sourceKey,sortKey:x.id,revision:x.revision};});
  const query:PageQuery={domain:'productivity',kind,id:itemId,cursor,after:first.after,limit,nextBoundary:first.nextCursor===null?null:first.items[limit-1]!.id};
  if(!await fresh(resolve,r,initial,clock))return fail('UNAVAILABLE',id);
  const until=await provePage({identity:identity(initial),query,targets,deadline:initial.scopeExpiresAtMs,signal:r.signal,clock,verify:(q,key,t,s)=>port.retention.verify(initial,q,key,t,s)});
  if(until===null)return fail('UNAVAILABLE',id);
  const after=await read();
  if(after.error||JSON.stringify(after)!==JSON.stringify(first)||!await fresh(resolve,r,initial,clock)||clock()>=until)return fail('UNAVAILABLE',id);
  if(itemId!==null){const item=after.items[0];return item?ok(detail(item),item.revision):fail('NOT_FOUND',id);}
  return ok({items:after.items.slice(0,limit).map(detail),nextCursor:after.nextCursor});
 };
}
function healthSelection(port:NonNullable<ReadPorts['health']>,resolve:Resolve,origin:string,clock:()=>number):ModuleHandler{
 return (r,c,id)=>{
  const initial=binding(c);
  return handleHealthSelection(r,{origin,csrf:c.principal.csrf,deadline:c.scopeExpiresAtMs,authority:port.selection,clock,fresh:()=>fresh(resolve,r,initial,clock),
   verifyCurrent:async(b,s,signal)=>{
    if(signal.aborted||await port.profile(b)!==s.profileId)return false;
    const g=await port.authority.grant(c.principal,s.profileId,clock()),now=clock();
    // Selection revision is the independently approved monotonic grant generation
    // in this optional port. No old A grant can survive A->B->A.
    return !!g&&!signal.aborted&&g.ownerId===b.principal.ownerId&&g.sessionId===b.principal.sessionId&&g.profileId===s.profileId&&g.readAllowed===true&&g.authorityVersion===s.revision&&Number.isSafeInteger(g.expiresAtMs)&&g.expiresAtMs>now&&g.expiresAtMs<=b.scopeExpiresAtMs;
   }},id);
 };
}
function healthRead(port:NonNullable<ReadPorts['health']>,resolve:Resolve,clock:()=>number):ModuleHandler{
 return async(r,c,id)=>{
  const u=new URL(r.url),initial=binding(c),requestedProfile=await port.profile(initial);
  if(!opaque(requestedProfile)||!await fresh(resolve,r,initial,clock))return fail('FORBIDDEN',id);
  const profile:string=requestedProfile;
  async function grant():Promise<Grant|null>{
   const b=await fresh(resolve,r,initial,clock);if(!b||await port.profile(b)!==profile)return null;
   const g=await port.authority.grant(c.principal,profile,clock()),now=clock();
   if(!g||g.ownerId!==b.principal.ownerId||g.profileId!==profile||g.sessionId!==b.principal.sessionId||g.readAllowed!==true||!Number.isSafeInteger(g.authorityVersion)||g.authorityVersion<1||!Number.isSafeInteger(g.expiresAtMs)||g.expiresAtMs<=now||g.expiresAtMs>b.scopeExpiresAtMs)return null;
   return Object.freeze({...g,writeAllowed:false});
  }
  const g=await grant();if(!g)return fail('FORBIDDEN',id);
  const sameGrant=async()=>{const next=await grant();return !!next&&JSON.stringify(next)===JSON.stringify(g)&&!!await fresh(resolve,r,initial,clock)&&clock()<g.expiresAtMs;};
  if(u.pathname==='/api/v1/health/profile'&&!u.search)return await sameGrant()?ok({profileId:profile}):fail('UNAVAILABLE',id);
  if(u.pathname!=='/api/v1/health/'+profile+'/summary')return fail('NOT_FOUND',id);
  // Read-only trusted admission must prove exact current profile consent, retention,
  // field policy and local day in the same SQL batch as the selected rows.
  const admission:HealthAdmission={grant:async(p,requested)=>p.ownerId===g.ownerId&&p.sessionId===g.sessionId&&requested===profile&&await sameGrant()?g:null,
   prepare:async(candidate,mode)=>mode==='read'&&JSON.stringify(candidate)===JSON.stringify(g)&&await sameGrant()?port.authority.prepare(g,'read'):null};
  const response=await handleHealth(r,c.principal,clock(),id,createHealthPersistence(port.db,admission));
  return await sameGrant()?response:fail('UNAVAILABLE',id);
 };
}
function automationRead(port:NonNullable<ReadPorts['automation']>,resolve:Resolve,clock:()=>number):ModuleHandler{
 return async(r,c,id)=>{
  const u=new URL(r.url);if(u.pathname!=='/api/v1/notifications')return fail('NOT_FOUND',id);
  let invalid=false;u.searchParams.forEach((_v,k)=>{if(k!=='limit'&&k!=='cursor')invalid=true});
  const limit=parsePageSize(u.searchParams.get('limit')??undefined),cursor=u.searchParams.get('cursor');
  if(invalid||u.searchParams.getAll('limit').length>1||u.searchParams.getAll('cursor').length>1||limit===null||limit>100)return fail('INVALID_INPUT',id);
  const initial=binding(c),b:InboxBinding={ownerScope:c.principal.ownerId,recipientScope:c.recipientScope,sessionId:c.principal.sessionId,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,expiresAtMs:c.scopeExpiresAtMs};
  let proofDeadline=0;
  const storage=createInboxPageReadStorage(port.db,initial,async(query,targets)=>{
   if(!await fresh(resolve,r,initial,clock))return null;
   const until=await provePage({identity:identity(initial),query,targets,deadline:initial.scopeExpiresAtMs,signal:r.signal,clock,verify:(q,key,t,s)=>port.retention.verify(initial,q,key,t,s)});
   if(until===null)return null;proofDeadline=until;return until;
  },clock);
  const service=createInboxService({...storage,markRead:async()=>({ok:false,code:'UNAVAILABLE'}),reconcile:async()=>null},clock);
  const page=await service.list(b,cursor,limit);if(!page.ok)return fail(page.code,id);
  if(!await fresh(resolve,r,initial,clock)||clock()>=proofDeadline)return fail('UNAVAILABLE',id);
  return ok(page.data);
 };
}
function intelligenceRead(port:NonNullable<ReadPorts['intelligence']>,resolve:Resolve,clock:()=>number):ModuleHandler{
 return async(r,c,id)=>{
  const u=new URL(r.url);if(u.search||!['/api/v1/briefing','/api/v1/calendar','/api/v1/intelligence/v2'].includes(u.pathname))return fail('NOT_FOUND',id);
  const initial=binding(c);
  if(u.pathname==='/api/v1/intelligence/v2'){
   if(!port.v2||!Object.is(port.db,port.v2.db))return fail('UNAVAILABLE',id);
   const v2=await readAuthenticatedPublicV2(initial,()=>fresh(resolve,r,initial,clock),createV2PrimaryPort(port.v2.db,V2_PRIMARY_SELECT,port.v2.readAuthority,clock),r.signal,clock);
   return v2.ok&&!r.signal.aborted?ok(v2.data):fail(v2.ok?'UNAVAILABLE':v2.code,id);
  }
  if(!port.authority)return fail('NOT_FOUND',id);
  const legacy=port;
  const result=await readAuthenticatedIntelligence(()=>fresh(resolve,r,initial,clock),b=>createPersistentIntelligenceStore(legacy.db,INTELLIGENCE_PRIMARY_SELECT,legacy.authority,b,clock),readIntelligence,clock);
  return result.ok&&!r.signal.aborted?ok(u.pathname.endsWith('/briefing')?result.data.briefing:result.data.calendar):fail(result.ok?'UNAVAILABLE':result.code,id);
 };
}
// The actual notes delegate is request-local: no shared mutable request/session,
// no implicit authority and no alternate ledger. The route rechecks the exact
// request-bound context and CSRF, and the core rechecks independent proof.
const isNotes=(r:Request)=>/^\/api\/v1\/notes(?:\/|$)/.test(new URL(r.url).pathname);
function notesHandler(port:NonNullable<AssemblyOptions['notes']>,resolve:Resolve,origin:string,clock:()=>number):ModuleHandler{
 return async(r,c,id)=>{
  const route=createNotesRoute(async(_binding,signal,deadline)=>{
   if(signal.aborted||r.signal.aborted||clock()>=deadline)return null;
   return createNotesSharedPort(port.db,c,port.proof,()=>resolve(r),clock,signal,deadline);
  },resolve,envelopeBytes,origin,clock);
  return r.method==='GET'?route.read(r,c,id):route.mutate(r,c,id);
 };
}
export function createAssembledApplication(options:AssemblyOptions){
 const {readPorts,productivityWrites,ownerPrimaryProductivity,healthWrites,finance,notes,gatewayShortcuts,gatewayDirectory,ownerPrimaryGateway,privateRecords,ownerNotes,festivals,...auth}=options,clock=auth.clock??Date.now;
 return createAuthenticatedApplication({...auth,features:{},featureFactory:resolve=>{
  const write=productivityWrites&&readPorts.productivity&&productivityWrites.db===readPorts.productivity.db&&(!productivityWrites.canonicalOnly||Object.is(productivityWrites.db,auth.db))?createProductivityWriteRoute(productivityWrites,resolve,clock):null;
  const health=readPorts.health;
  const healthWriteEnabled=!!(healthWrites&&health&&Object.is(healthWrites.db,health.db));
  // Bind the entire data request, not merely the latest profile ID. The same
  // expected generation reaches read, write-status, mutation and receipt proof.
  // No generation header is needed on the existing single-profile mount.
  const healthData=(r:Request)=>{
   if(!health)return null;
   const selection=health.selection;
   const fence=selection?createHealthSelectionFence<ReadBinding,ApplicationContext['principal'],Grant>(r,{
    list:(b,signal)=>selection.list(b,signal),profile:b=>health.profile(b),grant:(p,id,n)=>health.authority.grant(p,id,n)
   }):null;
   const port:NonNullable<ReadPorts['health']>=fence?{...health,profile:fence.profile,authority:{
    grant:fence.grant,prepare:(...args)=>health.authority.prepare(...args)
   }}:health;
   return {read:healthRead(port,resolve,clock),write:healthWriteEnabled&&healthWrites?createHealthWriteRoute(healthWrites,{profile:b=>port.profile(binding(b)),grant:(p,id,n)=>port.authority.grant(p,id,n)},resolve,auth.origin,clock):null};
  };
  const healthSelect=health?.selection?healthSelection(health,resolve,auth.origin,clock):null;
  const primary=ownerPrimaryProductivity&&!readPorts.productivity&&!productivityWrites&&!notes&&Object.is(ownerPrimaryProductivity.db,auth.db)?createOwnerPrimaryProductivity(ownerPrimaryProductivity.db,ownerPrimaryProductivity.policy,ownerPrimaryProductivity.cursorKey,resolve,clock,privateRecords&&Object.is(privateRecords.db,auth.db)?privateRecords.box:null):null;
  const productivity=readPorts.productivity?productivityRead(readPorts.productivity,resolve,clock):null;
  // The notes mount is admitted only on the same authenticated primary DB and
  // with explicit independent proof; existing productivity routes remain intact.
  const notesRoute=notes&&Object.is(notes.db,auth.db)&&readPorts.productivity&&Object.is(notes.db,readPorts.productivity.db)?notesHandler(notes,resolve,auth.origin,clock):null;
  // Notes and Prompts have their own feature and records: nothing here can hold back the planner.
  // Mounted without a key too, so the pages can say they are unavailable.
  const records=privateRecords&&Object.is(privateRecords.db,auth.db)?privateRecords:null,held=async(r:Request,c:ApplicationContext)=>await fresh(resolve,r,binding(c),clock)!==null;
  const texts=createLibraryRoute(records,held,clock),bills=createBillsRoute(records,held,clock),hiddenFestivals=createHiddenFestivalsRoute(records,held,clock),outings=createOutingsRoute(records,held,clock),learning=createLearningRoute(records,held,clock),expenses=createExpensesRoute(records,held,clock);
  const library:ModuleHandler|null=ownerNotes?(r,c,id)=>{const {pathname}=new URL(r.url);return (isBillsPath(pathname)?bills:isHiddenFestivalsPath(pathname)?hiddenFestivals:isOutingsPath(pathname)?outings:isLearningPath(pathname)?learning:isExpensesPath(pathname)?expenses:texts)(r,c,id);}:null;
  const financeRoute=finance&&Object.is(finance.db,auth.db)?createFinanceRoute(finance,resolve,auth.origin,clock):null;
  const g=readPorts.gateway;
  const primaryGateway=ownerPrimaryGateway&&!g&&!gatewayDirectory&&!gatewayShortcuts&&Object.is(ownerPrimaryGateway.db,auth.db)?createOwnerPrimaryGateway(ownerPrimaryGateway.db,ownerPrimaryGateway.policy,resolve,clock):null;
  const shortcut= gatewayShortcuts&&g&&Object.is(gatewayShortcuts.db,auth.db)&&Object.is(gatewayShortcuts.db,g.db)?createMountedShortcutRoute(gatewayShortcuts.db,{
   currentView:async(c,signal)=>{const v=await gatewayShortcuts.proof.currentView(c,signal);return !signal.aborted&&opaque(v)&&await g.viewKey(binding(c))===v?v:null;},
   prove:(c,q,s)=>gatewayShortcuts.proof.prove(c,q,s)
  },resolve,auth.origin,clock):null;
  const intelligence=readPorts.intelligence;
  const legacyIntelligence=intelligence?.authority?intelligence:null;
  // Only V2-only mounting is new; bind it to the actual authenticated primary.
  // The original legacy/dual contract and request-level V2 DB identity remain.
  const mountedIntelligence=intelligence&&(legacyIntelligence||Object.is(intelligence.db,auth.db))?intelligence:null;
  // Directory mutations exist only with the explicit shared provider on the authenticated primary.
  const directory=g&&gatewayDirectory&&Object.is(g.db,auth.db)&&Object.is(gatewayDirectory.db,auth.db)?createMountedDirectoryRoute(g,gatewayDirectory,resolve,auth.origin,clock):null;
  const wellness=privateRecords&&!health&&Object.is(privateRecords.db,auth.db)?createWellnessRecords(privateRecords.db,privateRecords.box,clock,primary&&ownerPrimaryProductivity?dates=>stepsArrived({db:privateRecords.db,policy:ownerPrimaryProductivity.policy,box:privateRecords.box},dates,clock()):undefined):null;
  const publicNews=readPorts.publicNewsCache&&!intelligence&&Object.is(readPorts.publicNewsCache.db,auth.db)?readPorts.publicNewsCache:null;
  const features:FeatureRegistry={
   ...(publicNews?{intelligence:{enabled:true,read:createPublicNewsRead(publicNews,resolve,clock),mutate:createPublicNewsCacheRefresh(publicNews,resolve,clock)} as const}:festivals&&!intelligence?{intelligence:{enabled:true,read:createFestivalRead(clock)} as const}:{}),
   ...(shortcut?{'gateway-shortcuts':{enabled:true,read:shortcut,mutate:shortcut,reconcile:shortcut} as const}:{}),
   ...(primaryGateway?{gateway:{enabled:true,read:primaryGateway.directory,combined:primaryGateway.applications,mutate:primaryGateway.directory,reconcile:primaryGateway.directory},'gateway-shortcuts':{enabled:true,read:primaryGateway.shortcuts,mutate:primaryGateway.shortcuts,reconcile:primaryGateway.shortcuts}} as const:{}),
   ...(library?{notes:{enabled:true,read:library,mutate:library} as const}:{}),
   ...(financeRoute?{finance:{enabled:true,...financeRoute} as const}:{}),
   ...(mountedIntelligence?{intelligence:{enabled:true,read:intelligenceRead(mountedIntelligence,resolve,clock),...(legacyIntelligence?{prepareHome:(r:Request,c:ApplicationContext,signal:AbortSignal)=>{const initial=binding(c);return prepareAuthenticatedBriefingHome(initial,()=>fresh(resolve,r,initial,clock),legacyIntelligence,signal,clock);}}:{})} as const}:{}),
   ...(primary?{productivity:{enabled:true,read:primary.read,mutate:primary.mutate,reconcile:primary.reconcile} as const}:{}),
   ...(productivity?{productivity:{enabled:true,
    read:async(r:Request,c:ApplicationContext,id:string)=>isNotes(r)?(notesRoute?notesRoute(r,c,id):fail('NOT_FOUND',id)):new URL(r.url).pathname==='/api/v1/productivity/write-status'?(write?write.status(r,c,id):ok({writable:false})):productivity(r,c,id),
    ...(write||notesRoute?{mutate:async(r:Request,c:ApplicationContext,id:string)=>isNotes(r)?(notesRoute?notesRoute(r,c,id):fail('NOT_FOUND',id)):write?write.mutate(r,c,id):fail('NOT_FOUND',id)}:{}),
    ...(notesRoute||write?{reconcile:async(r:Request,c:ApplicationContext,id:string)=>isNotes(r)?(notesRoute?notesRoute(r,c,id):fail('NOT_FOUND',id)):write?write.reconcile(r,c,id):fail('UNAVAILABLE',id)}:{})
   } as const}:{}),
   ...(g?{gateway:{enabled:true,read:directory??gatewayRead(g,resolve,clock),...(directory?{mutate:directory,reconcile:directory}:{})} as const}:{}),
   ...(wellness?{health:{enabled:true,...wellness} as const}:{}),
   ...(health?{health:{enabled:true,read:async(r:Request,c:ApplicationContext,id:string)=>{
    const routes=healthData(r)!;
    return /^\/api\/v1\/health\/[A-Za-z0-9_-]{1,128}\/write-status$/.test(new URL(r.url).pathname)?(routes.write?routes.write.status(r,c,id):ok({state:'unavailable'})):routes.read(r,c,id);
   },...(healthWriteEnabled?{mutate:(r:Request,c:ApplicationContext,id:string)=>healthData(r)!.write!.mutate(r,c,id),reconcile:(r:Request,c:ApplicationContext,id:string)=>healthData(r)!.write!.reconcile(r,c,id)}:{}),...(healthSelect?{selectProfile:healthSelect}:{})} as const}:{}),
   ...(readPorts.automation?{automation:{enabled:true,read:automationRead(readPorts.automation,resolve,clock)} as const}:primary?.reminders?{automation:{enabled:true,read:primary.reminders} as const}:{})
  };
  return Object.freeze(features);
 }});
}
