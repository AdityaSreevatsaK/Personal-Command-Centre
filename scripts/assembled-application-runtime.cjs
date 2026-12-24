// Node application + local Workerd D1 integration. The Worker fetch is a 404 stub.
// Session client runs in Node; built asset bytes are checked, React is not mounted.
// No hosted binding, provider, production credentials, or mutation/cron activation.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),lock=fs.readFileSync(path.join(root,'package-lock.json'));
a.equal(fs.readFileSync(path.join(root,'reviewed-lock.sha256'),'utf8').trim(),createHash('sha256').update(lock).digest('hex')+'  package-lock.json');
const {Miniflare,convertV4MiniflareOptions}=createRequire(path.join(root,'node_modules/wrangler/package.json'))('miniflare');
const {createAssembledApplication}=require('../.build/apps/api/src/core/assembled-application');
const {bindingIdentity}=require('../.build/apps/api/src/modules/gateway/primary-read');
const {createSessionClient}=require('../.build/apps/web/src/modules/workspace/session-client');
const {createScopedReadTransport}=require('../.build/apps/web/src/core/scoped-read');
const {occurrenceKey}=require('../.build/packages/shared-core/contracts');
const origin='https://app.invalid',issuer='https://issuer.invalid',owner='synthetic-owner',recipient='synthetic-recipient',subject='synthetic-subject',profile='synthetic-profile';
const oidc={issuer,clientId:'synthetic-client',authorizationEndpoint:issuer+'/authorize',redirectUri:origin+'/api/v1/auth/callback',owner:{ownerId:owner,issuer,subject}};
const cookie=(r,n)=>r.headers.getSetCookie().find(x=>x.startsWith(n+'='))?.split(';')[0];
const sourceKey=JSON.stringify([owner,'task','synthetic-task']),goalKey=JSON.stringify([owner,'goal','synthetic-goal']);
const categoryKey=JSON.stringify([owner,'gateway-category','synthetic-category']),linkKey=JSON.stringify([owner,'gateway-link','synthetic-link']);
const targetsEqual=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const target=(sourceKey,revision=1)=>({sourceKey,revision});
const stamp=n=>new Date(n).toISOString(),day=n=>new Date(n+330*60000).toISOString().slice(0,10);
const readFixture=n=>fs.readFileSync(path.join(root,'packages/testing/fixtures/'+n+'.sql'),'utf8');
function statements(sql){return sql.replace(/^\s*--[^\n]*$/gm,'').trim().split(/(?<=;)\s*(?=(?:CREATE|INSERT|DROP|PRAGMA|ALTER|UPDATE|DELETE|SELECT)\b)/i).map(x=>x.trim()).filter(Boolean);}
async function fixture(t,disabled=[],large=false){
 const options=convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response(null,{status:404})}}',host:'127.0.0.1',port:0,cf:false,d1Databases:{DB:'synthetic-assembly'}});
 a.equal(options.resourcePersistencePath,undefined);const mf=new Miniflare({...options,enableDevRegistry:false});t.after(()=>mf.dispose());const db=await mf.getD1Database('DB');
 async function run(sql,...args){const r=await db.prepare(sql).bind(...args).run();a.equal(r.success,true);}
 for(const n of ['security-auth','application-preferences','productivity-storage','gateway-directory','assembled-health','intelligence-snapshot','inbox-read-invariant']){
  const rs=await db.batch(statements(readFixture(n)).map(s=>db.prepare(s)));a.ok(rs.every(x=>x.success),n);
 }
 const now=Date.now(),today=day(now),iso=stamp(now-1000);
 await run('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)',owner,issuer,subject,1,1,1);
 await run('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)',owner,recipient,1,1,1,1,1);
 await run('INSERT INTO app_preferences VALUES(?,?,?,?)',owner,'dark','comfortable',1);
 const task={ownerScope:owner,id:'synthetic-task',kind:'task',title:'Synthetic task',due:iso,priority:'normal',category:null,status:'open',deleted:false,revision:1,createdAt:iso,updatedAt:iso,generation:0,milestones:[]};
 const goal={...task,id:'synthetic-goal',kind:'goal',title:'Synthetic goal',due:null,generation:null};
 const tasks=[task,...(large?Array.from({length:26},(_,i)=>({...task,id:'synthetic-task-'+String(i).padStart(2,'0'),title:'Synthetic task '+i,generation:null})):[])];
 const sources=[...tasks,goal];
 const keyFor=x=>JSON.stringify([owner,x.kind,x.id]);
 // Independent, immutable synthetic admitted inventory from declared seeds, not DB query results.
 const sourceInventory=Object.freeze(sources.map(x=>Object.freeze({kind:x.kind,target:Object.freeze({sourceKey:keyFor(x),recordKey:keyFor(x),sortKey:x.id,revision:x.revision})})));
 for(const x of sources)await run('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)',keyFor(x),owner,x.kind,x.id,x.revision,x.generation,JSON.stringify(x));
 for(const key of [...sources.map(keyFor),categoryKey,linkKey])await run('INSERT INTO tx_retention VALUES(?,?,?,?,?)',key,owner,recipient,1,1);
 await run('INSERT INTO gateway_directory_rows VALUES(?,?,?,?,?,?,?,?,?)',owner,'synthetic-category','category','approved','Synthetic category',0,1,null,null);
 await run('INSERT INTO gateway_directory_rows VALUES(?,?,?,?,?,?,?,?,?)',owner,'synthetic-link','link','approved','Synthetic link',0,1,'synthetic-category','https://example.invalid/');
 const identity={ownerScope:owner,recipientScope:recipient,domain:'productivity',type:'task',sourceId:task.id,ruleId:'task.due',logicalOccurrenceId:'synthetic-occurrence',generation:0,channel:'in_app'};
 const recordKey=occurrenceKey(identity),notification={ownerScope:owner,recipientScope:recipient,sourceRevision:1,configRevision:1,authorityEpoch:1,identity,recordKey,scheduledForUtc:iso,revision:3,fence:1,lease:null,intent:false,state:'delivered',dispatch:{eligible:false,safeCode:null,notBeforeUtc:null,attempts:1,maxAttempts:3},receiptId:'synthetic-receipt',readAt:null};
 const notifications=[notification];
 if(large){const identity2={...identity,generation:1,logicalOccurrenceId:'synthetic-occurrence-two'};notifications.push({...notification,identity:identity2,recordKey:occurrenceKey(identity2),receiptId:'synthetic-receipt-z'});}
 const inboxInventory=Object.freeze(notifications.map(n=>Object.freeze({sourceKey,recordKey:n.recordKey,sortKey:n.receiptId,revision:n.revision})));
 for(const n of notifications)await run('INSERT INTO tx_occurrence VALUES(?,?,?,?,?,?,?,?)',n.recordKey,sourceKey,owner,recipient,n.identity.generation,n.revision,'delivered',JSON.stringify(n));
 const settings={heightMm:null,goals:{steps:null,waterMl:null,startWeightG:null,targetWeightG:null},nativeActivity:Object.fromEntries(['steps','distanceMm'].map(m=>[m,{status:'unavailable',refreshCoverage:'unknown',lastSuccessfulAt:null}]))};
 await run('INSERT INTO fixture_health_profile VALUES(?,?,?,?)',owner,profile,1,1);
 await run('INSERT INTO health_settings VALUES(?,?,?)',owner,profile,JSON.stringify(settings));
 await run('INSERT INTO health_observation VALUES(?,?,?,?,?,?,?,?,?)',owner,profile,today,'waterMl',250,1,'manual',iso,iso);
 // Synthetic metadata has the real reader's schema, never fetched from a provider.
 const common={revision:1,validUntil:stamp(now+3600000),display:true,store:true,verifiedFirstParty:true,kind:'recorded'};
 const ar={...common,source:'arxiv',document:'https://info.arxiv.org/help/bulk_data.html',edition:'synthetic',region:'global'};
 const ca={...common,source:'cag-holidays',document:'https://cag.gov.in/en/pages/single/page-defence-new-delhi-holidaylist',edition:'2026',region:'New Delhi office'};
 const snapshot=JSON.stringify({batches:[{rights:ar,observedAt:iso,headlines:[{id:'arxiv-0000.00000',title:'Synthetic research record',category:'ai_ml',submittedAt:iso,eventDate:null,url:'https://arxiv.org/abs/0000.00000',publisher:'arXiv',kind:'research_preprint'}],events:[]},{rights:ca,observedAt:iso,headlines:[],events:[{id:'cag:2026-12-15:Synthetic calendar entry',title:'Synthetic calendar entry',date:'2026-12-15',publisher:'Comptroller and Auditor General of India',url:ca.document,region:ca.region,edition:ca.edition,kind:'office_holiday',classification:'gazetted'}]}],runFailed:false});
 const digest=createHash('sha256').update(snapshot).digest('hex');
 await run('INSERT INTO intelligence_snapshot VALUES(?,?,?,?,?,?,?)',owner,1,1,1,1,snapshot,digest);
 const authKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']),cursorKey=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256',length:256},false,['sign','verify']);
 let mode='valid',retentionDenied=false,healthDenied=false,sourceDenied=false,assetCalls=0,featureCalls=0;
 const scopeAuthority={async resolve(p,epoch){if(mode==='denied')return null;return {ownerId:mode==='foreign'?'foreign-owner':p.ownerId,sessionId:p.sessionId,authorityEpoch:epoch,recipientScope:recipient,recoveryEpoch:1,configRevision:1,expiresAtMs:mode==='expired'?Date.now()-1:p.expiresAtMs};}};
 const verifier={async exchangeVerified(x){return {iss:x.issuer,sub:subject,aud:x.clientId,nonce:x.nonce,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+300};}};
 const proof=(b,bindingKey,targets)=>({bindingKey,targets:structuredClone(targets),allowed:true,observedAtMs:Date.now(),validUntilMs:Math.min(b.scopeExpiresAtMs,Date.now()+15000)});
 // Independent page authority selects the expected window from admitted inventory,
 // including the lookahead and absence, and never echoes an unverified primary target.
 const verifyPage=async(b,q,key,targets,signal)=>{
  featureCalls++;
  if(retentionDenied||signal.aborted||b.principal.ownerId!==owner||b.recipientScope!==recipient||b.authorityEpoch!==1||b.recoveryEpoch!==1||b.configRevision!==1)return null;
  if(q.domain==='productivity'&&q.cursor!==null){
   const message=new TextEncoder().encode(JSON.stringify(['pcc-productivity-page-v1',owner,recipient,b.principal.sessionId,b.authorityEpoch,b.recoveryEpoch,b.configRevision,q.kind,q.after]));
   const parts=q.cursor.split('.');if(parts.length!==2||parts[0]!==q.after||!/^[a-f0-9]{64}$/.test(parts[1])||!await crypto.subtle.verify('HMAC',cursorKey,Uint8Array.from(parts[1].match(/../g),x=>parseInt(x,16)),message))return null;
  }
  const inventory=q.domain==='inbox'?inboxInventory:sourceInventory.filter(x=>x.kind===q.kind).map(x=>x.target);
  const expected=[...inventory].filter(x=>q.id!==null?x.sortKey===q.id:x.sortKey>(q.after??'')).sort((x,y)=>x.sortKey<y.sortKey?-1:x.sortKey>y.sortKey?1:0).slice(0,q.id!==null?1:q.limit+1);
  const next=expected.length>q.limit?expected[q.limit-1].sortKey:null;
  if(q.nextBoundary!==next||!targetsEqual(targets,expected))return null;
  return proof(b,key,expected);
 };
 const readPorts={
  gateway:{db,viewKey:async()=>{featureCalls++;return 'synthetic-view';},retention:{verify:async(b,targets)=>!retentionDenied&&targetsEqual(targets,[target(categoryKey),target(linkKey)])?proof(b,bindingIdentity(b),targets):null}},
  productivity:{db,cursorKey,retention:{verify:verifyPage}},
  health:{db,profile:async()=>{featureCalls++;return healthDenied?null:profile;},authority:{
   grant:async(p,id)=>healthDenied||id!==profile?null:{ownerId:p.ownerId,profileId:id,sessionId:p.sessionId,authorityVersion:1,expiresAtMs:p.expiresAtMs,today,readAllowed:true,writeAllowed:false},
   prepare:async(g,mode)=>{if(healthDenied||mode!=='read')return null;const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";const before={sql:'EXISTS(SELECT 1 FROM auth_session s JOIN auth_owner_authority a ON a.owner=s.owner AND a.epoch=s.epoch JOIN app_owner_scope b ON b.owner=s.owner AND b.authority_epoch=s.epoch JOIN fixture_health_profile p ON p.owner_id=s.owner WHERE s.owner=? AND s.session_id=? AND s.revoked=0 AND s.expires_at=? AND s.expires_at>'+dbNow+' AND a.active=1 AND a.reconciled=1 AND b.recipient=? AND b.recovery_epoch=1 AND b.config_revision=1 AND b.enabled=1 AND b.reconciled=1 AND p.profile_id=? AND p.version=? AND p.allowed=1)',args:[g.ownerId,g.sessionId,g.expiresAtMs,recipient,g.profileId,g.authorityVersion]};return {before,execute:{sql:'0',args:[]},replay:{sql:'0',args:[]},after:before,effects:[]};}
  }},
  automation:{db,retention:{verify:verifyPage}},
  intelligence:{db,authority:{readCurrent:async b=>{featureCalls++;return sourceDenied?null:{ownerScope:owner,authorityEpoch:1,purgeEpoch:1,recoveryEpoch:1,stateRevision:1,admittedSnapshotDigest:digest,authorityExpiresAtMs:b.scopeExpiresAtMs,reconciled:true,revoked:false,retainFromLocalDate:day(now-86400000),purgedThroughLocalDate:null,rights:[ar,ca]};}}}
 };
 for(const id of disabled)delete readPorts[id];
 const web=path.join(root,'dist/web'),index=fs.readFileSync(path.join(web,'index.html'),'utf8');
 const assetPath=/src="(\/assets\/[A-Za-z0-9_-]+\.js)"/.exec(index)?.[1];a.ok(assetPath,'actual locked web build required');
 const assets=async req=>{assetCalls++;const pathname=new URL(req.url).pathname;if(pathname==='/')return new Response(index,{headers:{'Content-Type':'text/html'}});if(!/^\/assets\/[A-Za-z0-9_-]+\.(?:js|css)$/.test(pathname))return new Response(null,{status:404});return new Response(fs.readFileSync(path.join(web,pathname.slice(1))),{headers:{'Content-Type':pathname.endsWith('.js')?'text/javascript':'text/css'}});};
 const app=createAssembledApplication({origin,oidc,db,authKey,verifier,scopeAuthority,readPorts,assets});
 const req=(p,method='GET',headers={},body)=>app.fetch(new Request(origin+p,{method,headers,...(body===undefined?{}:{body})}));
 async function login(){const start=await req('/api/v1/auth/start','POST',{Origin:origin});a.equal(start.status,303);const browser=cookie(start,'__Host-pcc-login'),state=new URL(start.headers.get('location')).searchParams.get('state');a.ok(browser&&state);const cb=await req('/api/v1/auth/callback?state='+state+'&code=synthetic-code','GET',{Cookie:browser,'Sec-Fetch-Site':'cross-site'});a.equal(cb.status,303);const session=cookie(cb,'__Host-pcc-session');a.ok(session);return session;}
 return {db,req,login,assetPath,mode:x=>mode=x,denyRetention:()=>retentionDenied=true,denyHealth:()=>healthDenied=true,denySource:()=>sourceDenied=true,assetCalls:()=>assetCalls,featureCalls:()=>featureCalls};
}
const unwrap=async r=>{a.equal(r.status,200);a.equal(r.headers.get('Cache-Control'),'private, no-store');const x=await r.json();a.equal(x.ok,true);return x.data;};
test('Node application cookie login, built asset bytes and five persistent read services via local Workerd D1',{timeout:120000},async t=>{
 const f=await fixture(t);a.match(await (await f.req('/')).text(),/Sign in/);
 for(const p of ['/api/v1/me','/api/v1/home','/api/v1/tasks','/api/v1/launcher/directory','/api/v1/health/profile','/api/v1/notifications','/api/v1/briefing',f.assetPath])a.equal((await f.req(p)).status,401,p);
 a.equal(f.assetCalls(),0);a.equal(f.featureCalls(),0);
 const session=await f.login(),h={Cookie:session},get=p=>f.req(p,'GET',h);
 const me=await unwrap(await get('/api/v1/me'));a.deepEqual(me.capabilities,['intelligence','productivity','gateway','health','automation']);
 const transport=async(p,init)=>{const headers=new Headers(init.headers);headers.set('Cookie',session);if(init.method==='POST')headers.set('Origin',origin);return f.req(p,init.method,headers,init.body);};
 const browser=createSessionClient(transport);t.after(()=>browser.dispose());await browser.verify();a.equal(browser.getSnapshot().status,'ready');
 const key=browser.getSnapshot().instanceKey;a.ok(key);const browserRead=createScopedReadTransport({verify:s=>browser.verifyFeature(key,'productivity',s),invalidate:()=>browser.invalidate(key)},p=>p==='/api/v1/tasks',transport);
 a.equal((await (await browserRead('/api/v1/tasks',{method:'GET'})).json()).data.items[0].title,'Synthetic task');
 a.equal((await get('/')).status,200);a.equal((await get(f.assetPath)).status,200);a.equal(f.assetCalls(),2);
 const home=await unwrap(await get('/api/v1/home'));a.equal(home.features.filter(x=>x.enabled).length,5);
 a.deepEqual(await unwrap(await get('/api/v1/preferences')),{theme:'dark',density:'comfortable',revision:1});
 a.equal((await unwrap(await get('/api/v1/tasks'))).items[0].id,'synthetic-task');
 a.equal((await unwrap(await get('/api/v1/tasks/synthetic-task'))).title,'Synthetic task');
 a.equal((await unwrap(await get('/api/v1/goals'))).items[0].id,'synthetic-goal');
 const scope=await unwrap(await get('/api/v1/launcher/scope')),dir=await unwrap(await get('/api/v1/launcher/directory'));a.deepEqual(dir.scope,scope);a.equal(dir.writeAdmission,'blocked');a.equal(dir.projection.links[0].label,'Synthetic link');
 // Independent directory and shortcut providers have no combined read. 404 is what makes the browser read each part.
 a.equal((await get('/api/v1/launcher/getApplications')).status,404);
 a.deepEqual(await unwrap(await get('/api/v1/health/profile')),{profileId:profile});const health=await unwrap(await get('/api/v1/health/'+profile+'/summary?days=7'));a.equal(health.days.at(-1).metrics.waterMl.value,250);
 const inbox=await unwrap(await get('/api/v1/notifications'));a.equal(inbox.items[0].safeTitle,'Task reminder');
 a.equal((await unwrap(await get('/api/v1/briefing'))).data[0].title,'Synthetic research record');
 a.equal((await unwrap(await get('/api/v1/calendar'))).data[0].title,'Synthetic calendar entry');
 for(const [route,method] of [['/api/v1/tasks','POST'],['/api/v1/preferences','PATCH'],['/api/v1/health/'+profile+'/manual/2026-12-15/waterMl','PUT'],['/api/v1/notifications/synthetic-receipt','PATCH'],['/api/v1/launcher/categories','POST'],['/api/v1/automation','POST']]){
  const r=await f.req(route,method,{...h,Origin:origin,'X-CSRF-Token':me.csrf,'Content-Type':'application/json'},'{}');a.ok([405,503].includes(r.status),route+': '+r.status);
 }
 a.equal((await f.req('/api/v1/health/ingest','POST',{...h,Origin:origin,'X-CSRF-Token':me.csrf})).status,404);
 await browser.logout();a.equal(browser.getSnapshot().status,'anonymous');a.equal((await get('/api/v1/tasks')).status,401);
});
test('independent scope, target retention, profile consent and admitted snapshot denials',{timeout:120000},async t=>{
 const f=await fixture(t),session=await f.login(),h={Cookie:session},get=p=>f.req(p,'GET',h);
 for(const mode of ['denied','foreign','expired']){f.mode(mode);a.equal((await get('/api/v1/tasks')).status,401);a.equal((await get('/api/v1/launcher/directory')).status,401);}
 a.equal(f.featureCalls(),0);f.mode('valid');f.denyRetention();
 for(const p of ['/api/v1/tasks','/api/v1/launcher/directory','/api/v1/notifications'])a.equal((await get(p)).status,503,p);
 f.denyHealth();a.equal((await get('/api/v1/health/profile')).status,403);f.denySource();a.equal((await get('/api/v1/briefing')).status,503);
});
test('disabled capabilities are absent and never dispatch; restored mirror cannot replace independent proof',{timeout:120000},async t=>{
 const f=await fixture(t,['gateway','health','automation','intelligence']),session=await f.login(),h={Cookie:session},get=p=>f.req(p,'GET',h);
 a.deepEqual((await unwrap(await get('/api/v1/me'))).capabilities,['productivity']);
 for(const p of ['/api/v1/launcher/directory','/api/v1/health/profile','/api/v1/notifications','/api/v1/briefing'])a.equal((await get(p)).status,404,p);
 a.equal(f.featureCalls(),0);
 await f.db.prepare('UPDATE app_owner_scope SET reconciled=0 WHERE owner=?').bind(owner).run();
 a.equal((await get('/api/v1/tasks')).status,503);
});

