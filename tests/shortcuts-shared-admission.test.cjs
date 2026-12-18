const {test}=require('node:test');const a=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');const {mkdtempSync,readFileSync,rmSync}=require('node:fs');const {tmpdir}=require('node:os');const {join}=require('node:path');
const {createShortcutsSharedPort}=require('../.build/apps/api/src/core/shortcuts-shared-admission');
const {createMountedShortcutRoute,SHORTCUT_PATH}=require('../.build/apps/api/src/modules/gateway/shortcut-route');
const {noBlockingAttempts}=require('../.build/apps/api/src/core/productivity-attempt-integrity');
const owner='synthetic-owner',recipient='synthetic-recipient',kind='gateway-shortcuts',op='PUT:gateway-shortcuts:preferences';
const source=JSON.stringify([owner,kind,'preferences']),link=Object.freeze({id:'synthetic-link',revision:1});
const dir=Object.freeze([{id:'synthetic-category',kind:'category',revision:1,categoryId:null,approved:1},{id:link.id,kind:'link',revision:1,categoryId:'synthetic-category',approved:1}]);
const row=(revision,f=[],r=[])=>({revision,favourites:JSON.stringify(f),recent:JSON.stringify(r)});
const receiptKey=key=>JSON.stringify([owner,recipient,op,key]);
const metadata=revision=>JSON.stringify({kind,targetId:'preferences',revision});
const equal=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),v=>v.toString(16).padStart(2,'0')).join('');
const ddl=n=>readFileSync(join(__dirname,'../packages/testing/fixtures',n+'.sql'),'utf8');
function extend(s,from,to){if(!s.includes(from)){a.ok(s.includes(to),'common DDL not recognised');return s;}return s.replace(from,to);}
// Test-only explicit gateway branch against the actual shared base schema. S01
// owns merging this discriminant/terminal check into the common fixture and DDL.
const kinds=s=>s.includes("'gateway-shortcuts'")?s:extend(s,"kind IN('task','goal','health')","kind IN('task','goal','health','gateway-shortcuts')");
const attemptDDL=s=>{s=kinds(s);if(s.includes("WHEN kind='gateway-shortcuts'"))return s;return extend(s,"CASE WHEN kind='health' THEN","CASE WHEN kind='gateway-shortcuts' THEN (target_id='preferences' AND operation='PUT:gateway-shortcuts:preferences' AND typeof(expected_revision)='integer' AND expected_revision BETWEEN 1 AND 9007199254740991 AND state IN('open','committed') AND receipt_key=json_array(owner,recipient,operation,idem_key) AND length(CAST(idem_key AS BLOB)) BETWEEN 1 AND 128 AND instr(idem_key,char(0))=0 AND idem_key NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(digest AS BLOB))=64 AND instr(digest,char(0))=0 AND digest NOT GLOB '*[^a-f0-9]*') WHEN kind='health' THEN");};
function fixture(t,origin='https://fixture.invalid',scopeLifetime=60000){
 const folder=mkdtempSync(join(tmpdir(),'pcc-shortcut-shared-')),file=join(folder,'shared.sqlite');let db=new DatabaseSync(file),maxBinds=0,maxSQL=0,batches=0,atomicBatches=0;
 t.after(()=>{db.close();rmSync(folder,{recursive:true,force:true});});
 db.exec([ddl('security-auth'),ddl('application-preferences'),kinds(ddl('productivity-storage')),attemptDDL(ddl('productivity-admission')),ddl('productivity-d1'),ddl('gateway-directory'),ddl('gateway-shortcut-preferences')].join('\n'));
 const now=Date.now(),issued=now-1000,expires=issued+28800000,limit=now+scopeLifetime,csrf='A'.repeat(43);
 const authority={ownerId:owner,issuer:'https://fixture.invalid',subject:'synthetic-subject',authorityEpoch:1,active:true};
 let ctx={principal:{kind:'owner',ownerId:owner,sessionId:'session-a',issuer:authority.issuer,subject:authority.subject,expiresAtMs:expires,revoked:false,csrf,elevation:null},recipientScope:recipient,authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now,scopeExpiresAtMs:limit};
 const run=(sql,...args)=>db.prepare(sql).run(...args),get=(sql,...args)=>db.prepare(sql).get(...args);
 run('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)',owner,authority.issuer,authority.subject,1,1,1);
 run('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)',owner,recipient,1,1,1,1,1);
 const session=()=>JSON.stringify({ownerId:owner,sessionId:ctx.principal.sessionId,issuer:authority.issuer,subject:authority.subject,authorityEpoch:1,issuedAtMs:issued,expiresAtMs:expires,revoked:false,csrf:ctx.principal.csrf});
 const seedSession=()=>run('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)','hash-'+ctx.principal.sessionId,ctx.principal.sessionId,owner,authority.issuer,authority.subject,1,issued,expires,'synthetic-seal',0);
 seedSession();run('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)',owner,recipient,session(),JSON.stringify(authority),1,1,1,0,1,1);
 run('INSERT INTO gateway_directory_rows VALUES(?,?,?,?,?,?,?,?,?)',owner,'synthetic-category','category','approved','Synthetic category',0,1,null,null);
 run('INSERT INTO gateway_directory_rows VALUES(?,?,?,?,?,?,?,?,?)',owner,link.id,'link','approved','Synthetic link',0,1,'synthetic-category','https://example.invalid/');
 for(const k of [source,...dir.map(d=>JSON.stringify([owner,'gateway-'+d.kind,d.id]))])run('INSERT INTO tx_retention VALUES(?,?,?,?,1)',k,owner,recipient,1);
 run('INSERT INTO gateway_shortcut_preferences VALUES(?,?,?,?)',owner,1,'[]','[]');run('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)',source,owner,kind,'preferences',1,null,metadata(1));
 let witness=row(1),next=null,mode='',view='view-a',stalled=null,observedSignal=null;const captures=new Map(),errors=[];
 const stall=signal=>{observedSignal=signal;return new Promise(resolve=>{stalled=resolve;});};
 // Synthetic independent policy oracle: compare explicitly expected inventory,
 // before/after, command identity and original capture, not values from primary DB.
 const proofs={currentView:async()=>view,prove:async(c,q,signal)=>{
  if(c.principal.ownerId!==owner||c.recipientScope!==recipient||q.viewKey!==view||q.sourceKey!==source||!equal(q.directory,dir)||!equal(q.before,witness))return null;
  if(q.phase==='read'){if(q.attempt!==null||!equal(q.after,witness))return null;}
  else if(q.phase==='reserve'){if(!next||!equal(q.after,next.row)||q.attempt.key!==next.key||q.attempt.expected!==witness.revision||q.attempt.revision!==next.row.revision||q.attempt.capture!==null)return null;const deadline=Math.min(limit,Date.now()+40000);captures.set(next.key,{digest:q.attempt.digest,expected:q.attempt.expected,revision:q.attempt.revision,capture:await hash(['pcc-shortcuts-capture-v1',q.bindingDigest,'policy-a',deadline]),deadline});return {bindingDigest:q.bindingDigest,policyId:'policy-a',observedAtMs:Date.now(),expiresAtMs:deadline};}
  else {const c0=captures.get(q.attempt.key);if(!c0||q.attempt.digest!==c0.digest||q.attempt.expected!==c0.expected||q.attempt.revision!==c0.revision||q.attempt.capture!==c0.capture)return null;
   if(q.phase==='execute'){if(mode==='stall-execute')await stall(signal);if(!next||!equal(q.after,next.row)||mode==='deny-execute')return null;if(mode==='retire-directory')run("UPDATE gateway_directory_rows SET visibility='blocked' WHERE id=?",link.id);}
   else if(q.phase==='receipt'){if(!equal(q.after,witness)||mode==='deny-receipt')return null;}
  }
  return {bindingDigest:q.bindingDigest,policyId:'policy-a',observedAtMs:Date.now(),expiresAtMs:Math.min(limit,Date.now()+30000)};
 }};
 const adapter={prepare:sql=>({bind:(...args)=>({sql,args})}),batch:async stmts=>{batches++;db.exec('BEGIN IMMEDIATE');const out=[];try{for(const {sql,args} of stmts){maxBinds=Math.max(maxBinds,args.length);maxSQL=Math.max(maxSQL,Buffer.byteLength(sql));a.ok(args.length<=100);const s=db.prepare(sql);if(/^SELECT\s/i.test(sql))out.push({success:true,results:s.all(...args)});else{const r=s.run(...args);out.push({success:true,results:[],meta:{changes:Number(r.changes)}});}}db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');errors.push(String(e.message));throw e;}
  if(stmts.length>1){atomicBatches++;a.ok(next);witness=next.row;next=null;if(mode==='lose-batch')throw Error('synthetic lost batch acknowledgement');}
  if(mode==='lose-reserve'&&stmts.length===1&&stmts[0].sql.startsWith('INSERT INTO tx_attempt')&&out[0].meta?.changes===1)throw Error('synthetic lost reserve acknowledgement');return out;}};
 const service=()=>createShortcutsSharedPort(adapter,ctx,proofs,async()=>ctx,Date.now,new AbortController().signal);
 const route=createMountedShortcutRoute(adapter,proofs,async request=>{if(mode==='stall-resolver')await stall(request.signal);return ctx;},origin);
 const request=(path=SHORTCUT_PATH,method='GET',body,headers={},signal)=>route(new Request(origin+path,{method,signal,headers:{...(method==='GET'?{}:{Origin:origin,'X-CSRF-Token':ctx.principal.csrf,'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),ctx,'fixture-correlation');
 const counts=()=>({attempts:get('SELECT count(*) AS n FROM tx_attempt').n,receipts:get('SELECT count(*) AS n FROM tx_receipt').n,events:get('SELECT count(*) AS n FROM tx_event').n,outbox:get('SELECT count(*) AS n FROM tx_outbox').n,epoch:get('SELECT mutation_epoch AS n FROM tx_authority WHERE owner=?',owner).n,markers:get('SELECT count(*) AS n FROM tx_batch_guard').n});
 const barrier=()=>get('SELECT CASE WHEN '+noBlockingAttempts()+' THEN 1 ELSE 0 END AS clear',owner).clear;
 return {service,request,browserRequest:r=>route(r,ctx,'fixture-correlation'),stalled:()=>stalled!==null,release:()=>{const resolve=stalled;stalled=null;resolve?.();},observedSignal:()=>observedSignal,expect:(key,r)=>next={key,row:r},mode:m=>mode=m,counts,barrier,get,run,errors,rotate:()=>{run('UPDATE auth_session SET revoked=1 WHERE session_id=?',ctx.principal.sessionId);ctx={...ctx,principal:{...ctx.principal,sessionId:'session-b',csrf:'B'.repeat(43)},requestNowMs:Date.now()};seedSession();run('UPDATE tx_authority SET session=? WHERE owner=?',session(),owner);},reopen:()=>{db.close();db=new DatabaseSync(file);db.exec('PRAGMA foreign_keys=ON');},measure:()=>({maxBinds,maxSQL,batches,atomicBatches})};
}
const pin={kind:'toggle-favourite',link},launch={kind:'launch',link},clear={kind:'clear-recent'};
const empty={revision:1,favourites:[],recent:[]};
function committed(x,rev){a.equal(x.outcome,'committed',JSON.stringify(x));a.equal(x.snapshot.preferences.revision,rev);a.equal(x.snapshot.admission,'clear');}
test('actual shared gateway planner/ledger effects persist across database reopen, including no-op receipt',async t=>{const f=fixture(t);let s=f.service();a.deepEqual(await s.read(),{preferences:empty,admission:'clear'});f.expect('pin',row(2,[link]));committed(await s.submit('pin',1,pin),2);f.expect('launch',row(3,[link],[link]));committed(await s.submit('launch',2,launch),3);f.reopen();s=f.service();a.deepEqual((await s.read()).preferences,{revision:3,favourites:[link],recent:[link]});f.expect('clear',row(4,[link]));committed(await s.submit('clear',3,clear),4);f.expect('no-op',row(4,[link]));committed(await s.submit('no-op',4,clear),4);a.deepEqual(f.counts(),{attempts:4,receipts:4,events:4,outbox:4,epoch:4,markers:0});a.equal(f.barrier(),1);const p=JSON.parse(f.get('SELECT payload FROM tx_receipt WHERE record_key=?',receiptKey('pin')).payload);a.deepEqual(p.data,{kind,revision:2});a.ok(!JSON.stringify(p).includes(link.id));a.deepEqual(f.errors,[]);t.diagnostic(JSON.stringify(f.measure()));});
test('receipt proof withheld leaves used open barrier; exact original recovery in new session, no replay',async t=>{const f=fixture(t);let s=f.service();f.expect('held',row(2,[link]));f.mode('deny-receipt');a.equal((await s.submit('held',1,pin)).outcome,'unresolved');a.equal(f.barrier(),0);a.equal(f.get('SELECT execution_used FROM tx_attempt').execution_used,1);a.equal((await s.read()).admission,'blocked');a.equal((await s.submit('another',2,launch)).outcome,'unresolved');f.rotate();f.reopen();s=f.service();f.mode('');a.equal((await s.reconcile('wrong')).outcome,'unresolved');committed(await s.reconcile('held'),2);a.deepEqual(f.counts(),{attempts:1,receipts:1,events:1,outbox:1,epoch:1,markers:0});a.equal(f.barrier(),1);t.diagnostic(JSON.stringify(f.measure()));});
test('lost reservation acknowledgement cannot execute or infer no effect',async t=>{const f=fixture(t),s=f.service();f.expect('reserve-lost',row(2,[link]));f.mode('lose-reserve');a.equal((await s.submit('reserve-lost',1,pin)).outcome,'unresolved');a.equal(f.get('SELECT execution_used FROM tx_attempt').execution_used,0);f.mode('');a.equal((await s.reconcile('reserve-lost')).outcome,'unresolved');a.equal(await s.recoverPending(),null);a.equal(f.barrier(),0);a.deepEqual(f.counts(),{attempts:1,receipts:0,events:0,outbox:0,epoch:0,markers:0});t.diagnostic(JSON.stringify(f.measure()));});
test('retained directory changes after execute proof abort atomic batch and retain unused attempt',async t=>{const f=fixture(t),s=f.service();f.expect('retired',row(2,[link]));f.mode('retire-directory');a.equal((await s.submit('retired',1,pin)).outcome,'unresolved');a.equal(f.get('SELECT execution_used FROM tx_attempt').execution_used,0);a.equal(f.get('SELECT revision FROM gateway_shortcut_preferences').revision,1);a.equal(await s.read(),null);a.deepEqual(f.counts(),{attempts:1,receipts:0,events:0,outbox:0,epoch:0,markers:0});a.ok(f.errors.some(x=>/CHECK constraint failed/.test(x)));t.diagnostic(JSON.stringify(f.measure()));});
test('existing task open barrier and denied metadata retention prevent shortcut writes',async t=>{const f=fixture(t),s=f.service(),key=JSON.stringify([owner,recipient,'POST:task:collection','task-attempt']);f.run('INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,expected_revision,capture_binding_digest,state) VALUES(?,?,?,?,?,\'task\',NULL,?,?,?,NULL,?,\'open\')',key,owner,recipient,1,1,'POST:task:collection','task-attempt','a'.repeat(64),'b'.repeat(64));f.expect('pin',row(2,[link]));a.equal((await s.read()).admission,'blocked');a.equal((await s.submit('pin',1,pin)).outcome,'unresolved');a.equal(f.counts().attempts,1);a.equal(f.counts().epoch,0);a.equal(await s.recoverPending(),null);f.run('UPDATE tx_retention SET allowed=0 WHERE source_key=?',source);a.equal(await s.read(),null);a.equal((await s.submit('pin-again',1,pin)).outcome,'unresolved');t.diagnostic(JSON.stringify(f.measure()));});
test('lost atomic batch acknowledgement retains used barrier and exact receipt recovery without resend',async t=>{const f=fixture(t),s=f.service();f.expect('batch-lost',row(2,[link]));f.mode('lose-batch');a.equal((await s.submit('batch-lost',1,pin)).outcome,'unresolved');a.equal(f.barrier(),0);a.equal(f.get('SELECT execution_used FROM tx_attempt').execution_used,1);f.mode('');committed(await s.reconcile('batch-lost'),2);a.deepEqual(f.counts(),{attempts:1,receipts:1,events:1,outbox:1,epoch:1,markers:0});t.diagnostic(JSON.stringify(f.measure()));});
test('server-only reload recovery settles only the single current retained gateway receipt without returning its key',async t=>{const f=fixture(t);let s=f.service();f.expect('reload-key',row(2,[link]));f.mode('deny-receipt');a.equal((await s.submit('reload-key',1,pin)).outcome,'unresolved');a.equal(await s.recoverPending(),null);f.rotate();f.reopen();s=f.service();f.mode('');a.deepEqual(await s.recoverPending(),{preferences:{revision:2,favourites:[link],recent:[]},admission:'clear'});a.equal(await s.recoverPending(),null);a.deepEqual(f.counts(),{attempts:1,receipts:1,events:1,outbox:1,epoch:1,markers:0});t.diagnostic(JSON.stringify(f.measure()));});

const routeData=async r=>{a.equal(r.status,200);a.equal(r.headers.get('cache-control'),'private, no-store');const x=await r.json();a.equal(x.ok,true);return x.data;};
test('mounted HTTP route: actual shared pin and held launch, status, exact receipt across session',async t=>{
 const f=fixture(t);const put=(key,rev,cmd,extra={})=>f.request(SHORTCUT_PATH,'PUT',cmd,{'Idempotency-Key':key,'If-Match':'"'+rev+'"',...extra});
 a.deepEqual(await routeData(await f.request()),{preferences:empty,admission:'clear'});
 a.deepEqual(await routeData(await f.request(SHORTCUT_PATH+'/write-status')),{writable:true});
 a.equal((await put('denied',1,pin,{'X-CSRF-Token':'wrong'})).status,403);a.equal(f.counts().attempts,0);
 f.expect('route-pin',row(2,[link]));committed(await routeData(await put('route-pin',1,pin)),2);
 f.expect('route-launch',row(3,[link],[link]));f.mode('deny-receipt');const pending=await routeData(await put('route-launch',2,launch));a.deepEqual(pending,{attemptKey:'route-launch',outcome:'unresolved'});
 a.deepEqual(await routeData(await f.request(SHORTCUT_PATH+'/write-status')),{writable:false});
 a.equal((await put('must-not-write',3,clear)).status,503);a.equal(f.counts().attempts,2);
 f.rotate();f.reopen();f.mode('');a.deepEqual(await routeData(await f.request(SHORTCUT_PATH+'/reconcile','POST',{attemptKey:'wrong'})),{attemptKey:'wrong',outcome:'unresolved'});
 a.equal((await f.request(SHORTCUT_PATH+'/reconcile','POST',{attemptKey:null,extra:true})).status,400);
 committed(await routeData(await f.request(SHORTCUT_PATH+'/reconcile','POST',{attemptKey:'route-launch'})),3);
 a.deepEqual(await routeData(await f.request()),{preferences:{revision:3,favourites:[link],recent:[link]},admission:'clear'});
 a.deepEqual(f.counts(),{attempts:2,receipts:2,events:2,outbox:2,epoch:2,markers:0});t.diagnostic(JSON.stringify(f.measure()));
});
test('mounted HTTP route: metadata denial and malformed requests cannot write or disclose shortcuts',async t=>{
 const f=fixture(t);a.equal((await f.request(SHORTCUT_PATH+'?owner=other')).status,400);
 a.equal((await f.request(SHORTCUT_PATH,'PUT',pin,{'Origin':'https://other.invalid','If-Match':'"1"','Idempotency-Key':'cross-origin'})).status,403);
 f.run('UPDATE tx_retention SET allowed=0 WHERE source_key=?',source);
 a.equal((await f.request()).status,503);a.equal((await f.request(SHORTCUT_PATH+'/write-status')).status,503);
 a.equal((await f.request(SHORTCUT_PATH,'PUT',pin,{'If-Match':'"1"','Idempotency-Key':'blocked'})).status,503);
 a.deepEqual(f.counts(),{attempts:0,receipts:0,events:0,outbox:0,epoch:0,markers:0});t.diagnostic(JSON.stringify(f.measure()));
});

// Real TLS transport between the existing corrected client and actual mounted
// route/ledger. Synthetic identity only; not Chromium, React or Workerd acceptance.
test('HTTPS gateway client: actual retained ledger, lost response, remount and retirement',{timeout:30000},async t=>{
 const {createServer,request:tlsRequest}=require('node:https'),{execFileSync}=require('node:child_process');
 const {createPersistentShortcuts}=require('../.build/apps/web/src/modules/gateway/persistent-shortcuts');
 const folder=mkdtempSync(join(tmpdir(),'pcc-gateway-tls-'));t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const key=join(folder,'key.pem'),cert=join(folder,'cert.pem');execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
 const ca=readFileSync(cert);let f,origin,puts=0,posts=0;const failures=[];
 const server=createServer({key:readFileSync(key),cert:ca},async(req,res)=>{try{
  const chunks=[];for await(const c of req)chunks.push(c);const headers=new Headers();for(const [k,v] of Object.entries(req.headers))if(v!==undefined)headers.set(k,Array.isArray(v)?v.join(', '):v);
  if(req.method==='PUT'){puts++;const k=headers.get('idempotency-key');if(k==='tls-pin')f.expect(k,row(2,[link]));else if(k==='tls-launch')f.expect(k,row(3,[link],[link]));else if(k==='tls-clear')f.expect(k,row(4,[link]));else throw Error('unexpected write');}
  if(req.method==='POST')posts++;
  const r=await f.browserRequest(new Request(origin+req.url,{method:req.method,headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})}));
  if(headers.get('idempotency-key')==='tls-launch'){a.equal(r.status,200);a.equal((await r.json()).data.outcome,'committed');res.destroy();return;}
  res.writeHead(r.status,Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
 }catch(e){failures.push(String(e));res.writeHead(500).end();}});
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});t.after(()=>new Promise(ok=>{server.closeAllConnections();server.close(ok);}));origin='https://127.0.0.1:'+server.address().port;f=fixture(t,origin);
 const transport=(p,init)=>new Promise((resolve,reject)=>{a.equal(init.credentials,'same-origin');a.equal(init.cache,'no-store');a.equal(init.redirect,'error');const h=Object.fromEntries(new Headers(init.headers));if(init.method!=='GET')h.Origin=origin;const r=tlsRequest(origin+p,{method:init.method,headers:h,ca,signal:init.signal},response=>{const chunks=[];response.on('data',c=>chunks.push(c));response.on('error',reject);response.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:response.statusCode,headers:response.headers})));});r.on('error',reject);r.end(init.body);});
 const host=keys=>{let live=true;const listeners=new Set();const scope={current:()=>live,verify:async signal=>live&&!signal.aborted,csrf:()=>live?'A'.repeat(43):null,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},invalidate:()=>{live=false;for(const fn of listeners)fn();}};return {client:createPersistentShortcuts(scope,transport,()=>keys.shift()),retire:scope.invalidate};};
 let h=host(['tls-pin','tls-launch']),c=h.client;t.after(()=>c.dispose());await c.refresh();a.deepEqual(c.getSnapshot().preferences,empty);await c.submit(pin);a.equal(c.getSnapshot().preferences.revision,2);
 await c.submit(launch);a.equal(c.getSnapshot().blocked,true);a.equal(c.getSnapshot().canReconcile,true);await c.refresh();a.equal(c.getSnapshot().preferences.revision,3);a.equal(c.getSnapshot().blocked,true);await c.submit(clear);a.equal(puts,2);
 await c.reconcile();a.equal(c.getSnapshot().blocked,false);a.equal(c.getSnapshot().canReconcile,false);a.equal(posts,1);c.dispose();f.reopen();h=host(['tls-clear']);c=h.client;await c.refresh();a.deepEqual(c.getSnapshot().preferences,{revision:3,favourites:[link],recent:[link]});await c.submit(clear);a.deepEqual(c.getSnapshot().preferences,{revision:4,favourites:[link],recent:[]});
 h.retire();a.equal(c.getSnapshot().preferences,null);a.equal(c.getSnapshot().blocked,true);await c.submit(clear);a.equal(puts,3);a.deepEqual(f.counts(),{attempts:3,receipts:3,events:3,outbox:3,epoch:3,markers:0});a.deepEqual(failures,[]);t.diagnostic(JSON.stringify(f.measure()));
});

