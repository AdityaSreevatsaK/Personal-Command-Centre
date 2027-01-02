// A second trusted computer, through the real composed application and real SQL in memory.
// Every name, value and identity is invented.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createAssembledApplication}=require('../.build/apps/api/src/core/assembled-application');
const {createAuthStorage}=require('../.build/apps/api/src/auth/auth-storage'),{hashSecret,randomSecret}=require('../.build/apps/api/src/auth/oidc-flow');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {ownerPrimaryCursorKey}=require('../.build/apps/api/src/core/owner-primary-productivity');
const {decodeAccess,decodeAccessLink}=require('../.build/packages/shared-core/computer-access');
const {decodeScope}=require('../.build/apps/web/src/modules/workspace/application-scope');
const origin='https://fixture.pages.dev',issuer='https://issuer.invalid',HOUR=3600000;
const sql=name=>fs.readFileSync(path.join(__dirname,'../migrations',name),'utf8'),TABLE='optional/0017_remembered_browsers.sql';
const visit={'Sec-Fetch-Site':'none','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'};
// What a browser sends for the button on a page with no referrer.
const press={Origin:'null','Sec-Fetch-Site':'same-origin','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'};
async function fixture(t,{table=true,planner=false}={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const name of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql','optional/0012_wellness_records.sql',...(table?[TABLE]:[]),...(planner?['hosted-pilot/0003_mvp_read_storage.sql','hosted-pilot/0004_mvp_write_storage.sql']:[])])db.exec(sql(name));
 if(planner)db.prepare('INSERT INTO tx_authority VALUES(?,?,NULL,NULL,1,1,1,0,1,1)').run('fixture-owner','fixture-recipient');
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,1,1,1)').run('fixture-owner',issuer,'fixture-subject');
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,1,1,1,1,1)').run('fixture-owner','fixture-recipient');
 db.prepare('INSERT INTO app_preferences VALUES(?,?,?,1)').run('fixture-owner','dark','comfortable');
 // lose: the statement runs but its answer never arrives. fail: it does not run. hold: it waits.
 let lose=null,fail=null,hold=null,granted=true,ahead=0;
 const clock=()=>Date.now()-20+ahead,policy={mode:'owner-primary-tasks-v1',origin,ownerId:'fixture-owner',recipient:'fixture-recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,cursorKeyHex:'12'.repeat(32)};
 const port={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){if(hold&&list.some(s=>hold.sql.test(s.text))){const {reached,go}=hold;hold=null;reached();await go;}if(fail&&list.some(s=>fail.test(s.text)))throw Error('failed');db.exec('BEGIN IMMEDIATE');let out;try{out=list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)||/\bRETURNING\b/.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}if(lose&&list.some(s=>lose.test(s.text)))throw Error('lost');return out;}};
 const authKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const build=async policy=>createAssembledApplication({origin,db:port,clock,...(planner?{ownerPrimaryProductivity:{db:port,policy,cursorKey:await ownerPrimaryCursorKey(policy)}}:{}),authKey,allowPreferenceWrites:true,readPorts:{},privateRecords:{db:port,box:await createPrivateRecordBox('ab'.repeat(32))},
  oidc:{issuer,clientId:'fixture-client',authorizationEndpoint:issuer+'/authorize',redirectUri:origin+'/api/v1/auth/callback',owner:{ownerId:'fixture-owner',issuer,subject:'fixture-subject'}},
  verifier:{async exchangeVerified(x){const s=Math.floor(Date.now()/1000);return {iss:x.issuer,sub:'fixture-subject',aud:x.clientId,nonce:x.nonce,iat:s-2000,exp:s+300};}},
  scopeAuthority:{async resolve(p,epoch){return granted&&{ownerId:p.ownerId,sessionId:p.sessionId,authorityEpoch:epoch,recipientScope:'fixture-recipient',recoveryEpoch:1,configRevision:1,expiresAtMs:p.expiresAtMs,displayName:'Sample Owner'};}},
  assets:async()=>new Response('app',{headers:{'Content-Type':'text/html'}})});
 let app=await build(policy);
 // One browser: it keeps cookies as a real one would.
 const browser=(jar=new Map())=>{
  const self={jar,copy:()=>browser(new Map(jar)),forgetSession(){jar.delete('__Host-pcc-session');return self;},
   async send(p,method='GET',headers={},body,keep=true){
    const r=await app.fetch(new Request(origin+p,{method,headers:{Cookie:[...jar].map(x=>x.join('=')).join('; '),...headers},...(body===undefined?{}:{body})}));
    if(keep)for(const line of r.headers.getSetCookie()){a.match(line,/^__Host-[a-z-]+=[^;]*; Path=\/; (?:Secure; HttpOnly|HttpOnly; Secure); SameSite=Lax; Max-Age=\d+$/);const [,name,value,age]=/^([^=]+)=([^;]*);.*Max-Age=(\d+)$/.exec(line);if(age==='0')jar.delete(name);else jar.set(name,value);}
    return r;},
   visit:(p='/',keep=true)=>self.send(p,'GET',visit,undefined,keep),
   async me(){const r=await self.send('/api/v1/me');return r.status===200?(await r.json()).data:null;},
   async write(p,body,method='POST',more={}){const me=await self.me();return self.send(p,method,{Origin:origin,'X-CSRF-Token':me?.csrf??'x'.repeat(64),...(body===undefined?{}:{'Content-Type':'application/json'}),...more},body===undefined?undefined:JSON.stringify(body));},
   // The planner answers a save with 200, 201, or the code of its refusal.
   async save(id,body,revision,key='k'+Math.random().toString(36).slice(2)){const r=await self.write('/api/v1/tasks'+(id?'/'+id:''),body,id?'PATCH':'POST',{'Idempotency-Key':key,...(id?{'If-Match':'"'+revision+'"'}:{})}),reply=await r.json();return {status:r.status,code:reply.error?.code,data:reply.data};},
   async writable(){return (await (await self.send('/api/v1/productivity/write-status')).json()).data?.writable;},
   wellness:body=>self.write('/api/v1/health/wellness',body,'PUT',{'Idempotency-Key':'k'+Math.random().toString(36).slice(2)}),
   async signIn(){const start=await self.send('/api/v1/auth/start','POST',{Origin:origin});if(start.status!==303)return start;const state=new URL(start.headers.get('Location')).searchParams.get('state');return self.send('/api/v1/auth/callback?state='+state+'&code=fixture','GET',{...visit,'Sec-Fetch-Site':'cross-site'});},
   async list(){return decodeAccess((await (await self.send('/api/v1/access')).json()).data);},
   async link(name='Sample Person'){const r=await self.write('/api/v1/access/create',{name});a.equal(r.status,200);return decodeAccessLink((await r.json()).data,origin).link.slice(origin.length);},
   async open(link){const r=await self.visit(link);a.equal(r.status,303);a.equal(r.headers.get('Location'),'/join');return self.visit('/join');},
   press:(keep=true)=>self.send('/join','POST',press,undefined,keep),
   async setUp(link){await self.open(link);const r=await self.press();a.equal(r.status,303);const first=await self.visit('/');a.equal(first.status,303);a.equal(first.headers.get('Location'),'/');return self;}};
  return self;};
 const row=()=>db.prepare('SELECT * FROM auth_remembered_browser ORDER BY created_at DESC,rowid DESC').get();
 // Moves the last rotation out of the minute in which sibling tabs share it.
 const settle=()=>db.exec('UPDATE auth_remembered_browser SET rotated_at=rotated_at-61000,expires_at=expires_at-61000 WHERE rotated_at IS NOT NULL');
 // An owner session of a given age, issued by the real storage.
 const aged=async ms=>{const now=Date.now()-ms,token=randomSecret(),who={ownerId:'fixture-owner',issuer,subject:'fixture-subject',authorityEpoch:1};a.ok(await createAuthStorage(port,authKey).session.create(await hashSecret(token),{...who,sessionId:randomSecret(),issuedAtMs:now,expiresAtMs:now+8*HOUR,csrf:randomSecret(),revoked:false},{...who,active:true},now,5));return browser(new Map([['__Host-pcc-session',token]]));};
 // As the owner would: the database and the deployed configuration move on together.
 const raise=async epoch=>{db.exec(`UPDATE auth_owner_authority SET epoch=${epoch};UPDATE app_owner_scope SET authority_epoch=${epoch};UPDATE tx_authority SET authority_epoch=${epoch}`);app=await build({...policy,authorityEpoch:epoch});};
 return {db,aged,browser,row,settle,raise,grant:x=>granted=x,lose:x=>lose=x,fail:x=>fail=x,behind:ms=>ahead=ms,
  // Stops the next batch that holds this statement, until it is let go.
  hold(sql){let reached,go;const stopped=new Promise(r=>reached=r),wait=new Promise(r=>go=r);hold={sql,reached,go:wait};return {stopped,go};},
  attempts:()=>db.prepare('SELECT state,execution_used AS used FROM tx_attempt ORDER BY rowid').all().map(x=>x.state+x.used),
  planner:()=>['tx_source','tx_receipt','tx_event','tx_outbox','tx_authority'].map(name=>JSON.stringify(db.prepare('SELECT * FROM '+name).all())).join('\n'),sessions:()=>db.prepare("SELECT count(*) n FROM auth_session WHERE revoked=0 AND session_id GLOB 'rb_*'").get().n};
}
const remembered=b=>b.jar.get('__Host-pcc-remembered');
test('a link sets up one computer, which can save a Wellness day until it is cancelled',async t=>{
 const f=await fixture(t),owner=f.browser(),link=(await owner.signIn(),await owner.link()),token=link.slice(-64);
 a.doesNotMatch(JSON.stringify(f.row()),new RegExp(token+'|Sample Person'),'the database holds neither the link nor the name');
 const other=f.browser(),page=await other.open(link),html=await page.text();
 a.equal(page.status,200);a.match(html,/Set up this computer<\/button>/);a.doesNotMatch(html,new RegExp(token.slice(0,16)+'|<script|Sample'));
 a.equal(page.headers.get('Referrer-Policy'),'no-referrer');a.equal(page.headers.get('Cache-Control'),'private, no-store');
 a.equal((await other.press()).headers.get('Location'),'/');
 a.equal((await other.visit('/wellness')).headers.get('Location'),'/wellness','the page asked for');a.equal(await (await other.visit('/wellness')).text(),'app');
 const me=await other.me();a.equal(me.displayName,'Sample Person');a.equal(me.remembered,true);a.equal(decodeScope({ok:true,data:me},me,Date.now()).remembered,true);
 const own=await owner.me();a.equal(own.displayName,'Sample Owner');a.equal(Object.hasOwn(own,'remembered'),false,'tabs open during a release reject new fields');
 a.equal((await other.wellness({command:'save-profile',profileId:null,slot:1,name:'Synthetic One',expected:0})).status,200);const profileId=(await (await other.send('/api/v1/health/wellness')).json()).data.profiles[0].id,day=(steps,expected)=>other.wellness({command:'save-day',profileId,day:{date:'2026-01-30',weightG:null,steps},expected});
 a.equal((await day(4321,0)).status,200);
 const [entry]=(await owner.list()).computers;a.equal(entry.state,'active');a.equal(entry.name,'Sample Person');
 a.equal((await owner.write('/api/v1/access/cancel',{id:entry.id})).status,200);a.equal(f.sessions(),0);
 a.equal((await day(5000,1)).status,401);a.equal(f.db.prepare("SELECT revision FROM wellness_record WHERE kind='health-day'").get().revision,1);
 const ended=await other.visit('/');a.equal(ended.status,403);a.match(await ended.text(),/needs a new link/);a.equal(remembered(other),undefined);
 a.match(await (await other.visit('/')).text(),/auth\/start/,'then the ordinary sign-in page');
 a.equal((await owner.list()).computers[0].reason,'owner');a.ok(await owner.me(),'the owner stays signed in');
});
test('opening a link changes nothing, it works once, and an expired or altered one does not work',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();const link=await owner.link(),before=JSON.stringify(f.row());
 const one=f.browser(),two=f.browser();for(let i=0;i<3;i++){await one.open(link);await two.open(link);}a.equal(JSON.stringify(f.row()),before);
 // Only the page's own button counts, whatever else is sent.
 for(const headers of [{},{...press,Origin:origin,'Sec-Fetch-Site':'cross-site'},{...press,'Sec-Fetch-Site':'same-site'},{...press,'Sec-Fetch-Mode':'cors'},{Origin:origin},{...press,Origin:'https://foreign.invalid'}])a.equal((await one.send('/join','POST',headers)).status,403);
 a.equal((await one.send('/join','POST',press,'k=1')).status,403);a.equal((await one.send('/join?k='+'0'.repeat(64),'POST',press)).status,403);a.equal((await one.send('/join','PUT',press)).status,405);
 a.equal(JSON.stringify(f.row()),before);
 const both=await Promise.all([one.press(),two.press()]);a.deepEqual(both.map(r=>r.status).sort(),[303,410]);
 a.equal(f.db.prepare('SELECT count(*) n FROM auth_remembered_browser WHERE secret_hash IS NOT NULL').get().n,1);
 const late=await owner.link('Other Person');f.db.prepare('UPDATE auth_remembered_browser SET created_at=created_at-?,link_expires_at=link_expires_at-? WHERE link_hash IS NOT NULL').run(HOUR,HOUR);
 const three=f.browser();await three.open(late);a.equal((await three.press()).status,410);a.equal(remembered(three),undefined);a.equal((await owner.list()).computers.find(c=>c.name==='Other Person').reason,'unused');
 for(const bad of ['/join?k=short','/join?k='+'0'.repeat(64)+'&x=1','/join?x=1']){const b=f.browser();a.match(await (await b.open(bad)).text(),/Open your link again/);a.equal((await b.press()).status,400);}
});
test('a second press in the same browser, or a lost answer, still ends with that computer set up once',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();const b=f.browser();await b.open(await owner.link());
 f.lose(/secret_hash=\?,rotated_at/);const lost=await b.press();a.equal(lost.status,503);a.match(await lost.text(),/Try again<\/button>/);f.lose(null);
 a.equal((await b.press(false)).status,303);a.equal((await b.press()).status,303);
 a.equal((await b.visit('/')).status,303);a.ok(await b.me());a.equal((await owner.list()).computers.length,1);
});
test('a computer that is already signed in does not use the link',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();const link=await owner.link(),before=JSON.stringify(f.row());
 a.match(await (await owner.open(link)).text(),/already signed in/);await owner.visit(link);a.match(await (await owner.press()).text(),/already signed in/);a.equal(JSON.stringify(f.row()),before);
 const b=await f.browser().setUp(link),second=await owner.link('Second');b.forgetSession();a.match(await (await b.open(second)).text(),/already signed in/);
});
test('tabs opened together share one renewal, a lost answer is forgiven, and an old secret ends the access',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();const b=await f.browser().setUp(await owner.link());f.settle();
 const first=remembered(b),tabs=[b.copy(),b.copy(),b.copy()].map(x=>x.forgetSession()),renewed=x=>remembered(x)!==first;
 a.deepEqual((await Promise.all(tabs.map(x=>x.visit('/planner')))).map(r=>r.status),[303,303,303]);
 // Any one of them may be the first.
 tabs.sort((x,y)=>renewed(y)-renewed(x));a.deepEqual(tabs.map(renewed),[true,false,false]);for(const tab of tabs)a.ok(await tab.me());
 // The answer that carried the new secret never arrived: the replaced one still works later.
 const waiting=tabs[1].forgetSession();f.settle();a.equal((await waiting.visit('/')).status,303);a.notEqual(remembered(waiting),first);a.ok(await waiting.me());
 a.equal((await owner.list()).computers[0].state,'active');
 // A copy that missed those renewals gives itself away, and both sides lose access.
 const copy=tabs[0].forgetSession();f.settle();const caught=await copy.visit('/');a.equal(caught.status,403);
 a.equal(f.sessions(),0);a.equal(await waiting.me(),null);a.equal((await owner.list()).computers[0].reason,'copied');a.ok(await owner.me());
});
test('API calls and files never renew, and a refused live session does not loop',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();const b=await f.browser().setUp(await owner.link()),before=JSON.stringify(f.row()),live=f.sessions(),kept=b.jar.get('__Host-pcc-session');b.forgetSession();
 for(const [p,headers] of [['/api/v1/me',{}],['/api/v1/me',visit],['/assets/main.js',visit],['/',{}],['/?x=1',visit]])a.notEqual((await b.send(p,'GET',headers)).status,303,p);
 a.equal(JSON.stringify(f.row()),before);a.equal(f.sessions(),live);
 // The session is live but its scope is refused: renewing would send the browser round and round.
 b.jar.set('__Host-pcc-session',kept);f.grant(false);const stuck=await b.visit('/');a.equal(stuck.status,200);a.match(await stuck.text(),/auth\/start/);a.equal(f.sessions(),live);f.grant(true);
 // Eight sessions at most: a loop could never fill the table, and the owner has a limit of their own.
 for(let i=0;i<12;i++){f.settle();await b.forgetSession().visit('/');}a.equal(f.sessions(),8);
 for(let i=0;i<4;i++)a.equal((await f.browser().signIn()).headers.get('Location'),'/');a.equal((await f.browser().signIn()).status,503,'the owner still has exactly five');
});
test('a remembered computer cannot see or manage access, and creating a link needs a recent sign-in',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();const b=await f.browser().setUp(await owner.link()),{id}=(await owner.list()).computers[0];
 a.equal((await b.send('/api/v1/access')).status,403);a.equal((await b.write('/api/v1/access/create',{name:'Another'})).status,403);a.equal((await b.write('/api/v1/access/cancel',{id})).status,403);a.ok(await b.me());
 a.equal((await f.browser().send('/api/v1/access')).status,401);
 a.equal((await owner.send('/api/v1/access/create','POST',{Origin:origin,'Content-Type':'application/json'},'{"name":"Another"}')).status,401,'no CSRF value');
 for(const body of [{},{name:''},{name:'<b>'},{name:'Fine',more:1},{name:'x'.repeat(600)}])a.equal((await owner.write('/api/v1/access/create',body)).status,400);
 for(const body of [{},{id:'nope'}])a.equal((await owner.write('/api/v1/access/cancel',body)).status,400);a.equal((await owner.write('/api/v1/access/cancel',{id:'0'.repeat(32)})).status,404);
 for(let i=0;i<4;i++)await owner.link('Person '+'abcd'[i]);a.equal((await owner.write('/api/v1/access/create',{name:'Sixth'})).status,409);
 const old=await f.aged(16*60000);
 a.equal((await old.list()).recent,false);const refused=await old.write('/api/v1/access/create',{name:'Late'});a.equal(refused.status,403);a.equal((await refused.json()).error.code,'STEP_UP_REQUIRED');
 a.equal((await old.write('/api/v1/access/cancel',{id})).status,200,'cancelling never waits');
});
test('dismissing removes an ended computer for good, and never one that can still be used',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();
 const dismiss=(id,who=owner)=>who.write('/api/v1/access/dismiss',{id}).then(r=>r.status),names=async()=>(await owner.list()).computers.map(c=>c.name).sort();
 const other=await f.browser().setUp(await owner.link('Other')),otherId=f.row().id,b=await f.browser().setUp(await owner.link('Own')),{id}=f.row(),link=await owner.link('Waiting'),waiting=f.row().id;
 // In use or waiting: refused, with nothing changed. A remembered computer may not dismiss at all.
 const before=JSON.stringify(f.db.prepare('SELECT * FROM auth_remembered_browser').all());
 a.deepEqual([await dismiss(id),await dismiss(waiting),await dismiss(id,b),await dismiss('nope')],[409,409,403,400]);
 a.equal(JSON.stringify(f.db.prepare('SELECT * FROM auth_remembered_browser').all()),before);a.ok(await b.me());
 // Its access ran out by time while a session it opened is still live.
 f.db.prepare('UPDATE auth_remembered_browser SET rotated_at=?,expires_at=? WHERE id=?').run(Date.now()-HOUR,Date.now()-1000,id);
 const copy=b.copy();a.ok(await b.me());a.equal((await owner.list()).computers.find(c=>c.id===id).reason,'expired');
 // The answer is lost, and the same press is sent again.
 f.lose(/DELETE FROM auth_remembered_browser AS b/);a.equal(await dismiss(id),503);f.lose(null);a.equal(await dismiss(id),200);
 a.deepEqual(await names(),['Other','Waiting']);a.equal(await b.me(),null);a.equal((await copy.forgetSession().visit('/')).status,403);
 // A link that ran out, and access that was cancelled.
 f.db.prepare('UPDATE auth_remembered_browser SET created_at=created_at-?,link_expires_at=link_expires_at-? WHERE id=?').run(HOUR,HOUR,waiting);a.equal(await dismiss(waiting),200);
 const late=f.browser();await late.open(link);a.equal((await late.press()).status,410);
 a.deepEqual(await names(),['Other']);a.ok(await other.me(),'another computer is untouched');a.equal(f.sessions(),1);
 await owner.write('/api/v1/access/cancel',{id:otherId});a.equal(await dismiss(otherId),200);a.deepEqual(await names(),[]);a.equal(await other.me(),null);a.ok(await owner.me());
});
test('a name lookup without an answer is no answer, and a name that cannot be opened is only left out',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();const b=await f.browser().setUp(await owner.link()),named=await b.me();
 // A 200 without the name would read as another session, and the page would close with unsaved text.
 f.fail(/SELECT id,epoch,sealed_name/);const lost=await b.send('/api/v1/me');a.equal(lost.status,500);a.equal(Object.hasOwn(await lost.json(),'data'),false);
 a.equal((await owner.me()).displayName,'Sample Owner');f.fail(null);a.deepEqual(await b.me(),named);
 f.db.exec("UPDATE auth_remembered_browser SET sealed_name='"+'ab'.repeat(60)+"'");const {displayName,...rest}=named;a.equal(displayName,'Sample Person');a.deepEqual(await b.me(),rest);
});
test('signing out of a remembered computer ends its access and stays signed out',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();const b=await f.browser().setUp(await owner.link()),copy=b.copy();
 a.equal((await b.send('/api/v1/auth/logout','POST',{Origin:origin,'X-CSRF-Token':'x'.repeat(64)})).status,403);a.ok(await b.me());
 a.equal((await b.write('/api/v1/auth/logout')).status,204);a.equal(b.jar.size,0);a.match(await (await b.visit('/')).text(),/auth\/start/);
 a.equal(await copy.me(),null);a.equal((await copy.forgetSession().visit('/')).status,403);a.equal((await owner.list()).computers[0].reason,'signed-out');
 // The owner signing out on a remembered computer must not leave it signed in either.
 const mixed=await f.browser().setUp(await owner.link());mixed.forgetSession();await mixed.signIn();a.equal((await mixed.me()).remembered,undefined);
 a.equal((await mixed.write('/api/v1/auth/logout')).status,204);a.match(await (await mixed.visit('/')).text(),/auth\/start/);
 a.equal((await owner.write('/api/v1/auth/logout')).status,204);a.equal(owner.jar.size,0);
});
test('a remembered computer that signs out cannot end the access of another one',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();const other=await f.browser().setUp(await owner.link('Other')),{id}=f.row(),b=await f.browser().setUp(await owner.link('Own'));
 b.jar.set('__Host-pcc-remembered',id+'.'+'0'.repeat(64));a.equal((await b.write('/api/v1/auth/logout')).status,204);a.equal(b.jar.size,0);
 a.deepEqual((await owner.list()).computers.map(c=>[c.name,c.reason]).sort(),[['Other',null],['Own','signed-out']]);a.ok(await other.me());a.equal((await other.forgetSession().visit('/')).status,303);
});
test('with the table missing or damaged the owner signs in and out as before, and nothing can be set up',async t=>{
 const f=await fixture(t,{table:false}),owner=f.browser(),cookie='0'.repeat(32)+'.'+'0'.repeat(64);
 const check=async()=>{
  owner.jar.set('__Host-pcc-remembered',cookie);a.match(await (await owner.visit('/')).text(),/auth\/start/);
  a.equal((await owner.signIn()).headers.get('Location'),'/');a.equal((await owner.me()).displayName,'Sample Owner');a.equal(await (await owner.visit('/')).text(),'app');
  const b=f.browser();await b.open('/join?k='+'0'.repeat(64));a.equal((await b.press()).status,503);
 };
 await check();a.deepEqual(await owner.list(),{available:false});a.equal((await owner.write('/api/v1/access/create',{name:'Early'})).status,503);a.equal((await owner.write('/api/v1/auth/logout')).status,204);
 f.db.exec('CREATE TABLE auth_remembered_browser(id TEXT)');await check();a.equal((await owner.send('/api/v1/access')).status,503);
 // A damaged table may still hold this computer's access, so sign-out cannot be confirmed here. Elsewhere it is unaffected.
 a.equal((await owner.write('/api/v1/auth/logout')).status,503);owner.jar.delete('__Host-pcc-remembered');a.equal((await owner.write('/api/v1/auth/logout')).status,204);a.equal(owner.jar.size,0);
});
test('raising the authority epoch ends every remembered computer',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();const b=await f.browser().setUp(await owner.link());
 f.db.exec('UPDATE auth_owner_authority SET reconciled=0');a.match(await (await b.visit('/')).text(),/auth\/start/,'a pause is not an end');a.ok(remembered(b));
 f.db.exec('UPDATE auth_owner_authority SET reconciled=1,epoch=2');f.db.exec('UPDATE app_owner_scope SET authority_epoch=2');
 a.equal(await b.me(),null);a.equal((await b.visit('/')).status,403);
});
test('a sign-out that cannot end the access says so, changes nothing and works the next time',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();const b=await f.browser().setUp(await owner.link()),mixed=b.copy().forgetSession();
 f.settle();mixed.jar.delete('__Host-pcc-remembered');await mixed.signIn();mixed.jar.set('__Host-pcc-remembered',remembered(b));
 f.fail(/SET cancelled_at/);
 for(const person of [b,mixed]){const jar=[...person.jar];a.equal((await person.write('/api/v1/auth/logout')).status,503);a.deepEqual([...person.jar],jar);a.ok(await person.me());}
 a.equal((await owner.list()).computers[0].state,'active');
 f.fail(null);a.equal((await mixed.write('/api/v1/auth/logout')).status,204);a.equal(mixed.jar.size,0);
 a.equal((await owner.list()).computers[0].reason,'signed-out');a.equal(await b.me(),null);a.equal((await b.visit('/')).status,403);
});
test('a renewed session works at once while the database clock is behind, and a request overtaken by renewals is not theft',async t=>{
 const f=await fixture(t),owner=f.browser();await owner.signIn();const b=await f.browser().setUp(await owner.link()),late=b.copy().forgetSession();f.settle();
 f.behind(700);const live=f.sessions();
 a.equal((await b.forgetSession().visit('/')).status,303);a.ok(await b.me());a.equal(await (await b.visit('/')).text(),'app');a.equal(f.sessions(),live+1);
 // Two renewals within the minute, then a request that still carries the first secret.
 a.equal((await b.forgetSession().visit('/')).status,303);
 const early=await late.visit('/');a.equal(early.status,429);a.match(await early.text(),/try again.*href="\/">Try again/s,'it opens nothing');a.ok(remembered(late));
 a.equal((await owner.list()).computers[0].state,'active');a.ok(await b.me());
 f.settle();a.equal((await late.visit('/')).status,403);a.equal((await owner.list()).computers[0].reason,'copied');a.equal(await b.me(),null);
});
test('cancelling during a planner save leaves no effect or its one result, and never blocks the next save',async t=>{
 const f=await fixture(t,{planner:true}),owner=f.browser();await owner.signIn();
 const cancel=async()=>{for(const c of (await owner.list()).computers)if(c.state==='active')a.equal((await owner.write('/api/v1/access/cancel',{id:c.id})).status,200);a.equal(f.sessions(),0);};
 const body={title:'Synthetic task',due:null,priority:'normal',category:null},{id}=(await owner.save(null,body)).data;
 // Admitted, and stopped just before the batch that would write it. The owner's next save settles it.
 let b=await f.browser().setUp(await owner.link()),stop=f.hold(/execution_used=1 WHERE/),saving=b.save(id,{op:'complete'},1);await stop.stopped;
 a.deepEqual(f.attempts(),['committed1','open0']);await cancel();
 a.equal(await owner.writable(),true);a.equal((await owner.save(id,{op:'complete'},1)).status,200);const before=f.planner();
 stop.go();a.notEqual((await saving).status,200);a.equal(f.planner(),before,'the late batch writes nothing');a.deepEqual(f.attempts(),['committed1','committed1']);
 // Written, and stopped before its attempt was closed.
 b=await f.browser().setUp(await owner.link());stop=f.hold(/SET state='committed'/);saving=b.save(id,{op:'reopen'},2);await stop.stopped;
 await cancel();const written=f.planner();stop.go();a.notEqual((await saving).status,200);a.equal(f.planner(),written);a.equal(f.attempts().at(-1),'open1');
 a.equal(await owner.writable(),true);a.equal((await owner.save(id,{op:'complete'},3)).status,200,'the one result was kept');a.deepEqual(f.attempts(),Array(4).fill('committed1'));
});
test('with planner encryption on, a remembered computer reads and saves items until it is cancelled',async t=>{
 const f=await fixture(t,{planner:true}),owner=f.browser();await owner.signIn();f.db.exec(sql('optional/0019_task_sealing.sql'));const b=await f.browser().setUp(await owner.link());
 const body={title:'zebra one',due:null,priority:'normal',category:null},titles=async who=>{const r=await who.send('/api/v1/tasks?limit=25');return r.status===200?(await r.json()).data.items.map(x=>x.title):r.status;};
 const made=await b.save(null,body),{id}=made.data;a.equal(made.status,201);a.equal((await b.save(id,{op:'edit',...body,title:'zebra two'},1)).status,200);
 a.deepEqual([await titles(b),await titles(owner)],[['zebra two'],['zebra two']]);a.doesNotMatch(f.planner(),/zebra/);a.match(f.planner(),/sealedBy/);
 // Converting what is stored is for the owner only: refused before anything is read, for a dry run, a check and a change.
 const stored=f.planner();for(const [method,part] of [['GET','items'],['GET','check'],['POST','items'],['POST','digests']]){const p='/api/v1/productivity/sealing?part='+part,ask=who=>method==='GET'?who.send(p):who.write(p);a.equal((await ask(b)).status,403);a.notEqual((await ask(owner)).status,403);}
 a.equal(f.planner(),stored);
 // Cancelled between the admission of a save and its write.
 const stop=f.hold(/execution_used=1 WHERE/),saving=b.save(id,{op:'complete'},2);await stop.stopped;a.equal((await owner.write('/api/v1/access/cancel',{id:f.row().id})).status,200);
 const before=f.planner();stop.go();a.notEqual((await saving).status,200);
 a.equal(await titles(b),401);a.equal((await b.save(id,{op:'complete'},2)).status,401);a.equal((await b.write('/api/v1/productivity/sealing?part=items')).status,401);a.equal(f.planner(),before);
 a.deepEqual(await titles(owner),['zebra two']);a.equal((await owner.save(id,{op:'complete'},2)).status,200);
});
test('a save cut off by raising the authority epoch writes nothing and does not block the next one',async t=>{
 const f=await fixture(t,{planner:true}),owner=f.browser();await owner.signIn();const b=await f.browser().setUp(await owner.link());
 const body={title:'Synthetic task',due:null,priority:'normal',category:null},{id}=(await owner.save(null,body)).data;
 const stop=f.hold(/execution_used=1 WHERE/),saving=b.save(id,{op:'complete'},1);await stop.stopped;
 await f.raise(2);const before=f.planner();
 // The epoch alone stops the late batch: its session is neither revoked nor expired.
 stop.go();a.notEqual((await saving).status,200);a.equal(f.planner(),before);a.deepEqual(f.attempts(),['committed1','open0']);a.equal(f.sessions(),1);
 await owner.forgetSession().signIn();a.equal(await owner.writable(),true);
 a.equal((await owner.save(id,{op:'complete'},1)).status,200);a.deepEqual(f.attempts(),['committed1','committed1']);
});
test('of two planner edits of one version the later is refused as a clash and leaves nothing open',async t=>{
 const f=await fixture(t,{planner:true}),owner=f.browser();await owner.signIn();const b=await f.browser().setUp(await owner.link());
 const body={title:'Synthetic task',due:null,priority:'normal',category:null},{id}=(await owner.save(null,body)).data;
 // Both have passed the first checks when the other edit is saved.
 const stop=f.hold(/INSERT INTO tx_attempt/),late=b.save(id,{op:'edit',...body,title:'Later'},1);await stop.stopped;
 a.equal((await owner.save(id,{op:'edit',...body,title:'First'},1,'first')).status,200);const saved=f.planner();
 stop.go();const refused=await late;a.deepEqual([refused.status,refused.code],[412,'PRECONDITION_FAILED']);
 a.deepEqual(f.attempts(),['committed1','committed1']);a.equal(f.planner(),saved);a.equal(await b.writable(),true);
 const stale=await b.save(id,{op:'complete'},1);a.deepEqual([stale.status,stale.code],[412,'PRECONDITION_FAILED']);
 // The same request again is not a clash: its own save is what moved the version on.
 a.equal((await owner.save(id,{op:'edit',...body,title:'First'},1,'first')).status,503);
 a.equal((await b.save(id,{op:'complete'},2)).status,200);
});
