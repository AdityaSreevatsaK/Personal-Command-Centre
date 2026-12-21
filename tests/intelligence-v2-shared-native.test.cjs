// Isolated synthetic native D1 acceptance, not a provider request or production grant.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {runHeldNistJob}=require('../.build/apps/api/src/jobs/nist-live-job');
const {dispatchScheduledNistTick}=require('../.build/apps/api/src/jobs/briefing-v2-tick');
const {createIntelligenceV2SharedPort,refreshProofQueryKey}=require('../.build/apps/api/src/core/intelligence-v2-shared-admission');
const {nistReviewBinding,nistReviewCurrentSQL,checkNistReviewCandidate,prepareHeldReviewedNistRefresh}=require('../.build/apps/api/src/jobs/briefing-v2-review-binding');
const {prepareBriefingV2Transition}=require('../.build/apps/api/src/jobs/briefing-v2-transition');
const {importRecordedPublic,importFeed,FEEDS}=require('../.build/apps/api/src/modules/intelligence/upstream/public-feeds');
const {createPublicV2ReadStore}=require('../.build/apps/api/src/modules/intelligence/upstream/v2-projection');
const {createV2PrimaryPort}=require('../.build/apps/api/src/modules/intelligence/v2-primary-read');
const {V2_PRIMARY_SELECT}=require('../.build/apps/api/src/modules/intelligence/v2-primary-query');
const {noBlockingAttempts}=require('../.build/apps/api/src/core/productivity-attempt-integrity');
const {Miniflare,convertV4MiniflareOptions}=require('node:module').createRequire(path.join(__dirname,'../node_modules/wrangler/package.json'))('miniflare');
const fixtureDir=path.join(__dirname,'../packages/testing/fixtures'),iso=n=>new Date(n).toISOString(),sha=x=>crypto.createHash('sha256').update(x,'utf8').digest('hex');
async function fixture(t,mode){
 const opts=convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response(null,{status:404})}}',host:'127.0.0.1',port:0,cf:false,compatibilityDate:'2025-12-01',d1Databases:{DB:'00000000-0000-4000-8000-000000000008'}});
 const mf=new Miniflare({...opts,enableDevRegistry:false});t.after(()=>mf.dispose());
 const db=await mf.getD1Database('DB'),run=async(sql,...args)=>{const r=await db.prepare(sql).bind(...args).run();a.equal(r.success,true);return r;},one=(sql,...args)=>db.prepare(sql).bind(...args).first();
 // Import the actual reviewed shared DDL, including the additive typed review column.
 const canonicalOnly=mode.startsWith('canonical-'),scheduledMode=mode.startsWith('canonical-live-scheduled-');
 const catalog=new DatabaseSync(':memory:');try{
  if(canonicalOnly){
   const root=path.join(__dirname,'../migrations/hosted-pilot');
   for(const name of ['0001_auth.sql','0002_scope_preferences.sql','0003_mvp_read_storage.sql','0004_mvp_write_storage.sql','0005_mvp_intelligence_review.sql',...(scheduledMode?['0006_mvp_briefing_acquisition.sql']:[])])catalog.exec(fs.readFileSync(path.join(root,name),'utf8'));
  }else for(const name of ['security-auth','application-preferences','productivity-storage','productivity-admission','nist-review-binding','productivity-d1','intelligence-v2-snapshot',...(mode.startsWith('note-history-')?['notes-storage']:[])])catalog.exec(fs.readFileSync(path.join(fixtureDir,name+'.sql'),'utf8'));
  for(const x of catalog.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all())await run(x.sql);
 }finally{catalog.close();}
 const now=Date.now(),day=iso(now).slice(0,10),month=day.slice(0,7).replace('-','/'),localDay=iso(now+330*60000).slice(0,10),owner='fixture-owner',recipient='fixture-recipient',jobKey=JSON.stringify([owner,recipient,'briefing.v2','fixture-job']),sourceKey=JSON.stringify([owner,'intelligence-v2','inventory']),key='fixture-refresh',expiry=now+120000,issuer='https://issuer.invalid',subject='fixture-subject',csrf='c'.repeat(32);
 const session={ownerId:owner,sessionId:'fixture-session',issuer,subject,authorityEpoch:1,issuedAtMs:expiry-28800000,expiresAtMs:expiry,csrf,revoked:false};
 const authority={ownerId:owner,issuer,subject,authorityEpoch:1,active:true};
 const binding={principal:{kind:'owner',ownerId:owner,sessionId:session.sessionId,issuer,subject,csrf,expiresAtMs:expiry,revoked:false,elevation:null},recipientScope:recipient,authorityEpoch:1,recoveryEpoch:2,configRevision:3,requestNowMs:now,scopeExpiresAtMs:expiry};
 await run('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)',owner,issuer,subject,1,1,1);
 await run('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)',owner,recipient,1,2,3,1,1);
 await run('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)','fixture-hash',session.sessionId,owner,issuer,subject,1,session.issuedAtMs,expiry,'fixture-sealed',0);
 await run('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)',owner,recipient,canonicalOnly?null:JSON.stringify(session),canonicalOnly?null:JSON.stringify(authority),1,2,3,9,1,1);
 await run('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)',sourceKey,owner,'intelligence-v2','inventory',7,null,JSON.stringify({kind:'intelligence-v2',targetId:'inventory',revision:7}));
 await run('INSERT INTO tx_retention VALUES(?,?,?,?,?)',sourceKey,owner,recipient,2,1);
 const policy=(source,revision,allowFetch)=>({source,revision,validUntil:iso(now+90000),display:true,store:true,firstPartyMetadataOnly:true,allowFetch,allowAI:false});
 const oldMetadata=[
  ['pib',{title:'Synthetic domestic release',url:'https://www.pib.gov.in/PressReleasePage.aspx?PRID=9000001',date:day}],
  ['un-geneva',{title:'Synthetic international release',url:'https://www.ungeneva.org/en/news-media/press-release/'+month+'/synthetic-release',date:day}],
  ['arxiv-ai',{title:'Synthetic machine learning preprint',url:'https://arxiv.org/abs/2601.99999',date:day}]
 ];
 const oldNews=oldMetadata.map(([source,row])=>{const p=policy(source,5,false),batch=importRecordedPublic(source,[row],p,iso(now),iso(now));a.ok(batch);const snapshotJson=JSON.stringify(batch);return {row:{key:source,digest:sha(snapshotJson),sourceRevision:5,snapshotJson},policy:p};});
 const calendarBytes=JSON.stringify({observedAt:iso(now),rows:[JSON.parse(fs.readFileSync(path.join(fixtureDir,'intelligence-public-recorded.json'),'utf8')).festivals[0]]}),calendarRow={key:'calendar',digest:sha(calendarBytes),sourceRevision:1,snapshotJson:calendarBytes};
 const inventory=[...oldNews.map(n=>n.row),calendarRow];
 for(const row of inventory)await run('INSERT INTO intelligence_v2_snapshot VALUES(?,?,?,?,?,?,?,?,?)',owner,recipient,2,row.key,row.digest,row.sourceRevision,4,7,row.snapshotJson);
 const before={ownerScope:owner,recipientScope:recipient,authorityEpoch:1,recoveryEpoch:2,configRevision:3,purgeEpoch:4,stateRevision:7,authorityExpiresAtMs:now+80000,retainFromLocalDate:localDay,purgedThroughLocalDate:null,reconciled:true,revoked:false,runFailed:true,news:oldNews.map(n=>({source:n.row.key,digest:n.row.digest,policy:n.policy,acquisition:'recorded_public'})).sort((l,r)=>l.source.localeCompare(r.source)),calendar:{digest:calendarRow.digest,revision:1,validUntil:iso(now+90000),display:true,store:true}};
 // Independently issued synthetic review BEFORE acquisition. No command or primary
 // row can create/renew the review or select its metadata.
 const p=policy('nist-it',6,true),metadata={title:'Synthetic AI standard',url:'https://www.nist.gov/news-events/news/'+month+'/synthetic-ai-standard',date:day};
 const captureJson=JSON.stringify({policy:p,reviewedAt:iso(now),validUntil:iso(now+60000),rows:[metadata]});
 const review=Object.freeze({id:'fixture-review',captureDigest:sha(captureJson),expiresAtMs:now+(mode==='expiry'?10000:60000),rights:true});
 const expectedBatch=importRecordedPublic('nist-it',[metadata],p,iso(now),iso(now));a.ok(expectedBatch);
 const expectedBytes=JSON.stringify(expectedBatch),expectedDigest=sha(expectedBytes);
 const next={...structuredClone(before),stateRevision:8,news:[...before.news,{source:'nist-it',digest:expectedDigest,policy:p,acquisition:'feed'}].sort((l,r)=>l.source.localeCompare(r.source))};
 const rss='<rss version="2.0"><channel><item><title>'+metadata.title+'</title><link>'+metadata.url+'</link><pubDate>'+new Date(now).toUTCString()+'</pubDate></item></channel></rss>';
 const acquired=mode.startsWith('held-acquisition-')?expectedBatch:importFeed('nist-it',rss,p,iso(now),iso(now),u=>u===metadata.url);a.ok(acquired);
 const snapshotJson=JSON.stringify(acquired),digest=sha(snapshotJson);a.equal(digest,expectedDigest);
 const candidate={source:'nist-it',policyRevision:6,expectedPriorDigest:null,snapshotJson,candidateDigest:digest,observedAt:iso(now)};
 const input={ownerScope:owner,recipientScope:recipient,authorityEpoch:1,recoveryEpoch:2,configRevision:3,mutationEpoch:9,purgeEpoch:4,stateRevision:7,deadlineMs:now+50000,leaseUntilMs:now+40000,authorityExpiresAtMs:before.authorityExpiresAtMs,source:'nist-it',policyRevision:6,policyValidUntil:p.validUntil,expectedPriorDigest:null,observedAt:iso(now),row:{key:'nist-it',digest,snapshotJson},inventory};
 const job={id:'fixture-job',revision:2,fence:3,dueMs:now-100,leaseUntilMs:input.leaseUntilMs,deadlineMs:input.deadlineMs,policyRevision:6},command={key,job,input,candidate,review};
 await run('INSERT INTO pcc_automation_job(record_key,source_key,occurrence_key,owner,recipient,revision,state,fence,lease_until_ms,due_ms,deadline_ms,policy_revision,payload,review_binding) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)',jobKey,sourceKey,null,owner,recipient,2,'claimed',3,job.leaseUntilMs,job.dueMs,job.deadlineMs,6,JSON.stringify({kind:'intelligence-v2',jobId:job.id,source:'nist-it',revision:2,fence:3,state:'claimed'}));
 const reviewScope={owner,recipient,jobId:job.id,jobRevision:job.revision,fence:job.fence,authorityEpoch:1,recoveryEpoch:2,configRevision:3,policyRevision:6};
 const mirror=nistReviewBinding(reviewScope,review,now);
 // Fixture independent issuer exclusively changes the same primary job mirror.
 async function setReview(value,expected){const r=await run('UPDATE pcc_automation_job SET review_binding=? WHERE record_key=? AND review_binding IS ?',value,jobKey,expected);a.equal(r.meta.changes,1);}
 await setReview(mirror,null);
 // Independent synthetic issuer holds the original reviewed bytes separately
 // from the primary job. The current reader checks exact durable job and clock.
 // Only the transport is controlled; actual acquisition/parser/checker execute.
 let acquisitionCalls=0,readerCalls=0,issuerCurrent=true;
 const heldAcquire=async()=>{
  const signal=AbortSignal.timeout(Math.max(1,Math.min(5000,job.leaseUntilMs-Date.now(),review.expiresAtMs-Date.now())));
  const readCurrent=async s=>{
   readerCalls++;if(s.aborted||!issuerCurrent)return null;
   const x=await one("SELECT review_binding,revision,fence,lease_until_ms,deadline_ms,policy_revision FROM pcc_automation_job WHERE record_key=? AND owner=? AND recipient=? AND state='claimed' AND revision=? AND fence=? AND lease_until_ms=? AND deadline_ms=? AND policy_revision=? AND lease_until_ms>(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER)) AND deadline_ms>(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER)) AND "+nistReviewCurrentSQL,jobKey,owner,recipient,job.revision,job.fence,job.leaseUntilMs,job.deadlineMs,job.policyRevision,jobKey,mirror);
   if(!x||x.review_binding!==mirror||s.aborted||Date.now()>=review.expiresAtMs||!issuerCurrent)return null;
   return {binding:x.review_binding,captureJson};
  };
  if(mode==='held-acquisition-before-revoke'){issuerCurrent=false;await setReview(null,mirror);}
  const fetcher=async(url,init)=>{
   acquisitionCalls++;a.equal(url,FEEDS['nist-it'].url);a.equal(init.method,'GET');a.equal(init.redirect,'error');a.equal(init.credentials,'omit');a.equal(init.cache,'no-store');a.equal(init.signal,signal);
   if(mode==='held-acquisition-revoke'){issuerCurrent=false;await setReview(null,mirror);}
   const body=mode==='held-acquisition-substitute'?rss.replace('Synthetic AI standard','Substituted AI standard'):rss;
   const response=new Response(body,{headers:{'Content-Type':'application/rss+xml'}});Object.defineProperty(response,'url',{value:url});return response;
  };
  const capture=mode==='held-acquisition-invalid-capture'?captureJson.replace('Synthetic AI standard','Substituted AI standard'):captureJson;
  // Frozen observation clock keeps the independently expected metadata digest
  // deterministic. Real elapsed deadline, native DB clock and AbortSignal still
  // deny expiry. No live request or production authority is represented.
  const acquireClock=()=>{if(signal.aborted||Date.now()>=Math.min(job.leaseUntilMs,review.expiresAtMs))throw Error('fixture expiry');return now;};
  let listener;try{return await Promise.race([prepareHeldReviewedNistRefresh(reviewScope,review,capture,p,null,job.deadlineMs,job.leaseUntilMs,readCurrent,acquireClock,signal,fetcher,u=>u===metadata.url),new Promise(resolve=>{listener=()=>resolve(null);signal.addEventListener('abort',listener,{once:true});if(signal.aborted)listener();})]);}finally{if(listener)signal.removeEventListener('abort',listener);}
 };
 const phases=[],operations=[];
 let admitted=structuredClone(before),maxBinds=0,maxSql=0,batches=0,domainBatches=0,mutated=false,lose=mode==='lost-ack';
 const adapter={prepare(sql){return {bind(...args){maxBinds=Math.max(maxBinds,args.length);maxSql=Math.max(maxSql,Buffer.byteLength(sql));a.ok(args.length<=100);a.ok(Buffer.byteLength(sql)<=100000);return {sql,statement:db.prepare(sql).bind(...args)}}}},async batch(statements){batches++;const domain=statements.some(s=>/^(?:UPDATE|INSERT INTO) intelligence_v2_snapshot/.test(s.sql));if(domain)domainBatches++;const label=domain?'effect':statements.some(s=>s.sql.startsWith('INSERT INTO tx_attempt'))?'reserve':statements.some(s=>s.sql.includes('FROM tx_authority'))?'mirror-or-guard':'other';let r;try{r=await db.batch(statements.map(s=>s.statement));operations.push({label,ok:r.every(v=>v.success===true),changes:r.map(v=>v.meta?.changes??null)});}catch(e){const m=String(e?.message??'');const reason=/expression tree|expression depth|maximum depth|parser stack overflow/i.test(m)?'EXPRESSION_DEPTH':/too many sql variables|too many parameters|bind parameter/i.test(m)?'BIND_LIMIT':/CHECK constraint/i.test(m)?'CHECK_CONSTRAINT':/FOREIGN KEY constraint/i.test(m)?'FOREIGN_KEY':/UNIQUE constraint/i.test(m)?'UNIQUE_CONSTRAINT':/no such column|no such table/i.test(m)?'SCHEMA':/SQLITE_ERROR|D1_ERROR/i.test(m)?'OTHER_NATIVE_SQL': 'OTHER';operations.push({label,ok:false,reason});throw Error('native fixture batch denied');}if(domain&&lose){lose=false;throw Error('synthetic lost acknowledgement');}return r;}};
 // For expiry mode model a stale application clock; the actual native D1 clock
 // must still deny the write even if an old independent proof is returned.
 const clock=mode==='expiry'||mode.startsWith('canonical-live-')?()=>now:Date.now,abort=new AbortController();
 const proofPort={async prove(ctx,q){
  phases.push(q.phase);a.equal(ctx.principal.ownerId,owner);a.equal(ctx.recipientScope,recipient);a.deepEqual(q.review,review);
  if(canonicalOnly)a.deepEqual(JSON.parse(q.bindingKey),['pcc-v2-core-proof-canonical-v1',owner,recipient,session.sessionId,issuer,subject,expiry,1,2,3,expiry,session.issuedAtMs]);
  if(q.phase==='execute'&&!mutated){
   if(mode==='canonical-revoke'){mutated=true;await run('UPDATE auth_session SET revoked=1 WHERE session_id=?',session.sessionId);}
   if(mode==='replace'){mutated=true;await setReview(nistReviewBinding(reviewScope,{...review,id:'fixture-replacement'},clock()),mirror);}
   if(mode==='expiry'){mutated=true;const delay=review.expiresAtMs-Date.now()+50;if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay));}
  }
  if(q.phase==='receipt'){
   if(q.receipt?.digest!==expectedDigest||q.receipt.revision!==8||q.receipt.epoch!==10||q.receipt.fence!==3||q.receipt.jobKey!==jobKey||!q.captureDigest||!q.transitionDigest)return null;
   if(mode==='revoke-receipt'&&!mutated){mutated=true;await setReview(null,mirror);}
   admitted=structuredClone(next);
  }
  return {queryKey:refreshProofQueryKey(q),policyId:'fixture-proof',observedAtMs:clock(),expiresAtMs:now+30000,before:structuredClone(before),next:structuredClone(next),policy:structuredClone(p),review:structuredClone(review),reviewCaptureJson:mode==='substitution'&&q.phase==='execute'?captureJson.replace('Synthetic AI standard','Substituted AI standard'):captureJson,nextRecognised:q.phase==='receipt'||q.phase==='plan'&&admitted.stateRevision===8};
 }};
 const make=()=>createIntelligenceV2SharedPort(adapter,binding,proofPort,async()=>structuredClone(binding),clock,abort.signal,canonicalOnly?'canonical-only':'legacy-mirror');
 // Authenticated readback via the real primary reader and independently current
 // fixture authority; do not expose held or rights-invalidated primary rows.
 const readAuthority=async()=>{if(!await one('SELECT 1 AS ok WHERE '+noBlockingAttempts(),owner))return null;if(admitted.stateRevision===8&&!await one('SELECT 1 AS ok WHERE '+nistReviewCurrentSQL,jobKey,mirror))return null;return structuredClone(admitted);};
 const read=async()=>{const store=createPublicV2ReadStore(createV2PrimaryPort(db,V2_PRIMARY_SELECT,readAuthority,clock),binding,abort.signal,clock);return store.readVerified(owner);};
 const state=async()=>({attempt:await one('SELECT state,execution_used FROM tx_attempt'),epoch:(await one('SELECT mutation_epoch FROM tx_authority')).mutation_epoch,job:await one('SELECT state,revision FROM pcc_automation_job'),receipts:(await one('SELECT count(*) n FROM tx_receipt')).n,runs:(await one('SELECT count(*) n FROM pcc_automation_run')).n,events:(await one('SELECT count(*) n FROM tx_event')).n,outbox:(await one('SELECT count(*) n FROM tx_outbox')).n,markers:(await one('SELECT count(*) n FROM tx_batch_guard')).n,nist:(await one("SELECT count(*) n FROM intelligence_v2_snapshot WHERE key='nist-it'")).n});
 const probe=async()=>({reviewed:!!await checkNistReviewCandidate(candidate,p,null,review,captureJson,clock),transition:!!await prepareBriefingV2Transition(input,before,p,clock)});
 async function seedNoteHistory(){
  a.ok(mode==='note-history-valid'||mode==='note-history-missing-outbox');
  const id='fixture-note-history',source=JSON.stringify([owner,'note',id]),op='DELETE:note:'+id,idem='fixture-note-delete',receiptKey=JSON.stringify([owner,recipient,op,idem]),digest='a'.repeat(64),capture='b'.repeat(64),stamp=iso(now-1000);
  await run('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)',source,owner,'note',id,3,null,JSON.stringify({kind:'note',targetId:id,revision:3}));
  await run('INSERT INTO note_source VALUES(?,?,?,?,?,?,?,?)',source,owner,id,3,stamp,stamp,null,1);
  await run('INSERT INTO tx_retention VALUES(?,?,?,?,?)',source,owner,recipient,2,1);
  await run("INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,expected_revision,capture_binding_digest,state,execution_used) VALUES(?,?,?,?,?,'note',?,?,?,?,?,?,'committed',1)",receiptKey,owner,recipient,1,2,id,op,idem,digest,2,capture);
  await run('INSERT INTO tx_receipt VALUES(?,?,?,?,?,?)',receiptKey,owner,recipient,source,digest,JSON.stringify({recordKey:receiptKey,digest,data:{id,revision:3}}));
  await run('INSERT INTO tx_event VALUES(?,?,?,?)',owner,8,source,JSON.stringify({kind:'note',operation:op,revision:3}));
  if(mode==='note-history-valid')await run('INSERT INTO tx_outbox VALUES(?,?,?)',owner,8,source);
  // Compare all retained note bytes before and after the attempted refresh.
  return async()=>({
   source:await one('SELECT * FROM tx_source WHERE source_key=?',source),
   note:await one('SELECT * FROM note_source WHERE source_key=?',source),
   retention:await one('SELECT * FROM tx_retention WHERE source_key=?',source),
   attempt:await one('SELECT * FROM tx_attempt WHERE receipt_key=?',receiptKey),
   receipt:await one('SELECT * FROM tx_receipt WHERE record_key=?',receiptKey),
   event:await one('SELECT * FROM tx_event WHERE owner=? AND epoch=8',owner),
   outbox:await one('SELECT * FROM tx_outbox WHERE owner=? AND epoch=8',owner)
  });
 }
 const v2State=async()=>({attempt:await one("SELECT state,execution_used FROM tx_attempt WHERE kind='intelligence-v2' AND owner=?",owner),epoch:(await one('SELECT mutation_epoch FROM tx_authority WHERE owner=?',owner)).mutation_epoch,nist:(await one("SELECT count(*) n FROM intelligence_v2_snapshot WHERE key='nist-it' AND owner=?",owner)).n,receipts:(await one('SELECT count(*) n FROM tx_receipt WHERE source_key=?',sourceKey)).n,markers:(await one('SELECT count(*) n FROM tx_batch_guard')).n});
 // Only for the new native orchestration cases. Independent synthetic custody
 // and transport are controlled; canonical guards, parser, atomic executor,
 // schema and receipt/readback use the actual D1 path. No live provider grant.
 let reserved=false,original=null,retains=0,liveFetches=0;
 const {source:ignoredSource,policyRevision:ignoredRevision,policyValidUntil:ignoredValidity,observedAt:ignoredObservation,row:ignoredRow,...priorInput}=input;
 const plan={ticket:'fixture-ticket',key,job,review,captureJson,policy:p,input:priorInput};
 const custody={...proofPort,readAuthority,
  async claim(b,issued,requested){a.equal(b.principal.ownerId,owner);a.equal(issued,session.issuedAtMs);a.equal(requested,job.id);if(reserved)return null;reserved=true;return structuredClone(plan);},
  async readHeld(_b,_i,ticket){a.equal(ticket,plan.ticket);return reserved&&!original?structuredClone(plan):null;},
  async retainOriginal(_b,_i,ticket,c){a.equal(ticket,plan.ticket);a.equal(reserved,true);a.equal(original,null);a.deepEqual(c,command);retains++;original=structuredClone(c);return mode!=='canonical-live-retain-unknown';},
  async readOriginal(_b,_i,ticket){a.equal(ticket,plan.ticket);return structuredClone(original);}
 };
 const sourceFetcher=async(url,init)=>{
  liveFetches++;a.equal(url,FEEDS['nist-it'].url);a.equal(init.method,'GET');a.equal(init.redirect,'error');a.equal(init.credentials,'omit');
  const response=new Response(rss,{headers:{'Content-Type':'application/rss+xml'}});Object.defineProperty(response,'url',{value:url});return response;
 };
 const liveJob=()=>runHeldNistJob({db,verified:binding,current:async()=>structuredClone(binding),custody,jobId:job.id,clock,signal:abort.signal,fetcher:sourceFetcher});
 // Deliberately present the same held ticket twice to exercise the actual D1
 // acquisition CAS independently of the synthetic custody's own one-use claim.
 const budget={queries:100,reads:1000,writes:100,calls:2},scheduledReservation={plan,expiresAtMs:now+35000,quota:{freeCapacityVerified:mode!=='canonical-live-scheduled-no-quota',observedAtMs:now,validUntilMs:now+35000,remaining:budget,schedulerDailyRemaining:budget},reserved:{queries:50,reads:500,writes:50,calls:1}};
 let intentAcks=0,loseIntent=mode==='canonical-live-scheduled-lost-ack';
 const scheduledDb={prepare(sql){return {bind(...args){const statement=db.prepare(sql).bind(...args);a.ok(args.length<=100);a.ok(Buffer.byteLength(sql)<=100000);return {sql,statement,all:()=>statement.all()};}}},async batch(stmts){const r=await db.batch(stmts.map(x=>x.statement));if(stmts.some(x=>x.sql.startsWith('UPDATE pcc_automation_job SET acquisition_ticket_digest='))){if(r[0]?.meta?.changes===1)intentAcks++;if(loseIntent){loseIntent=false;throw Error('synthetic committed intent acknowledgement lost');}}return r;}};
 const scheduledCustody={...custody,async claimScheduled(b,i,j){a.equal(b.principal.ownerId,owner);a.equal(i,session.issuedAtMs);a.equal(j,job.id);reserved=true;return structuredClone(scheduledReservation);},async reservationCurrent(_b,_i,r){return JSON.stringify(r)===JSON.stringify(scheduledReservation);}};
 const scheduledJob=()=>dispatchScheduledNistTick({db:scheduledDb,verified:binding,current:async()=>structuredClone(binding),custody:scheduledCustody,jobId:job.id,clock,signal:abort.signal,fetcher:sourceFetcher});
 return {scheduledJob,intent:()=>one('SELECT acquisition_ticket_digest FROM pcc_automation_job WHERE record_key=?',jobKey),intentAcks:()=>intentAcks,liveJob,liveStats:()=>({retains,liveFetches}),make,command,read,state,probe,seedNoteHistory,v2State,heldAcquire,acquisitionStats:()=>({acquisitionCalls,readerCalls}),diagnostics:()=>({phases,operations,maxBinds,maxSql}),revoke:()=>setReview(null,mirror),metrics:()=>({maxBinds,maxSql,batches,domainBatches})};
}
test('native D1 exact independent NIST capture, full receipt, authenticated readback and revoked rights', {timeout:120000},async t=>{
 const f=await fixture(t,'success'),probe=await f.probe(),r=await f.make().execute(f.command);console.log(JSON.stringify({phase:'v2-native-denial',probe,...f.diagnostics(),receipt:!!r}));a.ok(r);a.equal(r.revision,8);a.equal(r.source,'nist-it');const s=await f.state();a.equal(s.attempt.state,'committed');a.equal(s.epoch,10);a.deepEqual([s.receipts,s.runs,s.events,s.outbox,s.markers,s.nist],[1,1,1,1,0,1]);const read=await f.read();a.ok(read);a.equal(read.batches.length,4);a.ok(read.batches.some(x=>x.policy.source==='nist-it'));a.deepEqual(await f.make().reconcile(f.command),r);a.equal(f.metrics().domainBatches,1);await f.revoke();a.equal(await f.read(),null);console.log(JSON.stringify({case:'native-success',...f.metrics(),receipt:true,authenticatedReadback:true,revocationDenied:true}));
});
for(const mode of ['substitution','replace','expiry'])test('native D1 '+mode+' denies stale held NIST effect', {timeout:120000},async t=>{
 const f=await fixture(t,mode);a.equal(await f.make().execute(f.command),null);const s=await f.state();a.equal(s.epoch,9);a.equal(s.attempt.state,'open');a.equal(s.attempt.execution_used,0);a.equal(s.job.state,'claimed');a.deepEqual([s.receipts,s.runs,s.events,s.outbox,s.markers,s.nist],[0,0,0,0,0,0]);a.equal(await f.read(),null);console.log(JSON.stringify({case:mode,...f.metrics(),noEffect:true}));
});
test('native D1 revocation at terminal proof retains held durable receipt, no readback', {timeout:120000},async t=>{
 const f=await fixture(t,'revoke-receipt');a.equal(await f.make().execute(f.command),null);const s=await f.state();a.equal(s.epoch,10);a.equal(s.attempt.state,'open');a.equal(s.attempt.execution_used,1);a.deepEqual([s.receipts,s.runs,s.events,s.outbox,s.markers,s.nist],[1,1,1,1,0,1]);a.equal(await f.read(),null);a.equal(await f.make().reconcile(f.command),null);a.equal(f.metrics().domainBatches,1);
});
test('native D1 lost acknowledgement reconciles exact receipt without repeating effect', {timeout:120000},async t=>{
 const f=await fixture(t,'lost-ack');a.equal(await f.make().execute(f.command),null);a.equal((await f.state()).attempt.state,'open');a.equal(await f.read(),null);const r=await f.make().reconcile(f.command);a.ok(r);a.equal((await f.state()).attempt.state,'committed');a.ok(await f.read());a.equal(f.metrics().domainBatches,1);
});

 // The two cases exercise only the NEW combined V2/common/notes guard. They
 // are not a repeat of the accepted encrypted notes lifecycle or rollback.
 for(const mode of ['note-history-valid','note-history-missing-outbox'])test('native D1 V2 shared guard '+mode,{timeout:120000},async t=>{
  const f=await fixture(t,mode),readNote=await f.seedNoteHistory(),before=await readNote();
  a.equal(before.note.deleted,1);a.equal(before.attempt.state,'committed');
  const r=await f.make().execute(f.command),after=await f.v2State();
  a.deepEqual(await readNote(),before,'refresh must not change retained note evidence');
  const reserve=f.diagnostics().operations.find(x=>x.label==='reserve');
  // SQL error is not an acceptable substitute for an intentional barrier.
  a.ok(reserve,'native reserve must be attempted');
  if(mode==='note-history-valid'){
   a.ok(r);a.equal(r.revision,8);a.equal(r.epoch,10);a.deepEqual(after,{attempt:{state:'committed',execution_used:1},epoch:10,nist:1,receipts:1,markers:0});
   a.equal(reserve.ok,true);a.deepEqual(reserve.changes,[1,1,1,1,1,4]);a.equal(f.metrics().domainBatches,1);
  }else{
   a.equal(r,null);a.deepEqual(after,{attempt:null,epoch:9,nist:0,receipts:0,markers:0});
   a.equal(reserve.ok,false);a.equal(reserve.reason,'CHECK_CONSTRAINT','atomic guard CHECK denial, not a depth failure');a.equal(f.metrics().domainBatches,0);
  }
  console.log(JSON.stringify({case:mode,noteEvidenceUnchanged:true,receipt:!!r,...f.metrics()}));
 });

