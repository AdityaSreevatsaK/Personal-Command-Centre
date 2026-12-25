// Two people changing the same planner item, over the owner's real write and read path
// in SQLite. All data is synthetic.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {createOwnerPrimaryProductivity,parseOwnerPrimaryPolicy,ownerPrimaryCursorKey}=require('../.build/apps/api/src/core/owner-primary-productivity');
const {controllerLegacyClientPath}=require('../.build/packages/shared-core/controller-routes');
const {readNewer}=require('../.build/apps/web/src/modules/productivity/client');
const {createHomeProductivityClient}=require('../.build/apps/web/src/modules/productivity/quick-add');
const {createHomeTaskActions}=require('../.build/apps/web/src/modules/productivity/task-actions');
const {rebaseForm}=require('../.build/apps/web/src/modules/productivity/task-moves');
const owner='fixture-owner',recipient='fixture-recipient',origin='https://fixture.pages.dev',csrf='synthetic-csrf-012345678901234567890123456789';
const signal=new AbortController().signal,DUE='2027-01-05T18:29:59.999Z';
async function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['0001_auth.sql','0002_scope_preferences.sql','0003_mvp_read_storage.sql','0004_mvp_write_storage.sql'])db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot',n),'utf8'));
 const now=Date.now(),expiry=now+600000,authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true},session={...authority,sessionId:'fixture-session',csrf,issuedAtMs:expiry-28800000,expiresAtMs:expiry,revoked:false},principal=deriveOwnerPrincipal(session,authority,null,now);
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,authority.issuer,authority.subject,7,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token-hash',session.sessionId,owner,authority.issuer,authority.subject,7,session.issuedAtMs,expiry,'fixture-sealed-csrf',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,null,null,7,3,2,0,1,1);
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){db.exec('BEGIN IMMEDIATE');try{const out=list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const config={mode:'owner-read-only',origin,ownerId:owner,recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2},policy=parseOwnerPrimaryPolicy(JSON.stringify({...config,mode:'owner-primary-tasks-v1',cursorKeyHex:'12'.repeat(32)}),config);
 // Slightly in the past: the SQLite clock can trail Date.now by a few milliseconds.
 const clock=()=>Date.now()-50,context=()=>({principal,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:clock(),scopeExpiresAtMs:expiry});
 const handler=createOwnerPrimaryProductivity(D1,policy,await ownerPrimaryCursorKey(policy),async()=>context(),clock);
 const net={sent:0,lose:null};
 const transport=async(url,init)=>{
  const target=controllerLegacyClientPath(url,init.method),reconcile=target==='/api/v1/productivity/reconcile',write=init.method!=='GET'&&!reconcile,headers=new Headers(init.headers);
  if(write)net.sent++;
  if(write&&net.lose==='before')throw Error('network');
  if(init.method!=='GET')headers.set('Origin',origin);
  const reply=await (reconcile?handler.reconcile:write?handler.mutate:handler.read)(new Request(origin+target,{method:init.method,headers,...(init.body?{body:init.body}:{})}),context(),'fixture-correlation');
  if(write&&net.lose==='after')throw Error('network');return reply;
 };
 const feature={verifyFeature:async()=>true,invalidate(){},canAccess:()=>true,csrfFor:()=>csrf,subscribe:()=>()=>{}};
 const other=createHomeProductivityClient(feature,'other',()=>{},transport,()=>true),get=id=>other.get('task',id,signal);
 const task=async title=>get((await other.create('task',{title,due:DUE,priority:'normal',category:null})).id);
 return {db,net,other,get,task,mine:createHomeTaskActions(feature,'mine',transport)};
}
test('a change someone else got in front of is refused by the server, is named as a clash and can be made again at once',async t=>{
 const {net,other,get,task,mine}=await fixture(t),opened=await task('Sample');
 await other.change(opened,{op:'edit',title:'Changed elsewhere',due:DUE,priority:'high',category:null});
 net.sent=0;
 a.equal(await mine.tick(opened),'changed');a.equal(net.sent,1,'never sent twice');
 const newer=await readNewer(other,opened,signal);a.deepEqual([newer.title,newer.status,newer.revision],['Changed elsewhere','open',2]);
 a.deepEqual([mine.getSnapshot().phase,mine.getSnapshot().changed],['changed',1]);
 a.equal(await mine.tick(await get(opened.id)),'saved');
 const done=await get(opened.id);a.deepEqual([done.title,done.status,done.revision,net.sent],['Changed elsewhere','complete',3,2]);
 // Deleted elsewhere is a clash too, except for putting back what was deleted.
 const gone=await task('Deleted elsewhere');await other.remove(gone);net.sent=0;
 a.equal(await mine.tick(gone),'changed');a.equal(await readNewer(other,gone,signal),null);a.equal(net.sent,1);
 a.equal(await mine.send({...gone,revision:2},{op:'restore'}),'saved');
});
test('a lost answer stays unconfirmed and is only looked up, and a save turned away by an unsettled change is certain to have saved nothing',async t=>{
 const {db,net,other,get,task,mine}=await fixture(t);
 for(const lose of ['before','after']){
  const opened=await task('Lost '+lose);net.sent=0;net.lose=lose;
  a.equal(await mine.tick(opened),'unconfirmed');a.equal(await mine.tick(opened),'refused','blocked until it is checked');
  net.lose=null;a.equal(await mine.check(),lose==='after');a.equal(net.sent,1,'never sent twice');
  a.equal((await get(opened.id)).status,lose==='after'?'complete':'open');
 }
 // One unsettled change blocks every other, and neither a tick nor an add leaves anything behind.
 const opened=await task('Blocked'),rows=()=>['tx_attempt','tx_retention','tx_source','tx_receipt'].map(x=>db.prepare('SELECT COUNT(*) n FROM '+x).get().n);
 db.exec("UPDATE tx_attempt SET state='open' WHERE rowid=(SELECT MAX(rowid) FROM tx_attempt)");const before=rows();
 a.equal(await mine.tick(opened),'refused');await a.rejects(other.create('task',{title:'Blocked add',due:null,priority:'normal',category:null}),{reason:'blocked'});
 a.deepEqual(rows(),before);
});
test('typed changes are kept over a newer version, and fields left alone follow it',()=>{
 const opened={id:'x',kind:'task',title:'Sample',due:DUE,priority:'normal',category:null,status:'open',revision:1,milestones:[],repeat:'day/1///5'};
 const form={title:'Typed',due:DUE,priority:'normal',category:null,repeat:'day/1//'};
 a.deepEqual(rebaseForm(form,opened,{...opened,title:'Theirs',due:null,priority:'high',category:'Home',revision:2,repeat:undefined}),{title:'Typed',due:null,priority:'high',category:'Home'});
 a.deepEqual(rebaseForm({...form,repeat:'day/2//'},opened,{...opened,revision:2}),{...form,repeat:'day/2//'});
});
