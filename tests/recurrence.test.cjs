// Repeating tasks: the IST schedule arithmetic, and completion on the production
// write and read path of the owner's planner over SQLite. All data is synthetic.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {nextDue,seriesFor,parseRule,istDate}=require('../.build/packages/shared-core/recurrence');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {createOwnerPrimaryProductivity,parseOwnerPrimaryPolicy,ownerPrimaryCursorKey}=require('../.build/apps/api/src/core/owner-primary-productivity');
const {weekAhead}=require('../.build/apps/web/src/modules/workspace/home-week');
const {createTaskActions}=require('../.build/apps/web/src/modules/productivity/task-actions');
const {createProductivityClient}=require('../.build/apps/web/src/modules/productivity/client');

const endOf=date=>date+'T18:29:59.999Z',noon=date=>Date.parse(date+'T12:00:00+05:30');
// Completes `count` times, each time on the day of the current occurrence.
function run(rule,first,count){
 const series=seriesFor(rule,endOf(first)),out=[];let due=endOf(first);
 for(let i=0;i<count&&due;i++){due=nextDue(series,due,noon(istDate(Date.parse(due))));out.push(due&&istDate(Date.parse(due)));}
 return out;
}
test('schedules clamp month ends without drifting, follow weekdays and stop at the end date',()=>{
 a.deepEqual(run('month/1//','2027-01-31',3),['2027-02-28','2027-03-31','2027-04-30']);
 a.deepEqual(run('year/1//','2028-02-29',4),['2029-02-28','2030-02-28','2031-02-28','2032-02-29']);
 // Every second week, Monday and Thursday; 4 January 2027 is a Monday.
 a.deepEqual(run('week/2/14/','2027-01-04',3),['2027-01-07','2027-01-18','2027-01-21']);
 a.deepEqual(run('day/3//2027-01-08','2027-01-01',3),['2027-01-04','2027-01-07',null]);
 for(const bad of ['day/0//','week/1//','month/1/1/','day/1//2027-02-30','hour/1//'])a.equal(parseRule(bad),null,bad);
 a.equal(seriesFor('day/1//2027-01-01',endOf('2027-01-02')),null);
});
test('the next occurrence skips missed dates, follows the current one and keeps the IST time',()=>{
 const due='2027-01-01T18:45:00.000Z',series=seriesFor('day/1//',due); // 00:15 IST on 2 January
 a.equal(nextDue(series,due,noon('2027-01-10')),'2027-01-10T18:45:00.000Z','first date after today');
 a.equal(nextDue(series,due,noon('2027-01-01')),'2027-01-02T18:45:00.000Z','completed early');
});
test('the week strip marks later repeats and does not count them',()=>{
 const item={kind:'task',id:'a',title:'a',priority:'normal',due:endOf('2027-01-05'),repeat:'day/2///2027-01-05'};
 const week=weekAhead({today:{total:1,items:[item]},upcoming:{total:0,items:[]}},[],noon('2027-01-05'));
 a.deepEqual(week.days.map(d=>d.items.map(i=>i.upcoming?'later':'current')),[['current'],[],['later'],[],['later'],[],['later']]);
 a.equal(week.beyond,0);
});