test('held acquisition native exact independent capture through actual parser, receipt and readback',{timeout:120000},async t=>{
 const f=await fixture(t,'held-acquisition-success'),c=await f.heldAcquire();a.ok(c);a.deepEqual(c,f.command.candidate);a.deepEqual(f.acquisitionStats(),{acquisitionCalls:1,readerCalls:2});const result=await f.make().execute({...f.command,candidate:c});a.ok(result);a.equal(result.revision,8);a.equal((await f.state()).attempt.state,'committed');a.equal((await f.state()).nist,1);a.ok((await f.read())?.batches.some(x=>x.policy.source==='nist-it'));a.equal(f.metrics().domainBatches,1);console.log(JSON.stringify({case:'held-acquisition-success',...f.acquisitionStats(),receipt:true,readback:true,remote:false}));
});
for(const mode of ['held-acquisition-before-revoke','held-acquisition-invalid-capture','held-acquisition-substitute','held-acquisition-revoke'])test('held acquisition native '+mode,{timeout:120000},async t=>{
 const f=await fixture(t,mode);a.equal(await f.heldAcquire(),null);const s=await f.state();a.equal(s.attempt,null);a.equal(s.epoch,9);a.deepEqual([s.nist,s.receipts,s.events,s.outbox,s.markers],[0,0,0,0,0]);const expected=mode==='held-acquisition-before-revoke'||mode==='held-acquisition-invalid-capture'?0:1;a.equal(f.acquisitionStats().acquisitionCalls,expected);console.log(JSON.stringify({case:mode,...f.acquisitionStats(),noEffect:true,remote:false}));
});