test('independently admitted pagination, lookahead, empty and omitted rows',{timeout:120000},async t=>{
 const f=await fixture(t,[],true),session=await f.login(),h={Cookie:session},get=p=>f.req(p,'GET',h);
 const first=await unwrap(await get('/api/v1/tasks?limit=25'));a.equal(first.items.length,25);a.ok(first.nextCursor);
 const second=await unwrap(await get('/api/v1/tasks?limit=25&cursor='+encodeURIComponent(first.nextCursor)));a.equal(second.items.length,2);a.equal(second.nextCursor,null);
 a.equal(new Set([...first.items,...second.items].map(x=>x.id)).size,27);
 a.equal((await get('/api/v1/tasks/absent')).status,404);
 const wrong=first.nextCursor.replace(/^.+?\./,'synthetic-task-00.');a.equal((await get('/api/v1/tasks?cursor='+encodeURIComponent(wrong))).status,400);
 // Hide the 26th row (the actual lookahead) in the primary retention mirror.
 const lookahead=JSON.stringify([owner,'task',second.items[0].id]);
 await f.db.prepare('UPDATE tx_retention SET allowed=0 WHERE source_key=?').bind(lookahead).run();
 a.equal((await get('/api/v1/tasks?limit=25')).status,503);
 await f.db.prepare('UPDATE tx_retention SET allowed=1 WHERE source_key=?').bind(lookahead).run();
 // Hide all goal rows: primary says empty, independent inventory denies.
 await f.db.prepare('UPDATE tx_retention SET allowed=0 WHERE source_key=?').bind(goalKey).run();
 a.equal((await get('/api/v1/goals')).status,503);
 const inbox1=await unwrap(await get('/api/v1/notifications?limit=1'));a.equal(inbox1.items.length,1);a.equal(inbox1.nextCursor,'synthetic-receipt');
 const inbox2=await unwrap(await get('/api/v1/notifications?limit=1&cursor=synthetic-receipt'));a.equal(inbox2.items[0].id,'synthetic-receipt-z');a.equal(inbox2.nextCursor,null);
 a.deepEqual(await unwrap(await get('/api/v1/notifications?cursor=synthetic-receipt-z')),{items:[],nextCursor:null});
 // A restored primary omits the second occurrence. Both missing lookahead and
 // an incorrectly empty continuation must be rejected by the same authority.
 await f.db.prepare("DELETE FROM tx_occurrence WHERE json_extract(payload,'$.receiptId')=?").bind('synthetic-receipt-z').run();
 a.equal((await get('/api/v1/notifications?limit=1')).status,503);
 a.equal((await get('/api/v1/notifications?cursor=synthetic-receipt')).status,503);
 a.deepEqual(await unwrap(await get('/api/v1/notifications?cursor=synthetic-receipt-z')),{items:[],nextCursor:null});
});