test('gateway route deadline: stalled resolver receives abort, no late publication or effects',{timeout:5000},async t=>{
 const f=fixture(t,'https://fixture.invalid',250);f.mode('stall-resolver');const began=Date.now(),r=await f.request();a.equal(r.status,503);a.ok(Date.now()-began<1500);a.equal(f.stalled(),true);a.equal(f.observedSignal().aborted,true);f.release();await new Promise(r=>setTimeout(r,20));a.deepEqual(f.counts(),{attempts:0,receipts:0,events:0,outbox:0,epoch:0,markers:0});
});
test('gateway route abort: stalled execution proof leaves unused hold and no late replay',{timeout:5000},async t=>{
 const f=fixture(t);f.expect('abort-held',row(2,[link]));f.mode('stall-execute');const abort=new AbortController(),result=f.request(SHORTCUT_PATH,'PUT',pin,{'Idempotency-Key':'abort-held','If-Match':'"1"'},abort.signal);
 for(let i=0;i<200&&!f.stalled();i++)await new Promise(r=>setTimeout(r,5));a.equal(f.stalled(),true);a.equal(f.get('SELECT execution_used FROM tx_attempt').execution_used,0);abort.abort();a.equal((await result).status,503);a.equal(f.observedSignal().aborted,true);f.mode('');f.release();await new Promise(r=>setTimeout(r,20));a.equal(f.get('SELECT execution_used FROM tx_attempt').execution_used,0);a.equal(f.get('SELECT revision FROM gateway_shortcut_preferences').revision,1);a.deepEqual(f.counts(),{attempts:1,receipts:0,events:0,outbox:0,epoch:0,markers:0});a.equal(f.barrier(),0);
});

