// Actual decoder, pure planner, transition policy, durable admission and atomic
// batch through a local SQLite D1-shaped port. Not a native D1 or route test.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');const {DatabaseSync}=require('node:sqlite');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {executeD1Productivity}=require('../.build/apps/api/src/core/productivity-d1');
const {readAdmission,resolveAdmission}=require('../.build/apps/api/src/core/productivity-admission');
const owner='fixture-owner',recipient='fixture-recipient',id='fixture-item',origin='https://fixture.invalid',csrf='synthetic-csrf-012345678901234567890123456789';
const policy={maxAttempts:3,maxContinuations:3,leaseMs:1000,maxBackoffMs:60000},unavailable={ok:false,code:'UNAVAILABLE'};
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());for(const n of ['storage','d1','admission'])db.exec(fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures/productivity-'+n+'.sql'),'utf8'));
 const now=Date.now(),authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true},session={...authority,sessionId:'fixture-session',csrf,issuedAtMs:now-1000,expiresAtMs:now+60000,revoked:false};
 const b={principal:deriveOwnerPrincipal(session,authority,null,now),recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:now};a.ok(b.principal);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,JSON.stringify(session),JSON.stringify(authority),7,3,2,0,1,1);
 for(const target of [id,'fixture-other'])db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(JSON.stringify([owner,'task',target]),owner,recipient,3,1);
 const port=(hooks={})=>({prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){await hooks.before?.(stmts);db.exec('BEGIN IMMEDIATE');let out;try{out=stmts.map(({sql,args})=>{a.ok(args.length<=100);const q=db.prepare(sql);return sql.startsWith('SELECT')?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}}});db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}await hooks.after?.(stmts);return out;}});
 const create={title:'Synthetic item',due:new Date(now+3600000).toISOString(),priority:'normal',category:null};
 const request=(key,method='POST',body=create,rev=null,token=csrf)=>new Request(origin+'/api/v1/tasks'+(method==='POST'?'':'/'+id),{method,headers:{Origin:origin,'X-CSRF-Token':token,'Idempotency-Key':key,...(rev===null?{}:{'If-Match':String(rev)===String(Number(rev))?'"'+rev+'"':rev}),...(method==='DELETE'?{}:{'Content-Type':'application/json'})},...(method==='DELETE'?{}:{body:JSON.stringify(body)})});
 const execute=(req,p=port(),target=id)=>executeD1Productivity(p,{...b,requestNowMs:Date.now()},req,target,Date.now,policy);
 const rows=(name)=>db.prepare('SELECT * FROM tx_'+name+' ORDER BY rowid').all();
 const receiptKey=(key,method='POST')=>JSON.stringify([owner,recipient,method+':task:'+(method==='POST'?'collection':id),key]);
 const status=()=>readAdmission(port(),b,Date.now),resolve=(key)=>resolveAdmission(port(),b,key,Date.now);
 return {db,b,create,request,execute,port,rows,receiptKey,status,resolve};
}

