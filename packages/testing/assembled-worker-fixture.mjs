// TEST-ONLY local Worker. Never a production entry. No remote bindings, real data or provider calls.
import {noBlockingAttempts} from '../../apps/api/src/core/productivity-attempt-integrity.ts';
import {createSyntheticV2Fixture} from './intelligence-v2-fixture.mjs';
import {createSyntheticNotesFixture} from './notes-write-fixture.mjs';
import {createSyntheticGatewayFixture} from './gateway-write-fixture.mjs';
import {createSyntheticFinanceFixture} from './finance-write-fixture.mjs';
import {createSyntheticHealthFixture} from './health-write-fixture.mjs';
import {createSyntheticDualHealthFixture} from './health-dual-write-fixture.mjs';
import {createSyntheticWriteFixture} from './productivity-write-fixture.mjs';
import {createAssembledApplication} from '../../apps/api/src/core/assembled-application.ts';
import {bindingIdentity} from '../../apps/api/src/modules/gateway/primary-read.ts';
import {occurrenceKey} from '../../packages/shared-core/contracts.ts';
const owner='synthetic-owner',recipient='synthetic-recipient',subject='synthetic-subject',profile='synthetic-profile';
const sourceKey=JSON.stringify([owner,'task','synthetic-task']),goalKey=JSON.stringify([owner,'goal','synthetic-goal']);
const categoryKey=JSON.stringify([owner,'gateway-category','synthetic-category']),linkKey=JSON.stringify([owner,'gateway-link','synthetic-link']);
const targetsEqual=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const target=(sourceKey,revision=1)=>({sourceKey,revision});
const stamp=n=>new Date(n).toISOString(),day=n=>new Date(n+330*60000).toISOString().slice(0,10);
const secret=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const scenarios=new Set(['all','restricted','unavailable','expiry','write-journey','intelligence-v2','intelligence-v2-mismatch','health-write-journey','health-write-dual','health-write-revoke','health-write-proof-deny','health-write-retire','health-write-expire','finance-write-journey','gateway-write-journey','notes-write-journey']);
// Synthetic verifier only: bounded one-use grants, never a production OIDC/JOSE verifier.
const randomCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
export function createSyntheticGrantExchange(oidc,clock=Date.now,random=randomCode){
 const pending=new Map(),ttl=60_000,capacity=32;
 function prune(now){for(const [key,v] of pending)if(now>=v.deadline)pending.delete(key);}
 return Object.freeze({
  issue(q){
   const now=clock();if(!Number.isSafeInteger(now)||now<0)return null;prune(now);
   const nonce=q.get('nonce'),challenge=q.get('code_challenge'),client=q.get('client_id'),redirect=q.get('redirect_uri');
   if(pending.size>=capacity||!secret(nonce)||!/^[A-Za-z0-9_-]{43}$/.test(challenge??'')||client!==oidc.clientId||redirect!==oidc.redirectUri||q.get('code_challenge_method')!=='S256')return null;
   const code=random();if(!secret(code)||pending.has(code))return null;
   pending.set(code,Object.freeze({nonce,challenge,client,redirect,issuedAt:now,deadline:now+ttl}));return code;
  },
  async exchangeVerified(x){
   const grant=pending.get(x.code);if(!grant)return null;
   // Consume synchronously even if binding verification subsequently fails.
   pending.delete(x.code);
   const now=clock();if(!Number.isSafeInteger(now)||now<grant.issuedAt||now>=grant.deadline||x.issuer!==oidc.issuer||x.clientId!==grant.client||x.redirectUri!==grant.redirect||x.nonce!==grant.nonce||!secret(x.verifier))return null;
   const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x.verifier)));
   const challenge=btoa(String.fromCharCode(...digest)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
   const end=clock();if(challenge!==grant.challenge||!Number.isSafeInteger(end)||end<now||end>=grant.deadline)return null;
   return {iss:oidc.issuer,sub:oidc.owner.subject,aud:grant.client,nonce:grant.nonce,iat:Math.floor(end/1000),exp:Math.floor(end/1000)+300};
  }
 });
}
let fixturePromise;
async function initialise(env,origin,scenario){
 const db=env.DB,issuer=origin,oidc={issuer,clientId:'synthetic-client',authorizationEndpoint:origin+'/__fixture_authorize',redirectUri:origin+'/api/v1/auth/callback',owner:{ownerId:owner,issuer,subject}};
 async function run(sql,...args){const result=await db.prepare(sql).bind(...args).run();if(result.success!==true)throw Error('synthetic seed failed');}
 const now=Date.now(),today=day(now),iso=stamp(now-1000);
 await run('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)',owner,issuer,subject,1,1,1);
 await run('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)',owner,recipient,1,1,1,1,1);
 await run('INSERT INTO app_preferences VALUES(?,?,?,?)',owner,'dark','comfortable',1);
 const task={ownerScope:owner,id:'synthetic-task',kind:'task',title:'Synthetic task',due:iso,priority:'normal',category:null,status:'open',deleted:false,revision:1,createdAt:iso,updatedAt:iso,generation:0,milestones:[]};
 const goal={...task,id:'synthetic-goal',kind:'goal',title:'Synthetic goal',due:null,generation:null};
 const tasks=[task];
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
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(snapshot))),x=>x.toString(16).padStart(2,'0')).join('');
 await run('INSERT INTO intelligence_snapshot VALUES(?,?,?,?,?,?,?)',owner,1,1,1,1,snapshot,digest);
 const v2Fixture=scenario.startsWith('intelligence-v2')?await createSyntheticV2Fixture(db,{owner,recipient,run,scenario}):null;
 const writeFixture=(scenario==='write-journey'||scenario.startsWith('health-write'))?await createSyntheticWriteFixture(db,{owner,recipient,issuer,subject,sourceInventory,run}):null;
 const dual=scenario==='health-write-dual';
 const healthFixture=dual?await createSyntheticDualHealthFixture(db,{owner,recipient,issuer,subject,profile,today,run,settings,iso}):scenario.startsWith('health-write')?await createSyntheticHealthFixture(db,{owner,recipient,issuer,subject,profile,today,run,scenario}):null;
 const financeFixture=scenario==='finance-write-journey'?await createSyntheticFinanceFixture(db,{owner,recipient,issuer,subject,run}):null;
 const gatewayFixture=scenario==='gateway-write-journey'?await createSyntheticGatewayFixture(db,{owner,recipient,issuer,subject,run}):null;
 const notesFixture=scenario==='notes-write-journey'?await createSyntheticNotesFixture(db,{owner,recipient,issuer,subject,run}):null;
 const authKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']),cursorKey=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256',length:256},false,['sign','verify']);
 const retentionDenied=false,healthDenied=false,sourceDenied=scenario==='unavailable';let featureCalls=0;
 const deadlines=new Map();
 const expiry=p=>{if(scenario!=='expiry')return p.expiresAtMs;if(!deadlines.has(p.sessionId))deadlines.set(p.sessionId,Math.min(p.expiresAtMs,Date.now()+30_000));return deadlines.get(p.sessionId);};
 const scopeAuthority={async resolve(p,epoch){if(p.ownerId!==owner||p.issuer!==issuer||p.subject!==subject||p.revoked!==false||epoch!==1)return null;if(writeFixture&&!await writeFixture.sync(p))return null;if(healthFixture&&!await healthFixture.sync(p))return null;if(financeFixture&&!await financeFixture.sync(p))return null;if(gatewayFixture&&!await gatewayFixture.sync(p))return null;if(notesFixture&&!await notesFixture.sync(p))return null;return {ownerId:owner,sessionId:p.sessionId,authorityEpoch:epoch,recipientScope:recipient,recoveryEpoch:1,configRevision:1,expiresAtMs:expiry(p)};}};
 const verifier=createSyntheticGrantExchange(oidc);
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
  const inventory=q.domain==='inbox'?inboxInventory:(writeFixture?writeFixture.inventory():sourceInventory).filter(x=>x.kind===q.kind).map(x=>x.target);
  const expected=[...inventory].filter(x=>q.id!==null?x.sortKey===q.id:x.sortKey>(q.after??'')).sort((x,y)=>x.sortKey<y.sortKey?-1:x.sortKey>y.sortKey?1:0).slice(0,q.id!==null?1:q.limit+1);
  const next=expected.length>q.limit?expected[q.limit-1].sortKey:null;
  if(q.nextBoundary!==next||!targetsEqual(targets,expected))return null;
  return proof(b,key,expected);
 };
 const readPorts={
  gateway:{db,viewKey:async()=>{featureCalls++;return 'synthetic-view';},retention:{verify:async(b,targets)=>!retentionDenied&&targetsEqual(targets,[target(categoryKey),target(linkKey)])?proof(b,bindingIdentity(b),targets):null}},
  productivity:{db,cursorKey,retention:{verify:verifyPage}},
  health:{db,profile:async b=>{featureCalls++;return healthDenied?null:healthFixture?healthFixture.selectedProfile(b):profile;},...(dual?{selection:healthFixture.selection}:{}),authority:{
   grant:async(p,id)=>healthDenied?null:dual?healthFixture.grant(p,id):id!==profile?null:healthFixture?healthFixture.grant(p):{ownerId:p.ownerId,profileId:id,sessionId:p.sessionId,authorityVersion:1,expiresAtMs:expiry(p),today,readAllowed:true,writeAllowed:false},
   prepare:async(g,mode)=>{if(healthDenied||mode!=='read')return null;const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";const before={sql:'EXISTS(SELECT 1 FROM auth_session s JOIN auth_owner_authority a ON a.owner=s.owner AND a.epoch=s.epoch JOIN app_owner_scope b ON b.owner=s.owner AND b.authority_epoch=s.epoch JOIN fixture_health_profile p ON p.owner_id=s.owner WHERE s.owner=? AND s.session_id=? AND s.revoked=0 AND s.expires_at>=? AND s.expires_at>'+dbNow+' AND '+dbNow+'<? AND a.active=1 AND a.reconciled=1 AND b.recipient=? AND b.recovery_epoch=1 AND b.config_revision=1 AND b.enabled=1 AND b.reconciled=1 AND p.profile_id=? AND p.version=? AND p.allowed=1)',args:[g.ownerId,g.sessionId,g.expiresAtMs,g.expiresAtMs,recipient,g.profileId,g.authorityVersion]};return {before,execute:{sql:'0',args:[]},replay:{sql:'0',args:[]},after:before,effects:[]};}
  }},
  automation:{db,retention:{verify:verifyPage}},
  intelligence:{db,...(v2Fixture?{v2:v2Fixture}:{}),authority:{readCurrent:async b=>{featureCalls++;return sourceDenied?null:{ownerScope:owner,authorityEpoch:1,purgeEpoch:1,recoveryEpoch:1,stateRevision:1,admittedSnapshotDigest:digest,authorityExpiresAtMs:b.scopeExpiresAtMs,reconciled:true,revoked:false,retainFromLocalDate:day(now-86400000),purgedThroughLocalDate:null,rights:[ar,ca]};}}}
 };
 if(scenario==='restricted')for(const id of ['gateway','health','automation','intelligence'])delete readPorts[id];

 const app=createAssembledApplication({origin,oidc,db,authKey,verifier,scopeAuthority,readPorts,...(writeFixture?{productivityWrites:writeFixture.port}:{}),...(healthFixture?{healthWrites:healthFixture.port}:{}),...(financeFixture?{finance:financeFixture.port}:{}),...(gatewayFixture?{gatewayShortcuts:gatewayFixture.port}:{}),...(notesFixture?{notes:notesFixture.port}:{}),assets:r=>env.ASSETS.fetch(r)});
 return {app,oidc,verifier,writeFixture,notesFixture};
}
export default {async fetch(request,env){
 try{
  const u=new URL(request.url),origin=env.FIXTURE_ORIGIN,scenario=env.FIXTURE_SCENARIO,marker=env.FIXTURE_RUN_MARKER;
  if(typeof origin!=='string'||!/^https:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(origin)||u.origin!==origin||!secret(marker)||!scenarios.has(scenario)||request.url.length>8192||!env.DB||!env.ASSETS)return new Response(null,{status:404});
  fixturePromise??=initialise(env,origin,scenario);
  const {app,oidc,verifier,writeFixture,notesFixture}=await fixturePromise;
  if(u.pathname==='/__fixture_ready'&&request.method==='GET'&&!u.search&&!request.headers.has('Cookie')&&!request.headers.has('Authorization')){
   let guard='not-applicable';
   if(scenario==='write-journey'||scenario.startsWith('health-write')||scenario==='finance-write-journey'||scenario==='gateway-write-journey'||scenario==='notes-write-journey'){
    try{const result=await env.DB.prepare('SELECT CASE WHEN '+noBlockingAttempts()+' THEN 1 ELSE 0 END AS clear').bind(owner).first();guard=result?.clear===1?'clear':'blocked';}
    catch(e){const detail=String(e).toLowerCase();guard=detail.includes('too many arguments')?'function-argument-limit':detail.includes('parser stack')?'parser-stack-limit':detail.includes('expression tree')?'expression-depth-limit':detail.includes('no such table')?'missing-table':detail.includes('no such column')?'missing-column':detail.includes('too many sql variables')?'bind-limit':'database-error';}
   }
   return new Response(null,{status:204,headers:{'X-Fixture-Run':marker,'X-Fixture-Guard':guard,'Cache-Control':'private, no-store'}});
  }
  if(u.pathname==='/__fixture_authorize'){
   const q=u.searchParams,keys=['response_type','client_id','redirect_uri','scope','state','nonce','code_challenge','code_challenge_method'];
   if(request.method!=='GET'||[...q.keys()].length!==keys.length||keys.some(k=>q.getAll(k).length!==1)||q.get('response_type')!=='code'||q.get('client_id')!==oidc.clientId||q.get('redirect_uri')!==oidc.redirectUri||q.get('scope')!=='openid'||q.get('code_challenge_method')!=='S256'||!secret(q.get('state'))||!secret(q.get('nonce'))||!/^[A-Za-z0-9_-]{43}$/.test(q.get('code_challenge')??''))return new Response(null,{status:403});
   const code=verifier.issue(q);if(!code)return new Response(null,{status:403});
   const next=new URL(oidc.redirectUri);next.searchParams.set('state',q.get('state'));next.searchParams.set('code',code);
   return new Response(null,{status:303,headers:{Location:next.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  }
  const response=await app.fetch(request);return writeFixture?await writeFixture.observe(request,response):notesFixture?await notesFixture.observeDelete(request,response):response;
 }catch{return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});}
}};
