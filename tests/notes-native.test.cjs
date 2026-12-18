const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {createNotesSharedPort}=require('../.build/apps/api/src/core/notes-shared-admission');
const {createNotesRoute}=require('../.build/apps/api/src/modules/productivity/notes-route');
const {createApplication}=require('../.build/apps/api/src/core/application');
const {aad,encode,envelopeBytes}=require('../.build/apps/api/src/modules/productivity/note-envelope');
const owner='synthetic-owner',recipient='synthetic-recipient',id='synthetic-note',ref='synthetic-key',source=JSON.stringify([owner,'note',id]),origin='https://fixture.invalid',csrf='synthetic-csrf-012345678901234567890123456789';
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
async function fixture(t){
 // Native D1 transport, SQLite solely for exact DDL/seed enumeration.
 const {Miniflare,convertV4MiniflareOptions}=require('node:module').createRequire(path.join(__dirname,'../node_modules/wrangler/package.json'))('miniflare');
 const opts=convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response(null,{status:404})}}',host:'127.0.0.1',port:0,cf:false,compatibilityDate:'2025-12-01',d1Databases:{DB:'00000000-0000-4000-8000-000000000006'}});
 a.equal(opts.resourcePersistencePath,undefined);const mf=new Miniflare({...opts,enableDevRegistry:false});t.after(()=>mf.dispose());
 const native=await mf.getD1Database('DB'),one=(sql,...args)=>native.prepare(sql).bind(...args).first();
 const db=new DatabaseSync(':memory:');try {
 for(const name of ['security-auth','application-preferences','productivity-storage','productivity-admission','productivity-d1','notes-storage'])db.exec(fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures/'+name+'.sql'),'utf8'));
 const expires=Date.now()+120000,issued=expires-28800000,principal={kind:'owner',ownerId:owner,sessionId:'synthetic-session',issuer:'synthetic-issuer',subject:'synthetic-subject',expiresAtMs:expires,revoked:false,csrf,elevation:null};
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,principal.issuer,principal.subject,7,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('synthetic-token',principal.sessionId,owner,principal.issuer,principal.subject,7,issued,expires,'synthetic-sealed',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,JSON.stringify({...principal,issuedAtMs:issued,authorityEpoch:7}),JSON.stringify({ownerId:owner,issuer:principal.issuer,subject:principal.subject,authorityEpoch:7,active:true}),7,3,2,0,1,1);
 db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(source,owner,recipient,3,1);
 for(const row of db.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all())a.equal((await native.prepare(row.sql).run()).success,true);
 for(const table of ['auth_owner_authority','auth_session','app_owner_scope','tx_authority','tx_retention'])for(const row of db.prepare('SELECT * FROM '+table).all()){
  const cols=Object.keys(row);a.equal((await native.prepare('INSERT INTO '+table+'('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')').bind(...Object.values(row)).run()).success,true);
 }
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 async function seal(revision){const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad({ownerScope:owner,id,revision},ref),tagLength:128},key,new TextEncoder().encode('Synthetic private note '+revision))),out=new Uint8Array(12+cipher.length);out.set(iv);out.set(cipher,12);return {version:1,keyRef:ref,payload:encode(out)};}
 let denyPhase=null,receiptProofCount=0,denyReceiptAt=0,retireReceiptAt=0,retireAfterCas=false,allowKey=true,lose=null,corrupt=false,rollbackRejected=false,revoked=false,statements=0,batches=0,maxBinds=0,maxBytes=0;
 const current=async()=>!revoked?{principal:{...principal},recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:Date.now(),scopeExpiresAtMs:expires}:null;
 // Controlled independent witness. No primary SQL lookup inside proof. Fixture explicitly
 // models the original capture/event receipt; not production policy or custody.
 const witnessed=new Map(),expected=new Map();
 const grant={noteId:id,allocationId:'create-a',deviceId:'synthetic-device',keyRef:ref,expiresAtMs:Date.now()+60000};let issuedGrant=false,retiredGrant=false,denyGrantPhase=null,allocation=null;
 const grantBound=b=>b.owner===owner&&b.recipient===recipient&&b.sessionId===principal.sessionId&&b.authorityEpoch===7&&b.recoveryEpoch===3&&b.configRevision===2&&!revoked&&allowKey&&!retiredGrant&&Date.now()<grant.expiresAtMs;
 const proof={async allocate(b,q){if(!grantBound(b)||issuedGrant||q.deadlineMs<=Date.now())return null;issuedGrant=true;return {...grant};},async creationGrant(b,q){if(!grantBound(b)||!issuedGrant||denyGrantPhase===q.phase||q.noteId!==id||q.allocationId!==grant.allocationId||q.keyRef!==ref||q.deadlineMs<=Date.now()||(q.phase==='execute'?!q.capture:q.capture!==null))return null;return {...grant};},current:async()=>!revoked,keyAllowed:(_b,i,_r,k)=>allowKey&&i===id&&k===ref,async expected(_b,q,k){return {key:k,targets:[...expected.values()].filter(r=>!r.deleted&&r.id>(q.after??'')).map(r=>({id:r.id,revision:r.revision,digest:digest(r)})),validUntilMs:expires};},async prove(b,q){if(q.phase==='receipt'&&++receiptProofCount===denyReceiptAt)return null;if(denyPhase===q.phase||!allowKey||revoked||q.attempt.id!==id||q.attempt.sourceKey!==source||b.owner!==owner||b.recipient!==recipient)return null;const now=Date.now();if((q.phase==='reserve'||q.phase==='execute')&&q.attempt.expected===null&&JSON.stringify(q.creationGrant)!==JSON.stringify(grant))return null;if(q.phase==='reserve'){if(q.attempt.expected!==(expected.get(id)?.revision??null)||q.priorDigest!==(expected.has(id)?digest(expected.get(id)):null)||q.eventEpoch!==q.mutationEpoch+1)return null;witnessed.set(q.attempt.recordKey,{reserve:q,eventEpoch:q.eventEpoch});}const w=witnessed.get(q.attempt.recordKey);if(!w)return null;if(q.phase==='execute'){if(!q.originalCapture||q.effectDigest!==w.reserve.effectDigest||q.currentDigest!==w.reserve.currentDigest||q.priorDigest!==w.reserve.priorDigest)return null;w.capture=q.originalCapture;}if(q.phase==='receipt'&&(!w.capture||w.capture!==q.originalCapture||q.currentDigest!==digest(expected.get(id))))return null;if(q.phase==='pending'&&q.originalCapture!==w.capture&&w.capture!==undefined)return null;if(q.phase==='receipt'&&receiptProofCount===retireReceiptAt)allowKey=false;return {key:q.key,policyId:'fixture-policy',observedAtMs:now,expiresAtMs:q.deadlineMs,eventEpoch:q.phase==='receipt'?w.eventEpoch:q.eventEpoch};}};
 // All core SQL now executes on native D1. Existing controlled synthetic witness,
 // including commit notification, is retained; it is not independent production authority.
 const port={prepare(sql){return {bind(...args){return {sql,args};}};},async batch(list){
  const effect=list.some(x=>x.sql.startsWith('INSERT INTO tx_event')),reserve=list.some(x=>x.sql.startsWith('INSERT INTO tx_attempt'));
  const injection=effect&&corrupt;if(injection)corrupt=false;
  const executed=injection?[...list,{sql:'INSERT INTO tx_batch_guard(id,ok) VALUES(5,0)',args:[]}]:list;
  batches++;statements+=executed.length;for(const s of executed){maxBinds=Math.max(maxBinds,s.args.length);maxBytes=Math.max(maxBytes,Buffer.byteLength(s.sql));a.ok(s.args.length<=100);}
  let result;try{result=await native.batch(executed.map(s=>native.prepare(s.sql).bind(...s.args)));}
  catch(e){if(injection)rollbackRejected=/CHECK constraint failed/i.test(String(e));throw e;}
  a.equal(injection,false,'invalid CHECK must reject the entire native batch');a.ok(result.every(x=>x.success));
  if(effect){const r=await one('SELECT id,revision,created_at AS createdAt,updated_at AS updatedAt,sealed,deleted FROM note_source WHERE owner=? AND id=?',owner,id);expected.set(id,{id:r.id,revision:r.revision,createdAt:r.createdAt,updatedAt:r.updatedAt,sealed:r.sealed===null?null:JSON.parse(r.sealed),deleted:!!r.deleted});}
  if(retireAfterCas&&list.some(x=>x.sql.startsWith("UPDATE tx_attempt SET state='committed'"))){retireAfterCas=false;allowKey=false;}
  if(lose==='reserve'&&reserve||lose==='effect'&&effect){lose=null;throw Error('lost acknowledgement');}return result;
 }};
 const route=createNotesRoute(async(_b,signal,deadline)=>{const ctx=await current();return ctx?createNotesSharedPort(port,ctx,proof,current,Date.now,signal,deadline):null;},current,envelopeBytes,origin);
 const app=createApplication({origin,verify:current,preferences:{read:async()=>({theme:'light',density:'compact',revision:1})},features:{productivity:{enabled:true,read:route.read,mutate:route.mutate,reconcile:route.mutate}},assets:async()=>new Response(null,{status:404})});
 const call=(method,suffix='',body,headers={})=>app.fetch(new Request(origin+'/api/v1/notes'+suffix,{method,headers:{...(method==='GET'?{}:{Origin:origin,'X-CSRF-Token':csrf}),...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})}));
 const create=async()=>{if(!allocation){const r=await call('POST','/create-target',{});if(r.status!==200)return r;allocation=(await r.json()).data;a.equal(allocation.noteId,id);a.equal(allocation.allocationId,grant.allocationId);}return call('POST','',{op:'create',id:allocation.noteId,sealed:await seal(1)},{'Idempotency-Key':allocation.allocationId});};
 return {one,call,create,seal,lose(x){lose=x;},rollback(){corrupt=true;},rollbackRejected:()=>rollbackRejected,metrics:()=>({batches,statements,maxBinds,maxBytes})};
 }finally{db.close();}
}
const data=async(r,code)=>{a.equal(r.status,code);const x=await r.json();a.equal(x.ok,true);return x.data;};