const {createApplication}=require('../.build/apps/api/src/core/application');
const {createProductivityWriteRoute}=require('../.build/apps/api/src/core/productivity-write-route');
const {createPersistentProductivityRead}=require('../.build/apps/api/src/modules/productivity/read-storage');
const {createProductivityClient}=require('../.build/apps/web/src/modules/productivity/client');
const {createScopedProductivityWrite}=require('../.build/apps/web/src/core/scoped-write');
const {quickCaptureCommand}=require('../.build/apps/web/src/modules/productivity/quick-capture');
const {loadWorkloadReview}=require('../.build/apps/api/src/modules/productivity/review');
test('actual task and goal HTTP handler: create, edit, primary read-back with one guarded receipt per command',async t=>{
 const f=fixture(t),db=f.db,port=f.port();
 for(const name of ['security-auth.sql','application-preferences.sql'])db.exec(fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures',name),'utf8'));
 const p=f.b.principal,expiry=p.expiresAtMs;
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,p.issuer,p.subject,7,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token-hash',p.sessionId,owner,p.issuer,p.subject,7,expiry-28800000,expiry,'fixture-sealed-csrf',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 const goalId='fixture-goal';db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(JSON.stringify([owner,'goal',goalId]),owner,recipient,3,1);
 const key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256',length:256},false,['sign','verify']);
 let enabled=true,valid=true;
 const resolve=async()=>valid?{...f.b,requestNowMs:Date.now(),scopeExpiresAtMs:expiry}:null;
 const writes=createProductivityWriteRoute({db:port,policy,async available(){return enabled},async authorize(c,target){
  if(!enabled||c.principal.ownerId!==owner||c.recipientScope!==recipient)return null;
  const allocated=target.kind==='task'?id:goalId;
  if(target.id!==null&&target.id!==allocated)return null;
  return {owner,recipient,sessionId:p.sessionId,authorityEpoch:7,recoveryEpoch:3,configRevision:2,kind:target.kind,method:target.method,id:allocated,proofId:'fixture-proof',deadlineMs:expiry};
 }},resolve,Date.now);
 const app=createApplication({origin,verify:resolve,preferences:{read:async()=>({theme:'light',density:'compact',revision:1})},features:{productivity:{enabled:true,mutate:writes.mutate,read:async(r,c,correlationId)=>{
  if(new URL(r.url).pathname==='/api/v1/productivity/write-status')return writes.status(r,c,correlationId);
  const kind=new URL(r.url).pathname.includes('/goals')?'goal':'task';
  const result=await createPersistentProductivityRead(port,c,key,Date.now).list({ownerScope:owner,kind},25,null);
  return Response.json(result,{status:result.ok?200:503});
 }}},assets:async()=>new Response(null,{status:404})});
 // Actual application handler and persistent SQL adapter, synthetic independent authority.
 // Browser fetch semantics are simulated only at the request boundary (Origin is supplied by a real browser).
 const transport=(url,init)=>{const h=new Headers(init.headers);if(init.method!=='GET')h.set('Origin',origin);return app.fetch(new Request(origin+url,{...init,headers:h}));};
 const gate={verify:async()=>valid,csrf:()=>csrf,invalidate(){valid=false}};
 const write=createScopedProductivityWrite(gate,transport);
 const client=createProductivityClient(()=>csrf,(url,init)=>init.method==='GET'?transport(url,init):write(url,init));
 a.equal((await (await transport('/api/v1/productivity/write-status',{method:'GET'})).json()).data.writable,true);
 for(const [kind,target] of [['task',id],['goal',goalId]]){
  const command=kind==='task'?quickCaptureCommand('  Synthetic task  '):{title:'Synthetic goal',due:null,priority:'normal',category:null};a.ok(command);
  const created=await client.create(kind,command);
  a.deepEqual(created,{id:target,kind,revision:1});
  const first=(await client.list(kind,null,new AbortController().signal)).items[0];a.equal(first.title,'Synthetic '+kind);
  a.deepEqual(await client.change(first,{op:'edit',title:'Edited '+kind,due:null,priority:'high',category:null}),{id:target,kind,revision:2});
  const updated=(await client.list(kind,null,new AbortController().signal)).items[0];a.equal(updated.title,'Edited '+kind);a.equal(updated.priority,'high');a.equal(updated.revision,2);
 }
 const read=async kind=>(await client.list(kind,null,new AbortController().signal)).items[0];
 const task=await read('task'),goal=await read('goal');
 a.deepEqual(await client.change(task,{op:'complete'}),{id,kind:'task',revision:3});a.equal((await read('task')).status,'complete');
 a.deepEqual(await client.change(goal,{op:'milestone',id:'synthetic-milestone',title:'Synthetic milestone',done:true}),{id:goalId,kind:'goal',revision:3});a.equal((await read('goal')).milestones[0].done,true);
 const report=await loadWorkloadReview(client,7,new AbortController().signal,Date.now());a.deepEqual(report.tasks,{open:0,complete:1,overdue:0,dueWithin:0,undated:0});a.equal(report.goals.open,1);a.deepEqual(report.milestones,{complete:1,total:1,percent:100});
 a.equal(f.rows('receipt').length,6);a.equal(f.rows('authority')[0].mutation_epoch,6);a.ok(f.rows('attempt').every(x=>x.execution_used===1&&x.state==='committed'));
 enabled=false;a.equal((await (await transport('/api/v1/productivity/write-status',{method:'GET'})).json()).data.writable,false);
 await a.rejects(client.create('task',{title:'Denied',due:null,priority:'normal',category:null}));a.equal(f.rows('receipt').length,6);
});