// Exact hosted migrations, null-only authority mirror, existing independent synthetic proof.
for(const mode of ['canonical-success','canonical-revoke'])test('native D1 hosted intelligence '+mode,{timeout:120000},async t=>{
 const f=await fixture(t,mode),r=await f.make().execute(f.command),s=await f.state();
 if(mode==='canonical-success'){
  a.ok(r);a.equal(r.revision,8);a.equal(s.attempt.state,'committed');a.equal(s.epoch,10);a.deepEqual([s.receipts,s.runs,s.events,s.outbox,s.markers,s.nist],[1,1,1,1,0,1]);a.ok((await f.read())?.batches.some(x=>x.policy.source==='nist-it'));a.deepEqual(await f.make().reconcile(f.command),r);a.equal(f.metrics().domainBatches,1);
 }else{
  a.equal(r,null);a.equal(s.attempt.state,'open');a.equal(s.attempt.execution_used,0);a.equal(s.epoch,9);a.deepEqual([s.receipts,s.runs,s.events,s.outbox,s.markers,s.nist],[0,0,0,0,0,0]);a.equal(await f.read(),null);
 }
});

 // New integration only: exact actual hosted migrations and native D1, actual
 // RSS parser/executor, independent synthetic retained command. No remote calls.
for(const mode of ['canonical-live-success','canonical-live-retain-unknown'])test('native D1 held source job '+mode,{timeout:120000},async t=>{
 const f=await fixture(t,mode),out=await f.liveJob(),s=await f.state();
 a.deepEqual(f.liveStats(),{retains:1,liveFetches:1});
 if(mode==='canonical-live-success'){
  a.equal(out.status,'verified');a.equal(out.receipt.revision,8);a.equal(s.attempt.state,'committed');a.equal(s.epoch,10);a.deepEqual([s.receipts,s.runs,s.events,s.outbox,s.markers,s.nist],[1,1,1,1,0,1]);a.ok((await f.read())?.batches.some(x=>x.policy.source==='nist-it'));
 }else{
  a.equal(out.status,'unresolved');a.equal(s.attempt,null);a.equal(s.epoch,9);a.deepEqual([s.receipts,s.runs,s.events,s.outbox,s.markers,s.nist],[0,0,0,0,0,0]);
 }
 // A second invocation must never reacquire or execute the retained original.
 a.equal((await f.liveJob()).status,'unresolved');a.deepEqual(f.liveStats(),{retains:1,liveFetches:1});a.deepEqual(await f.state(),s);
});