// Ratified explicit null-key recovery uses the actual route and shared ledger.
// A fresh browser-client instance has no original key; no implicit POST or replay.
test('null-key recovery: actual client remount, explicit proof, no key disclosure or replay',async t=>{
 const {createPersistentShortcuts}=require('../.build/apps/web/src/modules/gateway/persistent-shortcuts');
 const f=fixture(t),origin='https://fixture.invalid',path=SHORTCUT_PATH+'/reconcile';let puts=0,posts=0,live=true,token='A'.repeat(43);const seen=[];
 const scope={current:()=>live,verify:async signal=>live&&!signal.aborted,csrf:()=>token,subscribe:()=>()=>{},invalidate:()=>{live=false;}};
 const transport=async(p,init)=>{const h=new Headers(init.headers);if(init.method!=='GET')h.set('Origin',origin);if(init.method==='PUT')puts++;if(init.method==='POST'){posts++;seen.push(JSON.parse(init.body));}const r=await f.browserRequest(new Request(origin+p,{...init,headers:h}));if(init.method==='POST'&&r.status===200){const v=await r.clone().json();a.deepEqual(v.data,{preferences:{revision:2,favourites:[link],recent:[]},admission:'clear'});a.ok(!JSON.stringify(v).includes('original-secret'));}return r;};
 let c=createPersistentShortcuts(scope,transport,()=> 'original-secret');await c.refresh();f.expect('original-secret',row(2,[link]));f.mode('deny-receipt');await c.submit(pin);a.equal(c.getSnapshot().blocked,true);a.equal(f.get('SELECT execution_used FROM tx_attempt').execution_used,1);c.dispose();f.rotate();f.reopen();token='B'.repeat(43);live=true;c=createPersistentShortcuts(scope,transport,()=>a.fail('no new write key'));t.after(()=>c.dispose());await c.refresh();a.equal(c.getSnapshot().blocked,true);a.equal(c.getSnapshot().canReconcile,true);a.equal(posts,0);a.equal(puts,1);a.equal(f.barrier(),0);
 a.equal((await f.request(path,'POST',{attemptKey:null},{'X-CSRF-Token':'A'.repeat(43)})).status,403);a.equal((await f.request(path,'POST',{attemptKey:null},{Origin:'https://other.invalid'})).status,403);a.equal((await f.request('/api/v1/launcher/reconcile','POST',{attemptKey:null})).status,404);a.equal((await f.request(path,'GET')).status,405);
 await c.reconcile();a.equal(c.getSnapshot().blocked,true);a.equal(c.getSnapshot().canReconcile,true);a.equal(f.barrier(),0);f.mode('');await c.reconcile();a.equal(c.getSnapshot().blocked,false);a.equal(c.getSnapshot().canReconcile,false);a.deepEqual(c.getSnapshot().preferences,{revision:2,favourites:[link],recent:[]});a.deepEqual(seen,[{attemptKey:null},{attemptKey:null}]);a.equal(puts,1);a.equal(f.barrier(),1);a.deepEqual(f.counts(),{attempts:1,receipts:1,events:1,outbox:1,epoch:1,markers:0});a.deepEqual(f.errors,[]);t.diagnostic(JSON.stringify(f.measure()));
});
test('null-key recovery: missing, unused and other-domain held attempts never release or expose a key',async t=>{
 const f=fixture(t),path=SHORTCUT_PATH+'/reconcile';const denied=async()=>{const r=await f.request(path,'POST',{attemptKey:null});a.equal(r.status,503);a.deepEqual(await r.json(),{ok:false,error:{code:'UNAVAILABLE',correlationId:'fixture-correlation'}});};await denied();
 const task=JSON.stringify([owner,recipient,'POST:task:collection','other-key']);f.run('INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,expected_revision,capture_binding_digest,state) VALUES(?,?,?,?,?,\'task\',NULL,?,?,?,NULL,?,\'open\')',task,owner,recipient,1,1,'POST:task:collection','other-key','a'.repeat(64),'b'.repeat(64));await denied();a.equal(f.barrier(),0);f.run('DELETE FROM tx_attempt WHERE receipt_key=?',task);
 f.expect('unused-key',row(2,[link]));f.mode('lose-reserve');a.equal((await f.service().submit('unused-key',1,pin)).outcome,'unresolved');f.mode('');await denied();a.equal(f.get('SELECT execution_used FROM tx_attempt').execution_used,0);a.equal(f.barrier(),0);a.deepEqual(f.counts(),{attempts:1,receipts:0,events:0,outbox:0,epoch:0,markers:0});t.diagnostic(JSON.stringify(f.measure()));
});
test('null-key recovery: current exact authority epoch and CSRF acknowledgement required',async t=>{
 const {createPersistentShortcuts}=require('../.build/apps/web/src/modules/gateway/persistent-shortcuts');
 const f=fixture(t),path=SHORTCUT_PATH+'/reconcile';f.expect('epoch-key',row(2,[link]));f.mode('deny-receipt');a.equal((await f.service().submit('epoch-key',1,pin)).outcome,'unresolved');f.mode('');f.run('UPDATE tx_attempt SET authority_epoch=2 WHERE idem_key=?','epoch-key');a.equal((await f.request(path,'POST',{attemptKey:null})).status,503);a.equal(f.barrier(),0);f.run('UPDATE tx_attempt SET authority_epoch=1 WHERE idem_key=?','epoch-key');
 let token='A'.repeat(43),posts=0;const scope={current:()=>true,verify:async signal=>!signal.aborted,csrf:()=>token,subscribe:()=>()=>{},invalidate:()=>a.fail('unexpected retirement')};
 const c=createPersistentShortcuts(scope,async(p,init)=>{const h=new Headers(init.headers);if(init.method==='POST'){posts++;h.set('Origin','https://fixture.invalid');}const r=await f.browserRequest(new Request('https://fixture.invalid'+p,{...init,headers:h}));if(init.method==='POST'&&r.status===200)token='C'.repeat(43);return r;},()=>a.fail('no new key'));t.after(()=>c.dispose());await c.refresh();a.equal(c.getSnapshot().canReconcile,true);await c.reconcile();a.equal(posts,1);a.equal(c.getSnapshot().blocked,true);a.equal(c.getSnapshot().canReconcile,true);a.notEqual(c.getSnapshot().notice,'Pending shortcut save confirmed.');a.equal(f.barrier(),1);a.deepEqual(f.counts(),{attempts:1,receipts:1,events:1,outbox:1,epoch:1,markers:0});t.diagnostic(JSON.stringify(f.measure()));
});