const {createScopedProductivityWrite}=require('../.build/apps/web/src/core/scoped-write');
const owner='fixture-owner',recipient='fixture-recipient',origin='https://fixture.pages.dev',csrf='synthetic-csrf-012345678901234567890123456789';
const sql=n=>fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot',n),'utf8');
async function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['0001_auth.sql','0002_scope_preferences.sql','0003_mvp_read_storage.sql','0004_mvp_write_storage.sql'])db.exec(sql(n));
 const now=Date.now(),expiry=now+600000,authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true},session={...authority,sessionId:'fixture-session',csrf,issuedAtMs:expiry-28800000,expiresAtMs:expiry,revoked:false};
 const principal=deriveOwnerPrincipal(session,authority,null,now);
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,authority.issuer,authority.subject,7,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token-hash',session.sessionId,owner,authority.issuer,authority.subject,7,session.issuedAtMs,expiry,'fixture-sealed-csrf',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,null,null,7,3,2,0,1,1);
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){db.exec('BEGIN IMMEDIATE');try{const out=list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const config={mode:'owner-read-only',origin,ownerId:owner,recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2};
 const policy=parseOwnerPrimaryPolicy(JSON.stringify({...config,mode:'owner-primary-tasks-v1',cursorKeyHex:'12'.repeat(32)}),config),cursor=await ownerPrimaryCursorKey(policy);
 // Slightly in the past: the SQLite clock can trail Date.now by a few milliseconds.
 const clock=()=>Date.now()-50;
 const context=()=>({principal,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:clock(),scopeExpiresAtMs:expiry});
 const handler=createOwnerPrimaryProductivity(D1,policy,cursor,async()=>context(),clock);
 const call=async(method,target,{body,match,key,headers}={})=>{const route=target==='productivity/reconcile'?handler.reconcile:method==='GET'?handler.read:handler.mutate;const r=await route(new Request(origin+'/api/v1/'+target,{method,headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':key??crypto.randomUUID(),...(match?{'If-Match':'"'+match+'"'}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})}),context(),'fixture-correlation');return {status:r.status,data:(await r.json()).data};};
 const stored=()=>db.prepare('SELECT payload FROM tx_source').all().map(x=>JSON.parse(x.payload));
 // The homepage's own client and write transport, over the same routes.
 const actions=createTaskActions(onSend=>{const send=async(url,init)=>{if(init.method!=='GET')onSend();const request=new Request(origin+url,{...init,cache:'default',headers:{...Object.fromEntries(new Headers(init.headers)),Origin:origin}});return (init.method==='GET'?handler.read:handler.mutate)(new Request(request.url.replace(/productivity\/(?:get|update)Task\b/,'tasks'),request),context(),'fixture-correlation');},write=createScopedProductivityWrite({verify:async()=>true,csrf:()=>csrf,invalidate(){}},send);return createProductivityClient(()=>csrf,(url,init)=>(init.method==='GET'?send:write)(url,init),()=>csrf);});
 return {call,stored,actions};
}
test('a completion moves the one record forward once, however often it is retried',async t=>{
 const f=await fixture(t),today=istDate(Date.now()),due=endOf(today),tomorrow=istDate(Date.now()+86400000);
 const body={title:'Synthetic repeat',due,priority:'normal',category:null,repeat:'day/1//'};
 const {id}=(await f.call('POST','tasks',{body})).data;
 const key='fixture-complete',complete={match:1,key,body:{op:'complete'}};
 a.equal((await f.call('PATCH','tasks/'+id,complete)).status,200);
 a.notEqual((await f.call('PATCH','tasks/'+id,complete)).status,200,'same attempt again');
 a.notEqual((await f.call('PATCH','tasks/'+id,{match:1,body:{op:'complete'}})).status,200,'stale second click');
 const receipt=await f.call('POST','productivity/reconcile',{key,headers:{'X-PCC-Productivity-Operation':'PATCH:task:'+id}});
 a.deepEqual(receipt.data,{id,kind:'task',revision:2});
 const items=(await f.call('GET','tasks?limit=25')).data.items;
 a.deepEqual(items.map(x=>[x.status,x.due,x.repeat,x.revision]),[['open',endOf(tomorrow),'day/1///'+today,2]]);
 a.equal(f.stored().length,1);
 // An edit that does not mention repeat keeps it; null stops it and restores the old row shape.
 const edit={op:'edit',title:'Renamed',due:endOf(tomorrow),priority:'normal',category:null};
 a.equal((await f.call('PATCH','tasks/'+id,{match:2,body:edit})).status,200);
 a.equal(f.stored()[0].repeat,'day/1///'+today);
 a.equal((await f.call('PATCH','tasks/'+id,{match:3,body:{...edit,repeat:null}})).status,200);
 a.equal(Object.hasOwn(f.stored()[0],'repeat'),false);
});
test('the last occurrence completes for good and only a dated task can repeat',async t=>{
 const f=await fixture(t),today=istDate(Date.now()),base={title:'Synthetic',priority:'normal',category:null};
 const {id}=(await f.call('POST','tasks',{body:{...base,due:endOf(today),repeat:'day/1//'+today}})).data;
 a.equal((await f.call('PATCH','tasks/'+id,{match:1,body:{op:'complete'}})).status,200);
 const [row]=f.stored();a.equal(row.status,'complete');a.equal(Object.hasOwn(row,'repeat'),false);
 a.notEqual((await f.call('POST','tasks',{body:{...base,due:null,repeat:'day/1//'}})).status,201);
 a.notEqual((await f.call('POST','goals',{body:{...base,due:endOf(today),repeat:'day/1//'}})).status,201);
 a.equal(f.stored().length,1);
});
test('undoing a homepage tick puts a repeating task back exactly, or does nothing',async t=>{
 const f=await fixture(t),today=istDate(Date.now()),tomorrow=istDate(Date.now()+86400000),due=endOf(today);
 const {id}=(await f.call('POST','tasks',{body:{title:'Synthetic repeat',due,priority:'high',category:'Home',repeat:'day/1//'}})).data,row=f.stored()[0];
 const target={id,title:row.title,due,priority:'high',revision:1,repeat:row.repeat};
 a.equal(await f.actions.tick(target),'saved');a.deepEqual([f.stored()[0].due,f.stored()[0].status],[endOf(tomorrow),'open']);
 const ticked=f.actions.getSnapshot().last;a.equal(ticked.next,endOf(tomorrow));
 a.equal(await f.actions.undo(ticked.task),'saved');
 const {revision,updatedAt,...restored}=f.stored()[0],{revision:_r,updatedAt:_u,...before}=row;a.equal(revision,3);a.deepEqual(restored,before,'date, rule, category and priority are all as they were');
 // Changed elsewhere after the tick: the server refuses the undo, and the page says so.
 await f.actions.tick({...target,revision:3});const later=f.actions.getSnapshot().last.task;
 a.equal((await f.call('PATCH','tasks/'+id,{match:4,body:{op:'edit',title:'Renamed elsewhere',due:endOf(tomorrow),priority:'high',category:'Home'}})).status,200);
 a.equal(await f.actions.undo(later),'changed');a.deepEqual([f.stored()[0].revision,f.stored()[0].title],[5,'Renamed elsewhere']);
});