test('NOTE-NATIVE-01 actual D1 protected lifecycle, lost acknowledgement and exact no-replay receipt',async t=>{
 const f=await fixture(t),count=async table=>(await f.one('SELECT count(*) AS n FROM '+table)).n;
 f.lose('effect');a.equal((await f.create()).status,503);
 a.deepEqual(await f.one('SELECT state,execution_used FROM tx_attempt'),{state:'open',execution_used:1});
 a.equal((await f.one('SELECT mutation_epoch FROM tx_authority')).mutation_epoch,1);a.equal(await count('tx_receipt'),1);
 a.deepEqual(await data(await f.call('GET','/write-status'),200),{state:'blocked',pending:{key:'create-a',id,revision:1}});
 a.equal((await f.create()).status,503);
 a.deepEqual(await data(await f.call('POST','/reconcile',{key:'create-a'}),200),{key:'create-a',receipt:{id,revision:1}});
 a.deepEqual(await f.one('SELECT state,execution_used FROM tx_attempt'),{state:'committed',execution_used:1});a.equal(await count('tx_receipt'),1);
 a.equal((await data(await f.call('GET','?limit=10'),200)).items[0].revision,1);
 a.deepEqual(await data(await f.call('PATCH','/'+id,{op:'replace',id,sealed:await f.seal(2)},{'Idempotency-Key':'edit-a','If-Match':'"1"'}),200),{id,revision:2});
 a.deepEqual(await data(await f.call('DELETE','/'+id,undefined,{'Idempotency-Key':'delete-a','If-Match':'"2"'}),200),{id,revision:3});
 a.equal((await data(await f.call('GET','?limit=10'),200)).items.length,0);
 for(const table of ['tx_attempt','tx_receipt','tx_event','tx_outbox'])a.equal(await count(table),3);
 a.equal((await f.one('SELECT mutation_epoch FROM tx_authority')).mutation_epoch,3);a.equal(await count('tx_batch_guard'),0);
 a.equal((await f.one('SELECT deleted FROM note_source WHERE owner=? AND id=?',owner,id)).deleted,1);
 a.ok(f.metrics().maxBinds>0&&f.metrics().maxBinds<=100);t.diagnostic(JSON.stringify({nativeD1:true,...f.metrics()}));
});
test('NOTE-NATIVE-02 actual D1 atomic rollback leaves unused original hold and no edit effects',async t=>{
 const f=await fixture(t),count=async table=>(await f.one('SELECT count(*) AS n FROM '+table)).n;
 a.deepEqual(await data(await f.create(),201),{id,revision:1});
 const previous=await f.one('SELECT revision,sealed FROM note_source WHERE owner=? AND id=?',owner,id);
 f.rollback();a.equal((await f.call('PATCH','/'+id,{op:'replace',id,sealed:await f.seal(2)},{'Idempotency-Key':'edit-a','If-Match':'"1"'})).status,503);
 a.equal(f.rollbackRejected(),true,'must reach actual injected native CHECK failure');
 a.deepEqual(await f.one('SELECT state,execution_used FROM tx_attempt WHERE idem_key=?','edit-a'),{state:'open',execution_used:0});
 a.deepEqual(await f.one('SELECT revision,sealed FROM note_source WHERE owner=? AND id=?',owner,id),previous);
 a.equal((await f.one('SELECT mutation_epoch FROM tx_authority')).mutation_epoch,1);a.equal(await count('tx_attempt'),2);
 for(const table of ['tx_receipt','tx_event','tx_outbox'])a.equal(await count(table),1);
 a.equal(await count('tx_batch_guard'),0);
 a.equal((await f.call('POST','/reconcile',{key:'edit-a'})).status,503);
 a.ok(f.metrics().maxBinds>0&&f.metrics().maxBinds<=100);t.diagnostic(JSON.stringify({nativeD1:true,rollbackRejected:true,...f.metrics()}));
});