test('null-key canonical JSON: reject duplicate or noncanonical bytes before settling held receipt',async t=>{
 const f=fixture(t),path=SHORTCUT_PATH+'/reconcile';f.expect('canonical-key',row(2,[link]));f.mode('deny-receipt');a.equal((await f.service().submit('canonical-key',1,pin)).outcome,'unresolved');f.mode('');
 const send=raw=>f.browserRequest(new Request('https://fixture.invalid'+path,{method:'POST',headers:{Origin:'https://fixture.invalid','X-CSRF-Token':'A'.repeat(43),'Content-Type':'application/json'},body:raw}));
 for(const raw of ['{"attemptKey":"other","attemptKey":null}','{"attemptKey":null,"attemptKey":null}','{ "attemptKey": null }','\uFEFF{"attemptKey":null}','{"attemptKey":null,"extra":true}']){a.equal((await send(raw)).status,400);a.equal(f.barrier(),0);}
 const r=await send('{"attemptKey":null}');a.equal(r.status,200);const result=await r.json();a.deepEqual(result,{ok:true,data:{preferences:{revision:2,favourites:[link],recent:[]},admission:'clear'}});a.ok(!JSON.stringify(result).includes('canonical-key'));a.equal(f.barrier(),1);a.deepEqual(f.counts(),{attempts:1,receipts:1,events:1,outbox:1,epoch:1,markers:0});t.diagnostic(JSON.stringify(f.measure()));
});