// Independently reviewed additive acceptance helpers; fresh fixtures per scenario.
test('intelligence composed routes: exact admitted digest and restoration',{timeout:120000},async t=>{
 const f=await fixture(t);await require('./intelligence-route-acceptance.cjs').assertIntelligenceRoutes(f,owner);
});
// Append to corrected S01 scripts/assembled-application-runtime.cjs; fixture/unwrap/owner/profile/today already defined there.
// Additional health-only acceptance against the actual composed read route. No new service or migration.
test('health assembled summary: foreign profile, SQL consent revocation, exact units and unavailable home',{timeout:120000},async t=>{
 const f=await fixture(t),session=await f.login(),h={Cookie:session},get=p=>f.req(p,'GET',h);
 const route='/api/v1/health/'+profile+'/summary?days=7';
 const baseline=await unwrap(await get(route)),day=baseline.today;
 a.equal(baseline.days.length,7);
 a.equal((await get('/api/v1/health/foreign-profile/summary?days=7')).status,404);
 const observed=baseline.days.at(-1).metrics.waterMl.observedAt;
 await f.db.prepare('INSERT INTO health_observation VALUES(?,?,?,?,?,?,?,?,?)').bind(owner,'foreign-profile',day,'distanceMm',999000000,1,'manual',observed,observed).run();
 await f.db.prepare('INSERT INTO health_observation VALUES(?,?,?,?,?,?,?,?,?)').bind(owner,profile,day,'distanceMm',1250000,1,'manual',observed,observed).run();
 await f.db.prepare('INSERT INTO health_observation VALUES(?,?,?,?,?,?,?,?,?)').bind(owner,profile,day,'steps',0,1,'manual',observed,observed).run();
 const read=await unwrap(await get(route));
 a.equal(read.totalDistanceMm,1250000);a.equal(read.averageSteps,0);a.equal(read.coverage.steps,1);a.equal(read.days[0].metrics.steps,null);
 a.equal(read.days.at(-1).metrics.steps.value,0);a.equal(read.settings.nativeActivity.steps.status,'unavailable');
 const home=await unwrap(await get('/api/v1/home'));a.deepEqual(home.features.find(x=>x.id==='health'),{id:'health',enabled:true,summary:{freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null}});
 // The test independent grant intentionally stays current; the atomic SQL consent predicate must still fail closed.
 await f.db.prepare('UPDATE fixture_health_profile SET allowed=0 WHERE owner_id=? AND profile_id=?').bind(owner,profile).run();
 const denied=await get(route);a.equal(denied.status,403);a.equal(Object.hasOwn(await denied.json(),'data'),false);
 await f.db.prepare('UPDATE fixture_health_profile SET allowed=1,version=2 WHERE owner_id=? AND profile_id=?').bind(owner,profile).run();
 const stale=await get(route);a.equal(stale.status,403);a.equal(Object.hasOwn(await stale.json(),'data'),false);
});