for(const mode of ['canonical-live-scheduled-concurrent','canonical-live-scheduled-lost-ack','canonical-live-scheduled-no-quota'])test('native D1 scheduled briefing '+mode,{timeout:120000},async t=>{
 const f=await fixture(t,mode);
 const results=mode.endsWith('concurrent')?await Promise.all([f.scheduledJob(),f.scheduledJob()]):[await f.scheduledJob(),await f.scheduledJob()];
 const state=await f.state(),intent=(await f.intent()).acquisition_ticket_digest;
 if(mode.endsWith('concurrent')){
  a.equal(results.filter(x=>x.status==='verified').length,1);a.equal(f.intentAcks(),1);a.match(intent,/^[a-f0-9]{64}$/);a.deepEqual(f.liveStats(),{retains:1,liveFetches:1});
  a.equal(state.attempt.state,'committed');a.equal(state.epoch,10);a.deepEqual([state.receipts,state.runs,state.events,state.outbox,state.markers,state.nist],[1,1,1,1,0,1]);a.ok((await f.read())?.batches.some(x=>x.policy.source==='nist-it'));
 }else{
  a.ok(results.every(x=>x.status==='unresolved'));a.equal(f.intentAcks(),mode.endsWith('lost-ack')?1:0);if(mode.endsWith('lost-ack'))a.match(intent,/^[a-f0-9]{64}$/);else a.equal(intent,null);
  a.deepEqual(f.liveStats(),{retains:0,liveFetches:0});a.equal(state.attempt,null);a.equal(state.epoch,9);a.deepEqual([state.receipts,state.runs,state.events,state.outbox,state.markers,state.nist],[0,0,0,0,0,0]);
 }
});
