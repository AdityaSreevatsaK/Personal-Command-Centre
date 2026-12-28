const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createAuthStorage}=require('../.build/apps/api/src/auth/auth-storage');
const {createAuthHttp}=require('../.build/apps/api/src/auth/auth-http');
const {hashSecret,randomSecret,LOGIN_TTL_MS}=require('../.build/apps/api/src/auth/oidc-flow');
const origin='https://app.invalid',issuer='https://issuer.invalid',owner='fixture-owner',subject='fixture-subject';
const config={origin,oidc:{issuer,clientId:'fixture-client',authorizationEndpoint:issuer+'/authorize',redirectUri:origin+'/callback',owner:{ownerId:owner,issuer,subject}}};
const start='/api/v1/auth/start',status='/api/v1/auth/session',logout='/api/v1/auth/logout',sc='__Host-pcc-session',lc='__Host-pcc-login';
const firstCookie=(response,name)=>{const h=response.headers.getSetCookie().find(v=>v.startsWith(name+'='));a.ok(h);a.match(h,/Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=/);a.doesNotMatch(h,/Domain=/i);return h.split(';')[0];};
async function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-auth-')),file=path.join(dir,'db.sqlite');let db=new DatabaseSync(file);t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true});});
 db.exec(fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures/security-auth.sql'),'utf8'));db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,issuer,subject,1,1,1);
 let before=()=>{},calls=0,claims={};const port={prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){before(stmts);db.exec('BEGIN IMMEDIATE');try{const results=stmts.map(({sql,args})=>{const q=db.prepare(sql);return /^SELECT/.test(sql)||/ RETURNING /.test(sql)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}}});db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const storage=createAuthStorage(port,key),verifier={async exchangeVerified(x){calls++;return {iss:x.issuer,sub:subject,aud:x.clientId,nonce:x.nonce,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+300,...claims}}};
 const http=()=>createAuthHttp(config,{...storage,verifier},Date.now);let api=http();
 const req=(p,method='GET',headers={})=>new Request(origin+p,{method,headers});
 const post=(p,h={})=>req(p,'POST',{Origin:origin,...h});
 const begin=async()=>{const r=await api.handle(post(start));a.equal(r.status,303);a.equal(r.headers.get('cache-control'),'no-store');const u=new URL(r.headers.get('location')),browser=firstCookie(r,lc);a.equal(u.origin,issuer);return {browser,callback:'/callback?state='+u.searchParams.get('state')+'&code=fixture-code',url:u};};
 const finish=x=>api.handle(req(x.callback,'GET',{Cookie:x.browser}));
 const login=async()=>{const x=await begin(),r=await finish(x);a.equal(r.status,303);a.equal(r.headers.get('location'),'/');a.equal(await r.text(),'');const session=firstCookie(r,sc);const s=await api.handle(req(status,'GET',{Cookie:session}));a.equal(s.status,200);return {session,...await s.json()};};
 return {get db(){return db},storage,port,key,verifier,req,post,begin,finish,login,handle:r=>api.handle(r),resolve:r=>api.resolve(r),reopen(){db.close();db=new DatabaseSync(file);api=http();},hook:f=>before=f,claims:x=>claims=x,calls:()=>calls};
}
test('actual SQL-backed HTTP login survives restart; encrypted challenges, hashed session, CSRF logout',async t=>{
 const f=await fixture(t),x=await f.begin(),pending=f.db.prepare('SELECT * FROM auth_login').get();a.equal(pending.state_hash,await hashSecret(x.url.searchParams.get('state')));a.ok(!JSON.stringify(pending).includes(x.url.searchParams.get('nonce')));a.ok(!JSON.stringify(pending).includes(x.browser.split('=')[1]));f.reopen();
 const r=await f.finish(x);a.equal(r.status,303);const session=firstCookie(r,sc),token=session.split('=')[1];a.equal(r.headers.get('location'),'/');a.equal(await r.text(),'');a.equal(f.db.prepare('SELECT count(*) n FROM auth_login').get().n,0);a.equal((await f.finish(x)).status,403);a.equal(f.calls(),1);
 f.reopen();const s=await f.handle(f.req(status,'GET',{Cookie:session}));a.equal(s.status,200);const data=await s.json();a.deepEqual(Object.keys(data),['authenticated','csrf','expiresAtMs']);const stored=f.db.prepare('SELECT * FROM auth_session').get();a.equal(stored.token_hash,await hashSecret(token));a.ok(!JSON.stringify(stored).includes(token));a.ok(!JSON.stringify(stored).includes(data.csrf));
 a.equal((await f.resolve(f.post('/api/v1/tasks',{Cookie:session,'X-CSRF-Token':data.csrf}))).principal.kind,'owner');a.equal(await f.resolve(f.post('/api/v1/tasks',{Cookie:session})),null);a.equal((await f.handle(f.post(logout,{Cookie:session,'X-CSRF-Token':'wrong'}))).status,403);
 a.equal((await f.handle(f.post(logout,{Cookie:session,'X-CSRF-Token':data.csrf}))).status,204);f.reopen();a.equal((await f.handle(f.req(status,'GET',{Cookie:session}))).status,401);a.equal(f.db.prepare('SELECT revoked FROM auth_session').get().revoked,1);
});
test('wrong origin, duplicate cookies/parameters, wrong browser binding and provider absent fail closed',async t=>{
 const f=await fixture(t);a.equal((await f.handle(f.req(start,'POST'))).status,403);a.equal((await f.handle(f.post(start,{Origin:'https://foreign.invalid'}))).status,403);a.equal((await f.handle(f.post(start,{'Sec-Fetch-Site':'same-site'}))).status,403);
 const x=await f.begin();a.equal((await f.finish({...x,browser:lc+'='+randomSecret()})).status,403);a.equal((await f.finish({...x,callback:x.callback+'&state=other'})).status,403);a.equal((await f.finish({...x,browser:x.browser+'; '+x.browser})).status,403);a.equal(f.calls(),0);
 f.claims({sub:'foreign-subject'});a.equal((await f.finish(x)).status,403);a.equal((await f.finish(x)).status,403);a.equal(f.calls(),1);a.equal(f.db.prepare('SELECT count(*) n FROM auth_session').get().n,0);
 const closed=createAuthHttp(config,{...f.storage,verifier:null},Date.now);a.equal((await closed.handle(f.post(start))).status,503);a.equal((await closed.handle(f.req(status))).status,401);a.equal(await closed.resolve(f.req('/api/v1/tasks','GET',{Authorization:'Bearer fixture'})),null);
});
test('bounded persistent challenge and session admission with atomic authority, expiry and revocation checks',async t=>{
 const f=await fixture(t);const first=await f.begin(),mine=await hashSecret(first.url.searchParams.get('state'));
 // Fill the table with sign-ins that nobody finishes. The oldest makes way, so a new one still starts and finishes.
 const fill=f.db.prepare('INSERT INTO auth_login VALUES(?,?,?,?,?)'),at=Date.now(),held=()=>f.db.prepare('SELECT count(*) n,sum(state_hash=?) mine FROM auth_login').get(mine);
 f.db.exec('BEGIN');for(let i=1;i<4000;i++)fill.run(randomSecret(),randomSecret(),at,at+LOGIN_TTL_MS,'open');f.db.exec('COMMIT');a.deepEqual({...held()},{n:4000,mine:1});
 const late=await f.begin();a.deepEqual({...held()},{n:4000,mine:0});a.equal((await f.finish(first)).status,403);a.equal((await f.finish(late)).status,303);a.equal((await f.finish(late)).status,403);f.db.exec('DELETE FROM auth_session');
 f.db.exec('DELETE FROM auth_login');const now=Date.now()-LOGIN_TTL_MS-100;const old={stateHash:randomSecret(),browserHash:randomSecret(),nonce:randomSecret(),verifier:randomSecret(),binding:'fixture',issuedAtMs:now,expiresAtMs:now+LOGIN_TTL_MS};a.equal(await f.storage.login.insert(old,now),false);
 for(let i=0;i<5;i++)await f.login();const extra=await f.begin();a.equal((await f.finish(extra)).status,503);a.equal(f.db.prepare('SELECT count(*) n FROM auth_session').get().n,5);
 f.db.exec('UPDATE auth_session SET revoked=1');const s=await f.login();f.db.exec('UPDATE auth_owner_authority SET reconciled=0');a.equal(await f.resolve(f.req('/api/v1/tasks','GET',{Cookie:s.session})),null);f.db.exec('UPDATE auth_owner_authority SET reconciled=1,epoch=2');a.equal(await f.resolve(f.req('/api/v1/tasks','GET',{Cookie:s.session})),null);
 const next=await f.begin();f.hook(stmts=>{if(stmts.some(x=>x.sql.startsWith('INSERT INTO auth_session')))f.db.exec('UPDATE auth_owner_authority SET epoch=3');});a.equal((await f.finish(next)).status,503);a.equal(f.db.prepare('SELECT count(*) n FROM auth_session').get().n,6);
});
test('sessions of an earlier authority epoch are refused and leave the limit of five to the current one',async t=>{
 const f=await fixture(t),old=[];for(let i=0;i<5;i++)old.push(await f.login());f.db.exec('UPDATE auth_owner_authority SET epoch=2');
 for(const s of old){a.equal((await f.handle(f.req(status,'GET',{Cookie:s.session}))).status,401);a.equal((await f.handle(f.post(logout,{Cookie:s.session,'X-CSRF-Token':s.csrf}))).status,403);}
 const starts=[];for(let i=0;i<7;i++)starts.push(await f.begin());const results=await Promise.all(starts.map(f.finish));
 a.deepEqual(results.map(r=>r.status).sort(),[303,303,303,303,303,503,503]);
 a.deepEqual(f.db.prepare('SELECT epoch,revoked,count(*) n FROM auth_session GROUP BY epoch,revoked').all().map(r=>({...r})),[{epoch:1,revoked:0,n:5},{epoch:2,revoked:0,n:5}]);
});
test('row-bound encryption rejects copied or altered ciphertext and DB clock rejects expired rows',async t=>{
 const f=await fixture(t),x=await f.begin(),y=await f.begin();const rows=f.db.prepare('SELECT * FROM auth_login ORDER BY rowid').all();f.db.prepare('UPDATE auth_login SET sealed=? WHERE state_hash=?').run(rows[1].sealed,rows[0].state_hash);a.equal((await f.finish(x)).status,403);a.equal(f.calls(),0);a.equal((await f.finish(y)).status,303);
 const s=await f.login(),z=await f.login(),sr=f.db.prepare('SELECT * FROM auth_session ORDER BY rowid').all();f.db.prepare('UPDATE auth_session SET sealed_csrf=? WHERE token_hash=?').run(sr[2].sealed_csrf,sr[1].token_hash);a.equal(await f.resolve(f.req('/api/v1/tasks','GET',{Cookie:s.session})),null);a.ok(await f.resolve(f.req('/api/v1/tasks','GET',{Cookie:z.session})));
 const past=Date.now()-1;f.db.prepare('UPDATE auth_session SET issued_at=?,expires_at=? WHERE token_hash=?').run(past-28800000,past,sr[2].token_hash);a.equal(await f.resolve(f.req('/api/v1/tasks','GET',{Cookie:z.session})),null);
});
