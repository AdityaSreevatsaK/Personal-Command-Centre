const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createHostedPilot}=require('../.build/apps/api/src/hosted-pilot');
const globalOrigin='https://synthetic-pilot.invalid',origin=globalOrigin,issuer='https://huggingface.co';
const cookie=(r,name)=>r.headers.getSetCookie().find(x=>x.startsWith(name+'='))?.split(';')[0];
const b64=x=>Buffer.from(x).toString('base64url');
// Workerd exposes a browser POST with Content-Length: 0 as a non-null empty stream.
const streamBody=(...chunks)=>new ReadableStream({start(c){for(const x of chunks)c.enqueue(new TextEncoder().encode(x));c.close();}});
// City-centre sample in the Open-Meteo wire shape; no request leaves the test.
function forecastBody(change=()=>{}){
 const hour=Math.floor((Date.now()-1800000)/3600000)*3600+1800,midnight=Math.floor((Date.now()+19800000)/86400000)*86400-19800,list=(n,f)=>Array.from({length:n},(_,i)=>f(i));
 // The provider reports current conditions in 15-minute steps. An older sample reads as stale in the card after 45 minutes.
 const observed=Math.floor(Date.now()/900000)*900;
 const now=(hour-midnight)/3600;
 const body={utc_offset_seconds:19800,current_units:{temperature_2m:'°C',wind_speed_10m:'km/h'},current:{time:observed,temperature_2m:24.4,apparent_temperature:25,relative_humidity_2m:60,wind_speed_10m:9,weather_code:2,is_day:1},
  hourly:{time:list(72,i=>midnight+i*3600),temperature_2m:list(72,()=>23),precipitation_probability:list(72,i=>i===now+4?80:0),weather_code:list(72,()=>1),is_day:list(72,()=>1)},
  daily:{time:list(3,i=>midnight+i*86400),temperature_2m_max:[28,29,27],temperature_2m_min:[17,18,16],precipitation_probability_max:[80,10,null],weather_code:[61,2,3]}};
 change(body);return body;
}
const forecastReply=(input,body=forecastBody(),init)=>Object.defineProperty(Response.json(body,init),'url',{value:input});
async function fixture(t,publicClient=false,stable=false,pages=false,newsTransport=null,weatherTransport=forecastReply){
 const origin=pages?'https://fixture-pcc.pages.dev':globalOrigin;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-hosted-pilot-')),db=new DatabaseSync(path.join(dir,'pilot.sqlite'));
 t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true});});
 db.exec('PRAGMA foreign_keys=ON');for(const n of ['0001_auth','0002_scope_preferences','0003_mvp_read_storage'])db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot/'+n+'.sql'),'utf8'));
 const now=Date.now(),config={mode:'synthetic-read-only',origin,clientId:publicClient?origin+'/.well-known/oauth-cimd':'fixture-client',ownerId:'fixture-owner',subject:'fixture-subject',recipient:'fixture-recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,issuedAtMs:now-1000,expiresAtMs:now+600000};
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(config.ownerId,issuer,config.subject,1,1,1);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(config.ownerId,config.recipient,1,1,1,1,1);
 db.prepare('INSERT INTO app_preferences VALUES(?,?,?,?)').run(config.ownerId,'dark','comfortable',1);
 let d1Calls=0;
 const DB={prepare(sql){return {bind(...args){return {sql,args,async all(){return {success:true,results:db.prepare(sql).all(...args)}}}}}},async batch(stmts){d1Calls++;db.exec('BEGIN IMMEDIATE');try{const r=stmts.map(({sql,args})=>{const q=db.prepare(sql);return /^\s*SELECT/i.test(sql)||/\bRETURNING\b/.test(sql)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}}});db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
 let assetReads=0,calls=0,nonce='',expectedChallenge='',subject=config.subject;const ASSETS={async fetch(){assetReads++;return new Response('synthetic pilot asset',{headers:{'Content-Type':'text/html'}})}};
 const signing=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const jwk={...await crypto.subtle.exportKey('jwk',signing.publicKey),kid:'fixture-rsa',alg:'RS256',use:'sig'};
 const transport=async(input,init)=>{if(newsTransport&&typeof input==='string'&&/^https:\/\/www\.(?:hindustantimes|thehindu)\.com\//.test(input))return newsTransport(input,init);if(typeof input==='string'&&(input.startsWith('https://api.open-meteo.com/')||input.startsWith('https://calendar.google.com/')))return weatherTransport(input,undefined,init);calls++;a.equal(init.redirect,'error');a.equal(init.cache,'no-store');
  if(input===issuer+'/oauth/jwks'){a.equal(init.method,'GET');return Response.json({keys:[jwk]});}
  a.equal(input,issuer+'/oauth/token');a.equal(init.method,'POST');a.equal(init.body.get('client_id'),config.clientId);a.equal(init.body.get('client_secret'),publicClient?null:'fixture-only-secret');a.equal(init.body.get('redirect_uri'),origin+'/api/v1/auth/callback');a.equal(init.body.get('grant_type'),'authorization_code');a.ok(init.body.get('code_verifier').length>=43);a.equal(b64(await crypto.subtle.digest('SHA-256',Buffer.from(init.body.get('code_verifier')))),expectedChallenge);
  const iat=Math.floor(Date.now()/1000),h=b64(JSON.stringify({alg:'RS256',kid:'fixture-rsa',typ:'JWT'})),p=b64(JSON.stringify({iss:issuer,sub:subject,aud:config.clientId,nonce,iat,exp:iat+300})),sig=b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',signing.privateKey,Buffer.from(h+'.'+p)));return Response.json({id_token:h+'.'+p+'.'+sig});
 };
 const {clientId:ignoredClientId,...publicConfig}=config;
 const {issuedAtMs:ignoredIssue,expiresAtMs:ignoredExpiry,...identity}=publicConfig;
 const env={DB,ASSETS,PCC_PILOT_CONFIG:JSON.stringify(stable?{...identity,mode:'owner-read-only'}:publicClient?publicConfig:config),PCC_AUTH_KEY_HEX:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'),PCC_OIDC_CLIENT_SECRET:'fixture-only-secret'};
 const pilot=pages?require('../.build/apps/api/src/pages-entry').createPagesApplication(transport):createHostedPilot(transport),req=(p,method='GET',headers={},override=env,body)=>pilot.fetch(new Request(p.startsWith('https:')?p:origin+p,{method,headers,...(body===undefined?{}:{body,duplex:'half'})}),override);
 async function login(beforeCallback=()=>{}){const r=await req('/api/v1/auth/start','POST',{Origin:origin});a.equal(r.status,303);const loc=new URL(r.headers.get('location'));a.equal(loc.origin,issuer);a.equal(loc.pathname,'/oauth/authorize');a.equal(loc.searchParams.get('scope'),publicClient?'openid profile':'openid');a.equal(loc.searchParams.get('client_id'),config.clientId);a.equal(loc.searchParams.get('redirect_uri'),origin+'/api/v1/auth/callback');a.equal(loc.searchParams.get('code_challenge_method'),'S256');nonce=loc.searchParams.get('nonce');expectedChallenge=loc.searchParams.get('code_challenge');a.ok(nonce);a.ok(expectedChallenge);const state=loc.searchParams.get('state');const loginCookie=cookie(r,'__Host-pcc-login');a.ok(loginCookie);beforeCallback();return req('/api/v1/auth/callback?state='+encodeURIComponent(state)+'&code=fixture-code','GET',{Cookie:loginCookie,'Sec-Fetch-Site':'cross-site'});}
 return {env,db,req,login,config,subject:x=>{subject=x},assetReads:()=>assetReads,calls:()=>calls,d1Calls:()=>d1Calls};
}
test('hosted entry denies missing, noncanonical, expired or foreign-origin configuration before network or assets',async t=>{const f=await fixture(t);const cases=[{...f.env,PCC_PILOT_CONFIG:undefined},{...f.env,PCC_AUTH_KEY_HEX:undefined},{...f.env,PCC_OIDC_CLIENT_SECRET:undefined},{...f.env,PCC_PILOT_CONFIG:JSON.stringify({...f.config,expiresAtMs:Date.now()-1})},{...f.env,PCC_PILOT_CONFIG:' '+f.env.PCC_PILOT_CONFIG}];for(const env of cases){a.equal((await f.req('/assets/main.js','GET',{},env)).status,503);}a.equal((await f.req('https://foreign.invalid/assets/main.js')).status,403);a.equal(f.calls(),0);a.equal(f.assetReads(),0);});
test('actual pilot entry, signed synthetic provider token, migrated file SQLite, protected assets and read-only scope',async t=>{const f=await fixture(t);a.equal((await f.req('/assets/main.js')).status,401);const root=await f.req('/');a.equal(root.status,200);a.match(await root.text(),/Sign in/);a.equal(f.assetReads(),0);const cb=await f.login();a.equal(cb.status,303);const session=cookie(cb,'__Host-pcc-session');a.ok(session);const h={Cookie:session};const me=await f.req('/api/v1/me','GET',h);a.equal(me.status,200);const {data}=await me.json();a.deepEqual(data.capabilities,[]);a.equal(await (await f.req('/','GET',{...h,'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'})).text(),'synthetic pilot asset');a.equal((await f.req('/assets/main.js','GET',{...h,'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'})).status,403);a.equal((await f.req('/api/v1/me','GET',{...h,'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'})).status,403);a.equal((await f.req('/assets/main.js','GET',h)).status,200);a.equal((await f.req('/api/v1/health/profile','GET',h)).status,404);a.equal((await f.req('/api/v1/preferences','PATCH',{...h,Origin:origin,'X-CSRF-Token':data.csrf})).status,405);a.equal(f.calls(),2);a.equal(f.db.prepare('SELECT COUNT(*) n FROM auth_session').get().n,1);f.db.prepare('UPDATE app_owner_scope SET enabled=0').run();a.equal((await f.req('/assets/main.js','GET',h)).status,401);a.equal((await f.req('/api/v1/auth/session','GET',h)).status,401);a.equal(f.assetReads(),2);});
test('independently signed but foreign subject is rejected and no session or assets created',async t=>{const f=await fixture(t);f.subject('another-fixture-subject');const cb=await f.login();a.equal(cookie(cb,'__Host-pcc-session'),undefined);a.equal(f.db.prepare('SELECT COUNT(*) n FROM auth_session').get().n,0);a.equal((await f.req('/assets/main.js')).status,401);a.equal(f.assetReads(),0);});

test('actual hosted Worker composes V2-only admitted recorded snapshot from existing D1, without granting legacy reads or writes',async t=>{
 const f=await fixture(t),{importRecordedPublic}=require('../.build/apps/api/src/modules/intelligence/upstream/public-feeds');
 const now=new Date().toISOString(),day=new Date(Date.parse(now)+330*60000).toISOString().slice(0,10);
 const policy={source:'pib',revision:1,validUntil:new Date(f.config.expiresAtMs).toISOString(),display:true,store:true,firstPartyMetadataOnly:true,allowFetch:false,allowAI:false};
 // Independent synthetic input is constructed before any primary write; never derive expected digest from the stored row.
 const batch=importRecordedPublic('pib',[{title:'Synthetic recorded metadata fixture',url:'https://www.pib.gov.in/PressReleasePage.aspx?PRID=12345',date:day}],policy,now,now);a.ok(batch);
 const snapshot=JSON.stringify(batch),digest=Buffer.from(await crypto.subtle.digest('SHA-256',Buffer.from(snapshot))).toString('hex');
 const publicV2={ownerScope:f.config.ownerId,recipientScope:f.config.recipient,authorityEpoch:1,recoveryEpoch:1,configRevision:1,purgeEpoch:1,stateRevision:1,authorityExpiresAtMs:f.config.expiresAtMs,retainFromLocalDate:day,purgedThroughLocalDate:null,reconciled:true,revoked:false,runFailed:false,news:[{source:'pib',digest,policy,acquisition:'recorded_public'}],calendar:null};
 const active={...f.env,PCC_PILOT_CONFIG:JSON.stringify({...f.config,publicV2})};
 f.db.prepare('INSERT INTO intelligence_v2_snapshot VALUES(?,?,?,?,?,?,?,?,?)').run(f.config.ownerId,f.config.recipient,1,'pib',digest,1,1,1,snapshot);
 const route='/api/v1/intelligence/v2';
 a.equal((await f.req(route,'GET',{},active)).status,401);
 const cb=await f.login(),session=cookie(cb,'__Host-pcc-session');a.ok(session);
 const h={Cookie:session};const get=async(path,env=active)=>f.req(path,'GET',h,env);
 const me=await get('/api/v1/me');a.equal(me.status,200);const meData=(await me.json()).data;a.deepEqual(meData.capabilities,['intelligence']);
 const read=await get(route);a.equal(read.status,200);const view=(await read.json()).data;a.equal(view.version,2);a.equal(view.briefing.data.items[0].title,'Synthetic recorded metadata fixture');a.equal(view.briefing.data.items[0].acquisition,'recorded_public');
 a.equal((await get('/api/v1/briefing')).status,404);a.equal((await get('/api/v1/tasks')).status,404);a.equal((await get(route,f.env)).status,404);
 a.equal((await f.req(route,'POST',{...h,Origin:origin},active)).status,401);
 a.equal((await f.req(route,'POST',{...h,Origin:origin,'X-CSRF-Token':meData.csrf},active)).status,405);
 f.db.prepare('UPDATE intelligence_v2_snapshot SET digest=?').run('a'.repeat(64));a.equal((await get(route)).status,503);
 const feed={...publicV2,news:[{...publicV2.news[0],acquisition:'feed'}]};a.equal((await get(route,{...active,PCC_PILOT_CONFIG:JSON.stringify({...f.config,publicV2:feed})})).status,503);
 f.db.prepare('UPDATE app_owner_scope SET enabled=0').run();a.equal((await get(route)).status,401);
});

test('native START recovers only a scoped existing session; cookie-only and API conflicts never grant access',async t=>{
 const f=await fixture(t),start='/api/v1/auth/start',status='/api/v1/auth/session';
 const native={Origin:origin,'Sec-Fetch-Site':'same-origin','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'};
 const cb=await f.login(),session=cookie(cb,'__Host-pcc-session');a.ok(session);
 const h={...native,Cookie:session};
 const before=f.db.prepare('SELECT COUNT(*) n FROM auth_login').get().n;
 const api=await f.req(start,'POST',{Cookie:session,Origin:origin});a.equal(api.status,409);a.deepEqual(await api.json(),{code:'ALREADY_AUTHENTICATED'});
 const recovered=await f.req(start,'POST',h);a.equal(recovered.status,303);a.equal(recovered.headers.get('Location'),'/');a.equal(recovered.headers.get('Set-Cookie'),null);a.equal(recovered.headers.get('Cache-Control'),'private, no-store');
 const read={Cookie:session};a.equal((await f.req(status,'GET',read)).status,200);a.equal((await f.req('/','GET',read)).status,200);a.equal((await f.req('/api/v1/me','GET',read)).status,200);
 // Keep canonical auth and root readiness intact; independently deny the scoped
 // resolver only. This models a recognised cookie without current scope.
 const DB={...f.env.DB,async batch(stmts){const out=await f.env.DB.batch(stmts);return out.map((r,i)=>stmts[i].sql.startsWith('SELECT recipient,authority_epoch,recovery_epoch,config_revision,enabled,reconciled FROM app_owner_scope')?{success:true,results:[]}:r);}};
 const noScope={...f.env,DB};
 const blocked=await f.req(start,'POST',h,noScope);a.equal(blocked.status,403);a.equal(blocked.headers.get('Location'),null);a.equal(blocked.headers.get('Set-Cookie'),null);const body=await blocked.text();a.match(body,/Workspace access unavailable/);a.doesNotMatch(body,/<form|<script|fixture-owner|fixture-subject/);
 a.equal((await f.req(status,'GET',read,noScope)).status,401);a.equal((await f.req('/assets/main.js','GET',read,noScope)).status,401);
 a.equal((await f.req(start,'POST',{...h,'Sec-Fetch-Site':'cross-site'})).status,403);
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM auth_login').get().n,before);a.equal(f.calls(),2);
 const anonymous=await f.req(start,'POST',native);a.equal(anonymous.status,303);a.equal(new URL(anonymous.headers.get('Location')).origin,issuer);a.ok(cookie(anonymous,'__Host-pcc-login'));
});

// Counts database trips and lets a test change what a trip returns or when time passes.
async function sessionCheck(t){
 const f=await fixture(t,true,true),session=cookie(await f.login(),'__Host-pcc-session'),state={trips:0,shift:0,change:out=>out};a.ok(session);
 f.db.exec('PRAGMA foreign_keys=OFF');
 const DB={...f.env.DB,async batch(stmts){state.trips++;return state.change(await f.env.DB.batch(stmts));}},pilot=createHostedPilot(()=>{throw Error('no network');},()=>Date.now()+state.shift);
 const ask=(path='/api/v1/auth/session',headers={Cookie:session},method='GET',body)=>{state.trips=0;return pilot.fetch(new Request(origin+path,{method,headers,body}),{...f.env,DB});};
 const expect=async(name,status,trips,...request)=>{const r=await ask(...request);a.deepEqual([r.status,state.trips],[status,trips],name);return r;};
 return {f,session,state,ask,expect};
}
const HOURS_8=8*3600000;
test('the session and scope are checked in one database trip, and a refusal by either one stands',async t=>{
 const {f,session,state,ask,expect}=await sessionCheck(t),status='/api/v1/auth/session';
 const {csrf}=await (await expect('live session and scope',200,1)).json();
 await expect('no cookie',401,0,status,{});await expect('malformed cookie',401,0,status,{Cookie:'__Host-pcc-session=short'});
 await expect('unknown session',401,1,status,{Cookie:'__Host-pcc-session='+'a'.repeat(64)});
 // No write route is mounted here, so a write that passes the check is 404.
 const write=(token,from=origin)=>['/api/v1/tasks',{Cookie:session,Origin:from,'X-CSRF-Token':token},'POST'];
 await expect('write',404,1,...write(csrf));await expect('write with another token',401,1,...write('b'.repeat(64)));await expect('write from another origin',403,0,...write(csrf,'https://foreign.invalid'));
 for(const [table,off,on] of [['auth_session','revoked=1','revoked=0'],['auth_session',`issued_at=issued_at-${HOURS_8},expires_at=expires_at-${HOURS_8}`,`issued_at=issued_at+${HOURS_8},expires_at=expires_at+${HOURS_8}`],
  ['auth_owner_authority','epoch=2','epoch=1'],['auth_owner_authority','active=0','active=1'],['app_owner_scope',"recipient='other'","recipient='fixture-recipient'"],['app_owner_scope','recovery_epoch=2','recovery_epoch=1'],['app_owner_scope','enabled=0','enabled=1'],['app_owner_scope','reconciled=0','reconciled=1']]){
  f.db.exec(`UPDATE ${table} SET ${off}`);await expect(table+' '+off,401,1);f.db.exec(`UPDATE ${table} SET ${on}`);
 }
 // Results are matched to their statements by position, so nothing malformed or misplaced may pass.
 // The clock starts 2 s ahead so that going back 1 s still leaves it after the sign-in: only the backward step can refuse it.
 const altered=(index,change)=>out=>out.map((r,i)=>i===index?change(r):r);
 // A fault is 503 on every route, the same for a session that does not exist, and is never access. No trip means no 503.
 const unknown={Cookie:'__Host-pcc-session='+'a'.repeat(64)},native={Origin:origin,'Sec-Fetch-Site':'same-origin','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'};
 for(const [name,change] of [['storage error',()=>{throw Error('synthetic storage error');}],['scope result missing',out=>out.slice(0,1)],['extra result',out=>[...out,out[1]]],...[0,1].flatMap(i=>[['failed '+i,altered(i,r=>({...r,success:false}))],['no rows field '+i,altered(i,({results,...r})=>r)]])]){
  state.change=change;const bodies=[],assets=f.assetReads();
  for(const headers of [{Cookie:session},unknown])for(const path of [status,'/api/v1/me','/assets/main.js','/api/v1/health/wellness']){const r=await expect(name+' '+path,503,1,path,headers),body=await r.json();delete body.error.correlationId;bodies.push(JSON.stringify([body,[...r.headers]]));}
  a.equal(new Set(bodies.filter((_,i)=>i%4>0)).size,1,name);a.equal(bodies[0],bodies[4],name);
  a.equal((await expect(name+', write',503,1,...write(csrf))).headers.get('X-PCC-Reason'),'NOT_STARTED');a.equal(f.assetReads(),assets);a.ok(!bodies.join().includes(csrf)&&!bodies.join().includes('"data"'),name);await expect(name+', write with another token',503,1,...write('b'.repeat(64)));if(name==='storage error')await expect(name+', sign-out',503,1,'/api/v1/auth/logout',{Cookie:session,Origin:origin,'X-CSRF-Token':csrf},'POST');
  await expect(name+', no cookie',401,0,status,{});state.change=out=>out;
 }
 // The recovery page of a second sign-in stays a page.
 state.change=out=>{if(state.trips===3)throw Error('synthetic storage error');return out;};const page=await ask('/api/v1/auth/start',{Cookie:session,...native},'POST');a.deepEqual([page.status,state.trips,page.headers.get('Location')],[503,3,null]);a.match(page.headers.get('Content-Type'),/^text\/html/);state.change=out=>out;
 for(const [name,change] of [['results swapped',out=>[out[1],out[0]]],...[0,1].map(i=>['two rows '+i,altered(i,r=>({...r,results:[r.results[0],r.results[0]]}))]),
  ['session ended during the trip',out=>{state.shift=HOURS_8;return out;}],['clock went back',out=>{state.shift-=1000;return out;}]]){
  state.shift=2000;state.change=change;a.equal((await ask()).status,401,name);state.change=out=>out;
 }
 state.shift=2000;await expect('live again',200,1);
});
test('access withdrawn during a read or a write is refused by the check that follows it',async t=>{
 const {f,session,state,expect}=await sessionCheck(t),path='/api/v1/preferences';
 // Trip 1 is the check, trip 2 the read with its own database guard, trip 3 the check that follows it.
 await expect('live',200,3,path);
 // A write has one more check, trip 2, before the save in trip 3. A refused save is followed by a read and the last check, never by a second save.
 const {csrf}=await (await expect('session',200,1)).json(),saved=()=>f.db.prepare('SELECT * FROM app_preferences').all();
 const write=(revision,theme)=>[path,{Cookie:session,Origin:origin,'X-CSRF-Token':csrf,'If-Match':'"'+revision+'"','Content-Type':'application/json'},'PATCH',JSON.stringify({theme,density:'compact'})];
 await expect('live write',200,4,...write(1,'light'));const before=saved();a.equal(before[0].revision,2);
 for(const [off,on] of [['auth_session SET revoked=1','auth_session SET revoked=0'],['app_owner_scope SET enabled=0','app_owner_scope SET enabled=1']])for(const after of [1,2]){
  state.change=out=>{if(state.trips===after)f.db.exec('UPDATE '+off);return out;};
  await expect(off+' after trip '+after,503,after+1,path);f.db.exec('UPDATE '+on);
  await expect('write, '+off+' after trip '+after,503,after===1?2:5,...write(2,'dark'));a.deepEqual(saved(),before);state.change=out=>out;f.db.exec('UPDATE '+on);
 }
});

test('PCC-specific CIMD is derived from the exact private lease origin and serves only public registration metadata',async t=>{
 const f=await fixture(t,true),route='/.well-known/oauth-cimd',env={...f.env,PCC_OIDC_CLIENT_SECRET:undefined};
 const response=await f.req(route,'GET',{},env);
 a.equal(response.status,200);a.equal(response.headers.get('Cache-Control'),'no-store');a.equal(response.headers.get('Set-Cookie'),null);a.equal(response.headers.get('Location'),null);
 a.deepEqual(await response.json(),{client_id:origin+route,client_name:'Personal Command Centre',redirect_uris:[origin+'/api/v1/auth/callback'],token_endpoint_auth_method:'none',client_uri:origin});
 a.equal(f.calls(),0);a.equal(f.assetReads(),0);
 for(const [url,method] of [[route+'?x=1','GET'],[route,'POST'],[route,'HEAD'],['https://foreign.invalid'+route,'GET']])a.notEqual((await f.req(url,method,{},env)).status,200);
 const legacy={...env,PCC_PILOT_CONFIG:JSON.stringify({...f.config,clientId:'old-client'}),PCC_OIDC_CLIENT_SECRET:'fixture-only-secret'};
 a.notEqual((await f.req(route,'GET',{},legacy)).status,200);
 a.notEqual((await f.req(route,'GET',{}, {...env,PCC_PILOT_CONFIG:JSON.stringify({...f.config,clientId:'https://foreign.invalid'+route})})).status,200);
 const {clientId,...lease}=f.config;
 a.notEqual((await f.req(route,'GET',{}, {...env,PCC_PILOT_CONFIG:JSON.stringify({...lease,expiresAtMs:Date.now()-1})})).status,200);
 a.notEqual((await f.req(route,'GET',{}, {...env,PCC_AUTH_KEY_HEX:undefined})).status,200);
 a.equal((await f.req('/assets/main.js','GET',{},env)).status,401);
 a.equal(f.calls(),0);a.equal(f.assetReads(),0);
});
test('CIMD uses public PKCE exchange, signed exact owner identity and existing scoped revocation',async t=>{
 const f=await fixture(t,true); // A stale confidential secret is deliberately ignored.
 const cb=await f.login();a.equal(cb.status,303);const session=cookie(cb,'__Host-pcc-session');a.ok(session);
 const h={Cookie:session};a.equal((await f.req('/api/v1/me','GET',h)).status,200);
 a.equal((await f.req('/','GET',h)).status,200);
 a.equal(f.calls(),2);
 f.db.prepare('UPDATE app_owner_scope SET enabled=0').run();
 a.equal((await f.req('/api/v1/me','GET',h)).status,401);
 a.equal((await f.req('/assets/main.js','GET',h)).status,401);
});
test('public-client flow requires no confidential secret and denies a signed foreign owner',async t=>{
 const f=await fixture(t,true);delete f.env.PCC_OIDC_CLIENT_SECRET;f.subject('another-fixture-subject');
 const cb=await f.login();a.equal(cookie(cb,'__Host-pcc-session'),undefined);a.equal(f.db.prepare('SELECT COUNT(*) n FROM auth_session').get().n,0);
 a.equal(f.calls(),2);a.equal(f.assetReads(),0);
});

test('CIMD lease preflight is canonical, derives registration without a manual ID and rejects a foreign URL',()=>{
 const {readPilotConfig,classifyPilotConfig}=require('../.build/apps/api/src/auth/pilot-readiness');
 const now=Date.now(),lease={mode:'synthetic-read-only',origin,ownerId:'fixture-owner',subject:'fixture-subject',recipient:'fixture-recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,issuedAtMs:now-1000,expiresAtMs:now+600000};
 const raw=JSON.stringify(lease);a.equal(readPilotConfig(raw,now).clientId,origin+'/.well-known/oauth-cimd');a.equal(classifyPilotConfig(raw,now),'CONFIG_READY');a.equal(readPilotConfig(' '+raw,now),null);
 const {mode,origin:site,...rest}=lease;
 for(const clientId of ['https://foreign.invalid/.well-known/oauth-cimd',origin+'/different',null,'']){const x=JSON.stringify({mode,origin:site,clientId,...rest});a.equal(readPilotConfig(x,now),null);a.equal(classifyPilotConfig(x,now),'CONFIG_VALUES');}
});


test('stable owner login uses the documented identity scopes without a lease or repository grant, and revokes on current authority denial',async t=>{
 const f=await fixture(t,true,true);delete f.env.PCC_OIDC_CLIENT_SECRET;
 const {readPilotConfig,classifyPilotConfig}=require('../.build/apps/api/src/auth/pilot-readiness');
 const now=Date.now(),raw=f.env.PCC_PILOT_CONFIG,config=JSON.parse(raw);
 a.equal(readPilotConfig(raw,now+30*86400000).mode,'owner-read-only');
 a.equal(classifyPilotConfig(raw,now+30*86400000),'CONFIG_READY');
 for(const extra of [{clientId:'foreign'},{issuedAtMs:now},{expiresAtMs:now+600000},{publicV2:{}}])a.equal(readPilotConfig(JSON.stringify({...config,...extra}),now),null);
 a.equal((await f.req('/.well-known/oauth-cimd')).status,200);
 const first=await f.login(),session=cookie(first,'__Host-pcc-session');a.ok(session);
 const h={Cookie:session},me=await f.req('/api/v1/me','GET',h);a.equal(me.status,200);a.deepEqual((await me.json()).data.capabilities,['intelligence','notes']);
 const status=await f.req('/api/v1/auth/session','GET',h);a.equal(status.status,200);const auth=await status.json();a.ok(auth.expiresAtMs>now&&auth.expiresAtMs<=Date.now()+8*3600000);
 a.equal((await f.req('/api/v1/auth/logout','POST',{...h,Origin:origin,'X-CSRF-Token':auth.csrf})).status,204);
 a.equal((await f.req('/api/v1/me','GET',h)).status,401);
 const second=await f.login(),again=cookie(second,'__Host-pcc-session');a.ok(again);a.equal(f.env.PCC_PILOT_CONFIG,raw);
 f.db.prepare('UPDATE auth_owner_authority SET active=0').run();
 a.equal((await f.req('/api/v1/me','GET',{Cookie:again})).status,401);
 a.equal((await f.req('/api/v1/auth/start','POST',{Origin:origin})).status,503);
});
test('stable owner callback denies revoked scope before exchanging code',async t=>{
 const f=await fixture(t,true,true);delete f.env.PCC_OIDC_CLIENT_SECRET;
 const response=await f.login(()=>f.db.prepare('UPDATE app_owner_scope SET enabled=0').run());
 a.equal(response.status,503);a.equal(cookie(response,'__Host-pcc-session'),undefined);a.equal(f.calls(),0);
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM auth_session').get().n,0);
});


test('Pages canonical stable owner path reaches signed dashboard and denies preview, foreign origin, anonymous assets and revoked scope',async t=>{
 const f=await fixture(t,true,true,true),site=f.config.origin;delete f.env.PCC_OIDC_CLIENT_SECRET;
 const wrong=['https://abc.fixture-pcc.pages.dev','https://branch.fixture-pcc.pages.dev','https://another.pages.dev','https://fixture-pcc.workers.dev','https://fixture-pcc.pages.dev:8443'];
 for(const host of wrong){for(const route of ['/','/.well-known/oauth-cimd','/api/v1/auth/start','/assets/main.js'])a.equal((await f.req(host+route,route.endsWith('/start')?'POST':'GET',{Origin:host})).status,403);}
 const raw=JSON.parse(f.env.PCC_PILOT_CONFIG);
 for(const bad of [undefined,'{',JSON.stringify({...raw,mode:'synthetic-read-only',issuedAtMs:Date.now()-1000,expiresAtMs:Date.now()+60000})])a.equal((await f.req('/assets/main.js','GET',{}, {...f.env,PCC_PILOT_CONFIG:bad})).status,503);
 a.equal((await f.req('/assets/main.js')).status,401);a.equal((await f.req('/api/v1/auth/session')).status,401);a.equal(f.assetReads(),0);a.equal(f.calls(),0);
 const metadata=await (await f.req('/.well-known/oauth-cimd')).json();a.equal(metadata.client_id,site+'/.well-known/oauth-cimd');a.deepEqual(metadata.redirect_uris,[site+'/api/v1/auth/callback']);a.equal(metadata.token_endpoint_auth_method,'none');
 a.match(await (await f.req('/')).text(),/Sign in/);
 const cb=await f.login(),session=cookie(cb,'__Host-pcc-session');a.ok(session);const h={Cookie:session};
 const prefs=await f.req('/api/v1/preferences','GET',h);a.equal(prefs.status,200);a.equal(prefs.headers.get('ETag'),'"1"');a.deepEqual(await prefs.json(),{ok:true,data:{theme:'dark',density:'comfortable',revision:1}});
 const csrf=(await (await f.req('/api/v1/me','GET',h)).json()).data.csrf;const writeHeaders={...h,Origin:site,'X-CSRF-Token':csrf,'Content-Type':'application/json','If-Match':'"1"'};
 const changed=await f.req('/api/v1/preferences','PATCH',writeHeaders,f.env,JSON.stringify({theme:'light',density:'compact'}));a.equal(changed.status,200);a.deepEqual((await changed.json()).data,{theme:'light',density:'compact',revision:2});a.equal((await f.req('/api/v1/preferences','PATCH',writeHeaders,f.env,JSON.stringify({theme:'dark',density:'comfortable'}))).status,412);a.equal((await f.req('/api/v1/preferences','PATCH',{...writeHeaders,'X-CSRF-Token':'wrong'},f.env,JSON.stringify({theme:'dark',density:'comfortable'}))).status,401);
 a.equal(await (await f.req('/','GET',h)).text(),'synthetic pilot asset');
 a.equal((await f.req('/api/v1/auth/session','GET',h)).status,200);const me=await f.req('/api/v1/me','GET',h);a.equal(me.status,200);a.match(me.headers.get('X-PCC-Profile'),/^[0-9a-f]{64}$/);a.deepEqual((await me.json()).data.capabilities,['intelligence','notes']);
 a.equal((await f.req('/assets/main.js','GET',h)).status,200);
 for(const asset of ["/assets/taiyou-sun-dark.webp","/assets/taiyou-sun-light.webp","/assets/taiyou-favicon-transparent-dark.svg","/assets/taiyou-favicon-transparent-light.svg","/assets/pcc-scene-dawn-v2.webp","/assets/pcc-scene-day.webp","/assets/pcc-scene-dusk-v2.webp","/assets/pcc-scene-night-v2.webp","/assets/pcc-scene-night-phone-v2.webp","/assets/pcc-moon.webp","/assets/pcc-weather-clouds.webp","/assets/pcc-weather-deck.webp","/assets/pcc-weather-mist.webp","/assets/taiyou.webmanifest"]){a.equal((await f.req(asset)).status,401);a.equal((await f.req(asset,'GET',h)).status,200);a.equal((await f.req(asset+'?x=1','GET',h)).status,404);}
 for(const path of ['/assets/festival-christmas.webp','/assets/festival-ugadi.webp']){a.equal((await f.req(path)).status,401);a.equal((await f.req(path,'GET',h)).status,200);}
 a.equal((await f.req('/offline-worker.js')).status,401);a.equal((await f.req('/offline-worker.js','GET',h)).status,200);a.equal((await f.req('/offline-worker.js?x=1','GET',h)).status,404);
 a.equal((await f.req('/','GET',h)).headers.get('X-PCC-Offline'),'copy');a.equal((await f.req('/')).headers.get('X-PCC-Offline'),null);
 a.equal((await f.req('/assets/festival-unreviewed.webp','GET',h)).status,404);
 a.equal((await f.req('/assets/unreviewed.svg','GET',h)).status,404);
 a.equal((await f.req('/_worker.js','GET',h)).status,404);a.equal((await f.req('/_routes.json','GET',h)).status,404);
 a.equal((await f.req('https://branch.fixture-pcc.pages.dev/','GET',h)).status,403);
 f.db.prepare('UPDATE auth_owner_authority SET active=0').run();
 a.equal((await f.req('/assets/main.js','GET',h)).status,401);a.equal((await f.req('/api/v1/auth/session','GET',h)).status,401);
});
test('only exact signed-in public files may be stored by the browser; pages, API, auth and errors stay no-store',async t=>{
 const f=await fixture(t,true,true,true);delete f.env.PCC_OIDC_CLIENT_SECRET;
 const types={js:'application/javascript',css:'text/css; charset=utf-8',webp:'image/webp',svg:'image/svg+xml',webmanifest:'application/manifest+json'};
 // Like Pages: a missing file is the app page with status 200, and a 304 carries no ETag.
 let status=200;const missing=new Set(['/assets/index-0ldBu1ld.js','/assets/pcc-moon.webp']);
 const ASSETS={async fetch(r){const p=new URL(r.url).pathname;if(status!==200)return new Response('failed',{status,headers:{'Content-Type':types[p.split('.').pop()]}});
  if(p==='/'||missing.has(p))return new Response('page',{headers:{'Content-Type':'text/html; charset=utf-8',ETag:'"page"','Cache-Control':'public, max-age=0'}});
  if(r.headers.get('If-None-Match')==='"file"')return new Response(null,{status:304});
  return new Response('file',{headers:{'Content-Type':types[p.split('.').pop()],ETag:'"file"'}});}};
 const env={...f.env,ASSETS},none='private, no-store',hashed='private, max-age=31536000, immutable',fixed='private, max-age=3600, stale-while-revalidate=604800';
 const files={'/assets/index-DiwrgTda.js':hashed,'/assets/index-B_x-9aZ0.css':hashed,'/assets/main.js':none,'/assets/pcc-scene-day.webp':fixed,'/assets/taiyou-sun-dark.webp':fixed,'/assets/taiyou-favicon-transparent-dark.svg':fixed,'/assets/taiyou.webmanifest':fixed,'/assets/festival-ugadi.webp':fixed};
 const check=async(path,code,cache,headers={},method='GET')=>{const r=await f.req(path,method,headers,env);a.equal(r.status,code,path);a.equal(r.headers.get('Cache-Control'),cache,path);return r;};
 for(const path of Object.keys(files))await check(path,401,none);
 await check('/',200,none);
 const started=await f.req('/api/v1/auth/start','POST',{Origin:f.config.origin},env);a.equal(started.status,303);a.match(started.headers.get('Cache-Control'),/no-store/);
 const login=await f.login();a.match(login.headers.get('Cache-Control'),/no-store/);const h={Cookie:cookie(login,'__Host-pcc-session')};
 for(const [path,cache] of Object.entries(files)){
  const r=await check(path,200,cache,h);a.equal(r.headers.get('ETag'),'"file"');a.match(r.headers.get('Content-Security-Policy'),/default-src 'none'/);a.equal(r.headers.get('X-Content-Type-Options'),'nosniff');a.equal(r.headers.get('Cross-Origin-Resource-Policy'),'same-origin');
  a.equal(await (await check(path,304,cache,{...h,'If-None-Match':'"file"'})).text(),'');
  await check(path,401,none,{'If-None-Match':'"file"'});
 }
 for(const path of ['/','/planner','/api/v1/me','/api/v1/auth/session',...missing])await check(path,200,none,h);
 for(const path of ['/assets/unreviewed.webp','/assets/index-DiwrgTda.js?x=1','/api/v1/unknown'])await check(path,404,none,h);
 for(status of [404,503])for(const path of ['/assets/index-DiwrgTda.js','/assets/pcc-scene-day.webp'])await check(path,status,none,h);
});

// Actual browser regression uses the existing signed Pages-equivalent fixture,
// real built assets and an installed Chromium. No remote service or real login.
if(process.env.PCC_REVIEWED_CHROMIUM)test('built React Pages dashboard survives preference outage and reads persistent preferences in Chromium',{timeout:120000},async t=>{
 const {browserDashboard}=await import('../scripts/pages-dashboard-browser.mjs');
 const f=await fixture(t,true,true,true);
 f.env.PCC_OWNER_PRESENTATION=JSON.stringify({mode:'owner-presentation-v1',origin:f.config.origin,owner:f.config.ownerId,recipient:f.config.recipient,configRevision:f.config.configRevision,displayName:'Sample Owner'});
 await browserDashboard(f,cookie);
});

test('Pages forwards only explicit ordinary productivity policy; same signed session CRUD, receipt, policy removal and domain revocation',async t=>{
 const f=await fixture(t,true,true,true),site=f.config.origin;
 const {ownerPrimaryOnboarding}=await import('../scripts/owner-primary-onboarding.mjs');
 f.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot/0004_mvp_write_storage.sql'),'utf8'));
 const seed=ownerPrimaryOnboarding(f.env.PCC_PILOT_CONFIG);
 a.equal(f.db.prepare(seed.verifyInitial).get().exact_domain_initial_state,0);
 a.equal(Number(f.db.prepare(seed.initialise).run().changes),1);
 a.equal(Number(f.db.prepare(seed.initialise).run().changes),0);
 a.equal(f.db.prepare(seed.verifyInitial).get().exact_domain_initial_state,1);
 const {ownerId,recipient,authorityEpoch,recoveryEpoch,configRevision}=f.config;
 const policy=JSON.stringify({mode:'owner-primary-tasks-v1',origin:site,ownerId,recipient,authorityEpoch,recoveryEpoch,configRevision,cursorKeyHex:'ab'.repeat(32)});
 const active={...f.env,PCC_OWNER_PRIMARY_TASKS_POLICY:policy};
 const cb=await f.login(),session=cookie(cb,'__Host-pcc-session');a.ok(session);
 const h={Cookie:session};
 const get=(p,env=active)=>f.req(p,'GET',h,env);
 a.equal((await get('/api/v1/tasks',f.env)).status,404);
 a.deepEqual((await (await get('/api/v1/me',{...active,PCC_OWNER_PRIMARY_TASKS_POLICY:'{'})).json()).data.capabilities,['intelligence','notes']);
 a.equal((await f.req('/api/v1/tasks','GET',{},active)).status,401);
 a.equal((await get('https://preview.fixture-pcc.pages.dev/api/v1/tasks')).status,403);
 const me=(await (await get('/api/v1/me')).json()).data;a.deepEqual(me.capabilities,['intelligence','productivity','notes']);
 const req=(p,method,key,body,rev,env=active)=>require('../.build/apps/api/src/pages-entry').createPagesApplication().fetch(new Request(site+p,{method,headers:{...h,Origin:site,'X-CSRF-Token':me.csrf,'Idempotency-Key':key,...(body?{'Content-Type':'application/json'}:{}),...(rev?{'If-Match':'"'+rev+'"'}:{})},...(body?{body:JSON.stringify(body)}:{})}),env);
 const due=new Date(Date.now()-86400000).toISOString();
 const created=await req('/api/v1/tasks','POST','pages-create',{title:'Synthetic task',due,priority:'normal',category:null});a.equal(created.status,201);const item=(await created.json()).data;
 const reminderEnv={...active,PCC_OWNER_PRIMARY_TASKS_POLICY:JSON.stringify({...JSON.parse(policy),dueReminders:true})};
 a.equal((await get('/api/v1/notifications?limit=25')).status,404);
 a.deepEqual((await (await get('/api/v1/me',reminderEnv)).json()).data.capabilities.sort(),['automation','intelligence','notes','productivity']);
 const notice=await get('/api/v1/notifications?limit=25',reminderEnv);a.equal(notice.status,200);
 const view=(await notice.json()).data;a.equal(view.mode,'derived-due-v1');a.equal(view.total,1);a.deepEqual(view.items,[{id:item.id,category:'task',title:'Synthetic task',due,state:'overdue'}]);
 a.equal((await f.req('/api/v1/notifications','PATCH',h,reminderEnv)).status,401);
 a.equal((await f.req('/api/v1/notifications','PATCH',{...h,Origin:site,'X-CSRF-Token':me.csrf},reminderEnv)).status,405);
 a.equal((await (await get('/api/v1/tasks')).json()).data.items[0].id,item.id);
 a.equal((await req('/api/v1/tasks/'+item.id,'PATCH','pages-complete',{op:'complete'},1)).status,200);
 const afterReminder=await get('/api/v1/notifications?limit=25',reminderEnv);a.equal(afterReminder.status,200);a.equal((await afterReminder.json()).data.total,0);
 const recovered=await f.req('/api/v1/productivity/reconcile','POST',{...h,Origin:site,'X-CSRF-Token':me.csrf,'Idempotency-Key':'pages-complete','X-PCC-Productivity-Operation':'PATCH:task:'+item.id,'Content-Length':'0'},active,streamBody());
 a.deepEqual((await recovered.json()).data,{id:item.id,kind:'task',revision:2});
 a.equal((await req('/api/v1/tasks/'+item.id,'DELETE','pages-delete',null,2)).status,200);
 a.equal((await (await get('/api/v1/tasks')).json()).data.items.length,0);
 a.equal((await get('/api/v1/tasks',f.env)).status,404);
 a.equal((await get('/api/v1/preferences',f.env)).status,200);
 a.equal(Number(f.db.prepare(seed.disable).run().changes),1);
 a.equal(f.db.prepare(seed.verifyDisabled).get().exact_domain_disabled,1);
 a.equal((await get('/api/v1/tasks')).status,503);
 a.equal((await get('/api/v1/preferences')).status,200);
 a.equal((await get('/api/v1/auth/session')).status,200);
 a.equal(Number(f.db.prepare(seed.initialise).run().changes),0);
 a.equal(f.calls(),2);
});

test('actual Pages expanded private newsreader is opt-in, attributed, reloadable, fresh and globally throttled',async t=>{
 const {FEEDS}=require('../.build/apps/api/src/modules/intelligence/upstream/public-feeds');
 const {decodePublicIntelligence}=require('../.build/apps/web/src/modules/intelligence/public-intelligence-model');
 const {reviewedKarnatakaCalendar}=require('../.build/apps/api/src/modules/intelligence/reviewed-karnataka-calendar');
 let calls=0,failedSource=null;const f=await fixture(t,true,true,true,async(url,init)=>{
  calls++;a.equal(init.method,'GET');a.equal(init.redirect,'error');a.equal(init.credentials,'omit');a.equal(init.cache,'no-store');
  a.equal(new Headers(init.headers).has('Cookie'),false);a.equal(new Headers(init.headers).has('Authorization'),false);
  const now=new Date();let xml,type;
  if(url.startsWith('https://www.thehindu.com/')){
   // The business feed answers; every other further feed fails and is left out.
   if(url!=='https://www.thehindu.com/business/feeder/default.rss')return new Response(null,{status:503});
   xml='<rss version="2.0"><channel><item><title>Synthetic lender posts quarterly figures</title><link>https://www.thehindu.com/business/Industry/synthetic-lender/article71800001.ece</link><pubDate>'+now.toUTCString()+'</pubDate></item></channel></rss>';type='application/xml';
  }else{
   const source=['ht-india','ht-world','ht-technology'].find(s=>FEEDS[s].url===url);a.ok(source);
   if(source===failedSource)return new Response(null,{status:503});
   const section=source==='ht-india'?'india-news':source==='ht-world'?'world-news':'technology';
   const base='https://www.hindustantimes.com/'+section+'/';
   const suffix=source==='ht-india'?'100':source==='ht-world'?'200':'300';
   const item=(i)=>'<item><title>'+(i===2&&source==='ht-india'?'Parliament synthetic election timetable':i===2&&source==='ht-world'?'Central bank synthetic inflation report':'Synthetic '+section+' '+i)+'</title><link>'+base+'headline-101797829934'+suffix+i+'.html?utm_source=rss</link><pubDate>'+now.toUTCString()+'</pubDate></item>';
   xml='<rss version="2.0"><channel>'+item(1)+(source==='ht-technology'?'':item(2))+'</channel></rss>';type='application/rss+xml';
  }
  const response=new Response(xml,{headers:{'Content-Type':type}});Object.defineProperty(response,'url',{value:url});return response;
 });
 for(const n of ['0007_mvp_public_news_cache','0008_mvp_public_news_expansion'])f.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot/'+n+'.sql'),'utf8'));
 const policy={mode:'public-metadata-cache-v1',origin:f.config.origin,ownerId:f.config.ownerId,recipient:f.config.recipient,authorityEpoch:1,recoveryEpoch:1,configRevision:1,revision:1,validUntil:new Date(Date.now()+86400000).toISOString()};
 const env={...f.env,PCC_PUBLIC_NEWS_POLICY:JSON.stringify(policy)};
 a.equal((await f.req('/api/v1/intelligence/v2','GET',{},env)).status,401);a.equal(calls,0);
 const cb=await f.login(),session=cookie(cb,'__Host-pcc-session');a.ok(session);const h={Cookie:session};
 // Without a valid policy only the festival dates of this release are served, with no feed, saved headline or storage read.
 for(const change of [null,{ownerId:'wrong-owner'},{validUntil:new Date(Date.now()-1).toISOString()}]){
  const off=change?{...env,PCC_PUBLIC_NEWS_POLICY:JSON.stringify({...policy,...change})}:f.env;
  for(const path of ['/api/v1/intelligence/v2','/api/v1/intelligence/calendar']){
   a.equal((await f.req(path,'GET',{},off)).status,401);
   const trips=f.d1Calls(),r=await f.req(path,'GET',h,off);a.equal(r.status,200);a.equal(f.d1Calls()-trips,1);
   const view=decodePublicIntelligence((await r.json()).data);a.equal(view.briefing.data,null);a.equal(view.sources,undefined);a.deepEqual(view.calendar.data,reviewedKarnatakaCalendar(Date.now()));
  }
  a.equal((await f.req('/api/v1/intelligence/getNewsImage/ht_101797829934101','GET',h,off)).status,404);
  const {csrf}=await (await f.req('/api/v1/auth/session','GET',h,off)).json();a.equal((await f.req('/api/v1/intelligence/refreshNews','POST',{...h,Origin:f.config.origin,'X-CSRF-Token':csrf},off)).status,405);
 }
 a.equal(calls,0);
 a.deepEqual((await (await f.req('/api/v1/me','GET',h,env)).json()).data.capabilities,['intelligence','notes']);
 const csrf=(await (await f.req('/api/v1/me','GET',h,env)).json()).data.csrf;const refreshHeaders={...h,Origin:f.config.origin,'X-CSRF-Token':csrf};
 const read=async(refresh=false)=>{const r=await f.req(refresh?'/api/v1/intelligence/refreshNews':'/api/v1/intelligence/v2',refresh?'POST':'GET',refresh?{...refreshHeaders,'Content-Length':'0'}:h,env,refresh?streamBody():undefined);a.equal(r.status,200);const view=decodePublicIntelligence((await r.json()).data);a.ok(view);return view;};
 const empty=await read();a.equal(empty.briefing.freshness.status,'unavailable');a.equal(calls,0);a.equal((await f.req('/api/v1/intelligence/v2','POST',h,env)).status,401);
 a.equal((await f.req('/api/v1/intelligence/refreshNews','POST',{...refreshHeaders,'Content-Length':'0'},env,streamBody('{}'))).status,404);a.equal(calls,0);
 const coldStart=f.d1Calls();const first=await read(true);a.ok(f.d1Calls()-coldStart<=25);console.log('PCC_NEWS_COLD_D1_CALLS='+String(f.d1Calls()-coldStart));a.equal(first.briefing.data.items.length,6);a.equal(first.sources.length,3);
 a.ok(first.sources.every(s=>s.status==='fresh'&&s.observedAt&&Date.parse(s.nextAttemptAt)>Date.now()));
 a.deepEqual(first.briefing.data.categories,{karnataka:'unknown',national:'partial',international:'partial',economy:'partial',technology:'partial',ai_ml:'unknown',sport:'unknown'});
 const ht=first.briefing.data.items.filter(x=>x.source.startsWith('ht-'));a.equal(ht.length,6);a.ok(ht.every(x=>x.kind==='publisher_headline'&&x.publisher===(x.id.startsWith('th:')?'The Hindu':'Hindustan Times')&&!x.url.includes('?')&&x.acquisition==='feed'));
 a.deepEqual(ht.filter(x=>x.id.startsWith('th:')).map(x=>[x.id,x.source,x.category]),[['th:71800001','ht-technology','economy']]);
 const calendar=reviewedKarnatakaCalendar(Date.now());a.deepEqual(first.calendar.data,calendar);
 if(calendar){a.equal(calendar.length,84);a.equal(calendar.filter(x=>x.kind==='public_holiday').length,19);a.ok(calendar.some(x=>x.id==='yugadi'&&x.date==='2027-04-07'&&!x.confirmed));}
 a.equal(calls,6);a.equal(f.db.prepare('SELECT COUNT(*) n FROM pcc_public_news_cache WHERE snapshot_json IS NOT NULL').get().n,3);
 const warmStart=f.d1Calls();await read();const warmCalls=f.d1Calls()-warmStart;a.ok(warmCalls<=10);console.log('PCC_NEWS_WARM_D1_CALLS='+warmCalls);
 for(const repeated of await Promise.all([read(),read()]))a.deepEqual(repeated.briefing.data,first.briefing.data);
 a.equal(calls,6);
 // Force only the *fixture* source to become eligible. Failure must retain old
 // valid metadata with stale status, and a later immediate reload must not retry.
 // The row is exactly what the previous release saved, so it must stay readable.
 const before=Date.now()-60000,observedAt=new Date(before).toISOString(),date=new Date(before+19800000).toISOString().slice(0,10);
 const old={policy:{source:'ht-india',revision:1,validUntil:policy.validUntil,display:true,store:true,firstPartyMetadataOnly:true,allowFetch:true,allowAI:false},observedAt,items:[1,2,3,4].map(i=>({id:'ht:10179782993410'+i,url:'https://www.hindustantimes.com/india-news/saved-10179782993410'+i+'.html',source:'ht-india',title:'Synthetic '+['monsoon arrives early','bridge repairs finish','farmers plant millet','library opens tonight'][i-1],category:'national',date,dateKind:'published',publisher:'Hindustan Times',kind:'publisher_headline',observedAt}))};
 const expired=Date.now()-21600001;f.db.prepare("UPDATE pcc_public_news_cache SET attempted_ms=?,next_ms=?,snapshot_json=? WHERE source='ht-india'").run(expired,expired+21600000,JSON.stringify(old));
 failedSource='ht-india';const failed=await read(true);a.equal(calls,8);a.equal(failed.sources.find(x=>x.source==='ht-india').status,'stale');a.equal(failed.briefing.freshness.status,'stale');a.equal(failed.briefing.data.items.filter(x=>x.source==='ht-india').length,4);
 await read();a.equal(calls,8);
 // No stale content beyond the bounded display window.
 old.observedAt=new Date(Date.now()-86400001).toISOString();for(const x of old.items)x.observedAt=old.observedAt;
 f.db.prepare("UPDATE pcc_public_news_cache SET snapshot_json=? WHERE source='ht-india'").run(JSON.stringify(old));
 const tooOld=await read();a.equal(tooOld.sources.find(x=>x.source==='ht-india').status,'unavailable');a.equal(tooOld.briefing.data.categories.national,'unknown');a.equal(calls,8);
 a.equal((await f.req('/api/v1/intelligence/v2?source=ht-india','GET',h,env)).status,404);
 a.equal((await f.req('/api/v1/intelligence/v2','POST',h,env)).status,401);
 a.equal((await f.req('/api/v1/intelligence/v2','POST',refreshHeaders,env,JSON.stringify({source:'ht-india'}))).status,404);
 const calendarOnly=await f.req('/api/v1/intelligence/calendar','GET',h,env);a.equal(calendarOnly.status,200);a.equal((await calendarOnly.json()).data.briefing.freshness.status,'unavailable');a.equal(calls,8);
 a.equal((await f.req('/api/v1/intelligence/calendar','POST',refreshHeaders,env)).status,405);
 // A press waits five minutes after the last attempt; a refresh the page starts by itself keeps the six hours.
 const post=async pressed=>{const r=await f.req('/api/v1/intelligence/refreshNews','POST',{...refreshHeaders,'Content-Length':'0',...(pressed?{'X-PCC-News-Pressed':'1'}:{})},env,streamBody());a.equal(r.status,200);return (await r.json()).refresh.claimed;};
 const age=ms=>f.db.prepare('UPDATE pcc_public_news_cache SET attempted_ms=attempted_ms-?,next_ms=next_ms-?').run(ms,ms);
 age(240000);a.equal(await post(true),0);a.equal(calls,8);
 age(60000);a.equal(await post(false),0);a.equal(calls,8);
 const claims=await Promise.all([post(true),post(true)]);a.equal(claims[0]+claims[1],3,'two presses claim each feed once');a.equal(calls,14);
 f.db.prepare('UPDATE app_owner_scope SET enabled=0').run();
 a.equal((await f.req('/api/v1/intelligence/v2','GET',h,env)).status,401);a.equal(calls,14);
});

test('news images are relayed by saved story key only, to the owner only, and anything unexpected is refused',async t=>{
 const {importFeed,readerSnapshot}=require('../.build/apps/api/src/modules/intelligence/upstream/public-feeds');
 const jpeg=new Uint8Array(64);jpeg.set([0xff,0xd8,0xff,0xe0]);const picture='https://www.hindustantimes.com/ht-img/img/2026/12/22/550x309/court_1797.jpg';
 let calls=0,answer=()=>new Response(jpeg,{headers:{'Content-Type':'image/webp'}}),finalUrl=picture;
 const f=await fixture(t,true,true,true,async(url,init)=>{
  calls++;a.equal(url,picture);a.equal(init.redirect,'error');a.equal(init.credentials,'omit');a.deepEqual([...new Headers(init.headers).keys()],['accept']);
  const r=answer();Object.defineProperty(r,'url',{value:finalUrl});return r;
 });
 for(const n of ['0007_mvp_public_news_cache','0008_mvp_public_news_expansion'])f.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot/'+n+'.sql'),'utf8'));
 const {origin,ownerId,recipient,authorityEpoch,recoveryEpoch,configRevision}=f.config,validUntil=new Date(Date.now()+86400000).toISOString();
 const env={...f.env,PCC_PUBLIC_NEWS_POLICY:JSON.stringify({mode:'public-metadata-cache-v1',origin,ownerId,recipient,authorityEpoch,recoveryEpoch,configRevision,revision:1,validUntil})};
 const at=Date.now()-60000,observed=new Date(at).toISOString(),policy={source:'ht-india',revision:1,validUntil,display:true,store:true,firstPartyMetadataOnly:true,allowFetch:true,allowAI:false};
 const item=(id,title,image)=>'<item><title>'+title+'</title><link>https://www.hindustantimes.com/india-news/story-'+id+'.html</link><pubDate>'+new Date(at).toUTCString()+'</pubDate><media:content medium="image" url="'+image+'"/></item>';
 const batch=importFeed('ht-india','<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>'+item('101797829934101','Court orders survey','https://www.hindustantimes.com/ht-img/img/2026/12/22/1600x900/logo/court_1797.jpg')+item('101797829934102','Dam project approved','https://www.hindustantimes.com.evil.example/ht-img/img/2026/12/22/1600x900/logo/x.jpg')+'</channel></rss>',policy,observed,observed,()=>true);
 f.db.prepare('INSERT INTO pcc_public_news_cache VALUES(?,?,?,?)').run('ht-india',at,at+21600000,readerSnapshot(batch));
 const cb=await f.login(),h={Cookie:cookie(cb,'__Host-pcc-session'),'Sec-Fetch-Site':'same-origin'},base='/api/v1/intelligence/getNewsImage/',key='ht_101797829934101';
 const get=(k,headers=h,method='GET')=>f.req(base+k,method,headers,env);
 const items=(await (await f.req('/api/v1/intelligence/getNews','GET',h,env)).json()).data.briefing.data.items;
 a.deepEqual(items.map(x=>[x.id,x.image]).sort(),[['ht:101797829934101',key],['ht:101797829934102',undefined]]);
 // A renewed policy keeps what was saved under the earlier one, until that one's own date.
 const renewed={...env,PCC_PUBLIC_NEWS_POLICY:JSON.stringify({...JSON.parse(env.PCC_PUBLIC_NEWS_POLICY),revision:2,validUntil:new Date(Date.now()+2*86400000).toISOString()})};
 const kept=async()=>(await (await f.req('/api/v1/intelligence/getNews','GET',h,renewed)).json()).data.briefing.data?.items;a.deepEqual(await kept(),items);
 const save=policy=>f.db.prepare('UPDATE pcc_public_news_cache SET snapshot_json=?').run(readerSnapshot({...batch,policy}));
 save({...policy,validUntil:new Date(Date.now()-1).toISOString()});a.equal(await kept(),undefined);save(policy);
 a.equal((await get(key,{})).status,401);a.equal((await get(key,{...h,'Sec-Fetch-Site':'cross-site'})).status,403);a.notEqual((await get(key,h,'POST')).status,200);
 for(const k of ['ht_101797829934102','ht_999999999999999','https:%2F%2Fevil.example%2Fa.jpg',key+'?url=https://evil.example/a.jpg'])a.ok([400,404].includes((await get(k)).status),k);
 a.equal(calls,0,'no refused key reaches a publisher');
 const ok=await get(key);a.equal(ok.status,200);a.equal(ok.headers.get('Content-Type'),'image/jpeg','the bytes decide, not the label');a.equal(ok.headers.get('X-Content-Type-Options'),'nosniff');a.equal(ok.headers.get('Cache-Control'),'private, no-store');a.equal((await ok.arrayBuffer()).byteLength,64);
 const page=new TextEncoder().encode('<html><script>1</script></html>');
 for(const bad of [()=>new Response(page,{headers:{'Content-Type':'image/jpeg'}}),()=>new Response(jpeg,{headers:{'Content-Type':'text/html'}}),()=>new Response(jpeg,{status:500,headers:{'Content-Type':'image/jpeg'}}),()=>{const big=new Uint8Array(700*1024+1);big.set(jpeg);return new Response(big,{headers:{'Content-Type':'image/jpeg'}});},()=>{throw Error('redirected');}]){answer=bad;a.equal((await get(key)).status,404);}
 answer=()=>new Response(jpeg,{headers:{'Content-Type':'image/jpeg'}});finalUrl='https://evil.example/a.jpg';a.equal((await get(key)).status,404);
});

// Existing signed synthetic Pages fixture, file-backed SQLite, no live resource.
function ordinaryTasksFixture(f){
 f.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot/0004_mvp_write_storage.sql'),'utf8'));
 const {origin,ownerId,recipient,authorityEpoch,recoveryEpoch,configRevision}=f.config;
 f.db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(ownerId,recipient,null,null,authorityEpoch,recoveryEpoch,configRevision,0,1,1);
 f.env.PCC_OWNER_PRIMARY_TASKS_POLICY=JSON.stringify({mode:'owner-primary-tasks-v1',origin,ownerId,recipient,authorityEpoch,recoveryEpoch,configRevision,cursorKeyHex:'ab'.repeat(32)});
}
test('Pages ordinary policy and saved reference recover committed lost acknowledgement with no replay',async t=>{
 const f=await fixture(t,true,true,true),site=f.config.origin;
 const cb=await f.login(),session=cookie(cb,'__Host-pcc-session');a.ok(session);
 const h={Cookie:session},initial=(await (await f.req('/api/v1/me','GET',h)).json()).data;a.deepEqual(initial.capabilities,['intelligence','notes']);
 ordinaryTasksFixture(f);
 const active=(await (await f.req('/api/v1/me','GET',h)).json()).data;a.deepEqual(active.capabilities,['intelligence','productivity','notes']);a.equal(active.csrf,initial.csrf);
 const disabled={...f.env,PCC_OWNER_PRIMARY_TASKS_POLICY:'{}'};
 a.deepEqual((await (await f.req('/api/v1/me','GET',h,disabled)).json()).data.capabilities,['intelligence','notes']);
 a.notEqual((await f.req('/api/v1/tasks?limit=25','GET',h,disabled)).status,200);
 a.equal((await f.req('/api/v1/preferences','GET',h,disabled)).status,200);
 a.equal((await f.req('/api/v1/tasks?limit=25')).status,401);
 const {createProductivityClient}=require('../.build/apps/web/src/modules/productivity/client');
 const {prepareImport,attemptReference,exportMigration}=require('../.build/apps/web/src/modules/productivity/migration');
 const {recoverMigrationReference}=require('../.build/apps/web/src/modules/productivity/migration-recovery');
 const signal=new AbortController().signal,requests=[];
 function client(env=f.env){
  return createProductivityClient(()=>active.csrf,async(url,init)=>{
   const headers=new Headers(init.headers);headers.set('Cookie',session);if(init.method!=='GET')headers.set('Origin',site);
   requests.push([url,init.method,headers.get('Idempotency-Key')]);
   return f.req(url,init.method,headers,env,init.body);
  },()=>active.csrf);
 }
 const row={kind:'goal',title:'Synthetic migration recovery goal',due:null,priority:'normal',category:null};
 const plan=await prepareImport(client(),[row],signal),reference=attemptReference(plan),attempt=plan.attempts[0];a.ok(attempt);
 let lost=false;const DB={...f.env.DB,async batch(stmts){const result=await f.env.DB.batch(stmts);if(!lost&&stmts.some(s=>s.sql.startsWith('INSERT INTO tx_receipt('))){lost=true;throw Error('synthetic lost acknowledgement after commit');}return result;}};
 const {kind,...form}=row;await a.rejects(client({...f.env,DB}).create(kind,form,{key:attempt.createKey,signal}));a.equal(lost,true);
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_source').get().n,1);
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,1);
 a.equal(f.db.prepare("SELECT COUNT(*) n FROM tx_attempt WHERE state='open'").get().n,1);
 a.deepEqual((await (await f.req('/api/v1/productivity/write-status','GET',h)).json()).data,{writable:true});
 const fresh=client(),at=requests.length,checked=await recoverMigrationReference(fresh,reference,true,signal);
 a.equal(checked.length,1);a.equal(checked[0].create.kind,'goal');a.equal(checked[0].create.revision,1);a.equal(checked[0].rollback,null);a.equal(checked[0].rollbackChecked,true);
 a.deepEqual(requests.slice(at),[['/api/v1/productivity/reconcileProductivityMutation','POST',attempt.createKey],['/api/v1/productivity/reconcileProductivityMutation','POST',attempt.rollbackKey]]);
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,1);
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_source').get().n,1);
 a.deepEqual(JSON.parse((await exportMigration(fresh,signal)).json).records,[row]);
 a.deepEqual((await (await f.req('/api/v1/productivity/write-status','GET',h)).json()).data,{writable:true});
 f.db.prepare('UPDATE tx_authority SET enabled=0').run();
 a.equal((await f.req('/api/v1/preferences','GET',h)).status,200);
 a.equal((await f.req('/api/v1/tasks?limit=25','GET',h)).status,503);
 a.equal((await recoverMigrationReference(client(),reference,false,signal))[0].create,null);
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,1);
});
if(process.env.PCC_REVIEWED_CHROMIUM)test('built React Pages ordinary task and goal CRUD persists across reload; migration stays gated',{timeout:120000},async t=>{
 const {browserDashboard}=await import('../scripts/pages-dashboard-browser.mjs');
 const f=await fixture(t,true,true,true);ordinaryTasksFixture(f);
 f.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/optional/0016_bill_records.sql'),'utf8'));f.env.PCC_PRIVATE_DATA_KEY='ab'.repeat(32);
 await browserDashboard(f,cookie,{productivity:true});
});

// Follow-up: real signed Pages and file SQLite, not another provider.
test('ordinary Pages explicitly admitted bounded import and rollback preserve existing records and original receipts',async t=>{
 const f=await fixture(t,true,true,true),site=f.config.origin;ordinaryTasksFixture(f);
 const cb=await f.login(),session=cookie(cb,'__Host-pcc-session');a.ok(session);
 const h={Cookie:session},status=async(env=f.env)=>(await (await f.req('/api/v1/productivity/write-status','GET',h,env)).json()).data;
 const base=JSON.parse(f.env.PCC_OWNER_PRIMARY_TASKS_POLICY),env={...f.env,PCC_OWNER_PRIMARY_TASKS_POLICY:JSON.stringify({...base,migrationRecovery:true,dueReminders:true})};
 a.deepEqual(await status(),{writable:true});a.deepEqual(await status(env),{writable:true,migrationRecoveryReady:true});
 const rejected={...env,PCC_OWNER_PRIMARY_TASKS_POLICY:JSON.stringify({...base,migrationRecovery:false})};
 a.deepEqual((await (await f.req('/api/v1/me','GET',h,rejected)).json()).data.capabilities,['intelligence','notes']);
 const {csrf}=(await (await f.req('/api/v1/me','GET',h,env)).json()).data;
 const {createProductivityClient}=require('../.build/apps/web/src/modules/productivity/client');
 const {prepareImport,executeImport,rollbackImport,exportMigration}=require('../.build/apps/web/src/modules/productivity/migration');
 const signal=new AbortController().signal;
 let active=env;
 const client=createProductivityClient(()=>csrf,async(url,init)=>{
  const headers=new Headers(init.headers);headers.set('Cookie',session);
  if(init.method!=='GET')headers.set('Origin',site);
  return f.req(url,init.method,headers,active,init.body);
 },()=>csrf);
 const guarded={...client,create:async(k,form,attempt)=>{const x=await status(active);if(!attempt||x.writable!==true||x.migrationRecoveryReady!==true)throw Error('UNAVAILABLE');return client.create(k,form,attempt);},remove:async(item,attempt)=>{const x=await status(active);if(!attempt||x.writable!==true||x.migrationRecoveryReady!==true)throw Error('UNAVAILABLE');return client.remove(item,attempt);}};
 const existing={title:'Synthetic existing',due:null,priority:'normal',category:null};await client.create('task',existing);
 const rows=[{kind:'task',...existing},{kind:'task',title:'Synthetic added task',due:null,priority:'high',category:'Example'},{kind:'goal',title:'Synthetic added goal',due:null,priority:'normal',category:null}];
 const plan=await prepareImport(guarded,rows,signal);a.equal(plan.duplicates,1);a.equal(plan.adds.length,2);
 active=f.env;const refused=await executeImport(guarded,plan,signal);a.equal(refused.status,'unverified');a.equal(refused.confirmed.length,0);a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,1);
 // The test knows the denial occurred before any dispatch; production may not
 // infer that from an unavailable response. No original key is replayed.
 active=env;const selected=await prepareImport(guarded,rows,signal),result=await executeImport(guarded,selected,signal);
 a.equal(result.status,'complete');a.equal(result.confirmed.length,2);a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,3);
 a.equal(JSON.parse((await exportMigration(client,signal)).json).records.length,3);
 const rollback=await rollbackImport(guarded,result,signal);a.equal(rollback.status,'complete');a.equal(rollback.remaining.length,0);
 a.deepEqual(JSON.parse((await exportMigration(client,signal)).json).records,[rows[0]]);
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,5);
 a.equal(f.db.prepare("SELECT COUNT(*) n FROM tx_source WHERE json_extract(payload,'$.deleted')=1").get().n,2);
 f.db.prepare('UPDATE tx_authority SET enabled=0').run();
 a.deepEqual(await status(env),{writable:false,migrationRecoveryReady:false});
});
test('ordinary Pages milestone removal is revision-bound, preserves other milestones and retains original receipt',async t=>{
 const f=await fixture(t,true,true,true),site=f.config.origin;ordinaryTasksFixture(f);
 const cb=await f.login(),session=cookie(cb,'__Host-pcc-session');a.ok(session);
 const h={Cookie:session},me=(await (await f.req('/api/v1/me','GET',h)).json()).data;
 const {createProductivityClient}=require('../.build/apps/web/src/modules/productivity/client'),signal=new AbortController().signal;
 const client=createProductivityClient(()=>me.csrf,async(url,init)=>{const headers=new Headers(init.headers);headers.set('Cookie',session);if(init.method!=='GET')headers.set('Origin',site);return f.req(url,init.method,headers,f.env,init.body);},()=>me.csrf);
 const receipt=await client.create('goal',{title:'Synthetic milestone goal',due:null,priority:'normal',category:null});
 const current=async()=>{const x=await client.list('goal',null,signal);const item=x.items.find(x=>x.id===receipt.id);a.ok(item);return item;};
 await client.change(await current(),{op:'milestone',id:'first',title:'First',done:false});
 await client.change(await current(),{op:'milestone',id:'second',title:'Second',done:true});
 const before=await current(),key='remove-original';const removed=await client.change(before,{op:'milestone-remove',id:'first'},{key,signal});
 a.equal(removed.revision,before.revision+1);
 a.deepEqual((await current()).milestones,[{id:'second',title:'Second',done:true}]);
 const receipts=f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n;
 await a.rejects(client.change(before,{op:'milestone-remove',id:'second'}));
 await a.rejects(client.change(await current(),{op:'milestone-remove',id:'missing'}));
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,receipts);
 a.deepEqual(await client.reconcile({key,kind:'goal',method:'PATCH',id:receipt.id,expectedRevision:removed.revision},signal),removed);
 a.deepEqual((await current()).milestones,[{id:'second',title:'Second',done:true}]);
});

if(process.env.PCC_REVIEWED_CHROMIUM)test('built React daily briefing refreshes admitted deadlines and respects the public source cache',{timeout:120000},async t=>{
 const {FEEDS,readerFeedUrls}=require('../.build/apps/api/src/modules/intelligence/upstream/public-feeds');
 const {browserDashboard}=await import('../scripts/pages-dashboard-browser.mjs');
 const fetched=[];let failedSource=null;const f=await fixture(t,true,true,true,async(url,init)=>{
  fetched.push(url);a.equal(init.method,'GET');a.equal(init.redirect,'error');a.equal(init.credentials,'omit');a.equal(init.cache,'no-store');
  a.equal(new Headers(init.headers).has('Cookie'),false);a.equal(new Headers(init.headers).has('Authorization'),false);
  const now=new Date();let xml,type;
  // Further publishers' feeds are unavailable here, so only the three primary feeds give headlines.
  if(url.startsWith('https://www.thehindu.com/'))return new Response(null,{status:503});
  {
   const source=['ht-india','ht-world','ht-technology'].find(s=>FEEDS[s].url===url);a.ok(source);
   if(source===failedSource)return new Response(null,{status:503});
   const section=source==='ht-india'?'india-news':source==='ht-world'?'world-news':'technology';
   const base='https://www.hindustantimes.com/'+section+'/';
   const suffix=source==='ht-india'?'100':source==='ht-world'?'200':'300';
   const titles={'ht-india':['Synthetic High Court orders river survey','Synthetic RBI approves bank merger'],'ht-world':['Synthetic ceasefire treaty signed at summit','Synthetic earthquake kills 40 people in island chain'],'ht-technology':['Synthetic government approves semiconductor plan']};
   const item=(i)=>'<item><title>'+titles[source][i-1]+'</title><link>'+base+'headline-101797829934'+suffix+i+'.html?utm_source=rss</link><pubDate>'+now.toUTCString()+'</pubDate></item>';
   xml='<rss version="2.0"><channel>'+item(1)+(source==='ht-technology'?'':item(2))+'</channel></rss>';type='application/rss+xml';
  }
  const response=new Response(xml,{headers:{'Content-Type':type}});Object.defineProperty(response,'url',{value:url});return response;
 });
 ordinaryTasksFixture(f);
 f.env.PCC_OWNER_PRIMARY_TASKS_POLICY=JSON.stringify({...JSON.parse(f.env.PCC_OWNER_PRIMARY_TASKS_POLICY),dueReminders:true});
 for(const n of ['0007_mvp_public_news_cache','0008_mvp_public_news_expansion'])f.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot/'+n+'.sql'),'utf8'));
 const {origin,ownerId,recipient,authorityEpoch,recoveryEpoch,configRevision}=f.config;
 f.env.PCC_PUBLIC_NEWS_POLICY=JSON.stringify({mode:'public-metadata-cache-v1',origin,ownerId,recipient,authorityEpoch,recoveryEpoch,configRevision,revision:1,validUntil:new Date(Date.now()+86400000).toISOString()});
 await browserDashboard(f,cookie,{briefing:true,sourceCalls:()=>fetched.length});
 a.deepEqual(fetched.sort(),Object.keys(FEEDS).filter(s=>s.startsWith('ht-')).flatMap(s=>readerFeedUrls(s)).sort(),'each reader feed is fetched exactly once');
});

async function gatewayFixture(t){
 const {ownerPrimaryGatewayOnboarding}=await import('../scripts/owner-primary-onboarding.mjs');
 const f=await fixture(t,true,true,true);ordinaryTasksFixture(f);
 for(const n of ['0005_mvp_intelligence_review','0006_mvp_briefing_acquisition','0007_mvp_public_news_cache','0008_mvp_public_news_expansion'])f.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot/'+n+'.sql'),'utf8'));
 const owner=f.config.ownerId,recipient=f.config.recipient;
 a.equal(Number(f.db.prepare('UPDATE tx_authority SET enabled=0,reconciled=0 WHERE owner=? AND recipient=? AND enabled=1 AND reconciled=1').run(owner,recipient).changes),1);
 const atomic=sql=>{f.db.exec('BEGIN IMMEDIATE');try{f.db.exec(sql);f.db.exec('COMMIT');}catch(e){f.db.exec('ROLLBACK');throw e;}};
 atomic(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot/0009_mvp_gateway_primary.sql'),'utf8'));
 // Isolated synthetic authority only, not a production re-enable procedure.
 a.equal(Number(f.db.prepare('UPDATE tx_authority SET enabled=1,reconciled=1 WHERE owner=? AND recipient=? AND enabled=0 AND reconciled=0').run(owner,recipient).changes),1);
 const seed=ownerPrimaryGatewayOnboarding(f.env.PCC_PILOT_CONFIG);atomic(seed.initialiseGateway);
 a.equal(f.db.prepare(seed.verifyGateway).get().exact_gateway_initial_state,1);
 f.env.PCC_OWNER_PRIMARY_GATEWAY_POLICY=JSON.stringify({...JSON.parse(seed.policy),importEnabled:true}); // synthetic acceptance only
 return f;
}
if(process.env.PCC_REVIEWED_CHROMIUM)test('built React Pages ordinary Gateway category, application and shortcut persistence across reload',{timeout:120000},async t=>{
 const {browserDashboard}=await import('../scripts/pages-dashboard-browser.mjs');
 await browserDashboard(await gatewayFixture(t),cookie,{gateway:true});
});
// Whole signed requests, so the session checks around each handler are counted too.
test('Applications saves, stars, page reads and scope checks stay within their D1 round trips',async t=>{
 const f=await gatewayFixture(t),session=cookie(await f.login(),'__Host-pcc-session'),h={Cookie:session};
 const me=(await (await f.req('/api/v1/me','GET',h)).json()).data,write={...h,Origin:f.config.origin,'X-CSRF-Token':me.csrf,'Content-Type':'application/json'};
 const measured=async(label,cap,...request)=>{const from=f.d1Calls(),r=await f.req(...request),used=f.d1Calls()-from;a.equal(r.status,200,label);console.log('PCC_GATEWAY_D1_CALLS '+label+'='+used);a.ok(used<=cap,label+' used '+used);return (await r.json()).data;};
 const save=(label,cap,path,method,key,body,extra={})=>measured(label,cap,'/api/v1/launcher/'+path,method,{...write,'Idempotency-Key':key,...extra},f.env,JSON.stringify(body));
 const category=(await save('create',8,'categories','POST','cat-1',{label:'Reference',order:0})).snapshot.projection.categories[0];
 const link=(await save('create',8,'links','POST','link-1',{label:'Example',url:'https://example.invalid/',order:0,categoryId:category.id})).snapshot.projection.links[0];
 const page=await measured('page',7,'/api/v1/launcher/getApplications','GET',h);a.equal(page.directory.projection.links.length,1);
 a.equal((await save('star',8,'shortcuts','PUT','pin-1',{kind:'toggle-favourite',link:{id:link.id,revision:1}},{'If-Match':'"'+page.shortcuts.preferences.revision+'"'})).outcome,'committed');
 a.equal((await save('edit',8,'links/'+link.id,'PATCH','edit-1',{label:'Edited',url:'https://example.invalid/',order:0,categoryId:category.id},{'If-Match':'"1"'})).outcome,'committed');
 a.deepEqual(await measured('scope',3,'/api/v1/launcher/scope','GET',h),page.directory.scope);
 // The one scope read still answers only for a current session, scope and write authority.
 const refused=async(sql,undo)=>{f.db.exec(sql);a.notEqual((await f.req('/api/v1/launcher/scope','GET',h)).status,200,sql);if(undo){f.db.exec(undo);a.equal((await f.req('/api/v1/launcher/scope','GET',h)).status,200);}};
 await refused('UPDATE tx_authority SET enabled=0','UPDATE tx_authority SET enabled=1');await refused('UPDATE app_owner_scope SET enabled=0','UPDATE app_owner_scope SET enabled=1');await refused('UPDATE auth_session SET revoked=1');
});
// The Applications and planner handlers with the real session and scope lookup, not a stand-in for it.
test('access withdrawn at any point of an Applications or planner save is refused by a later check',async t=>{
 const f=await gatewayFixture(t),h={Cookie:cookie(await f.login(),'__Host-pcc-session')},{csrf}=await (await f.req('/api/v1/auth/session','GET',h)).json();
 let trips=0,after=0,withdraw='';const DB={...f.env.DB,async batch(stmts){const out=await f.env.DB.batch(stmts);if(++trips===after)f.db.exec('UPDATE '+withdraw);return out;}};
 const save=async(path,body)=>{trips=0;const r=await f.req(path,'POST',{...h,Origin:f.config.origin,'X-CSRF-Token':csrf,'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},{...f.env,DB},JSON.stringify(body));return {ok:r.ok,...await r.json()};};
 // `stored` is the trip that saves. Without withdrawn access every trip is made: the exact count shows that no check is missing.
 for(const [path,body,table,stored,total,saved] of [['/api/v1/launcher/categories',{label:'Synthetic',order:0},"gateway_directory_rows",4,5,x=>x.data?.outcome==='committed'||x.data?.snapshot!==undefined],
  ['/api/v1/tasks',{title:'Synthetic',due:null,priority:'normal',category:null},"tx_source WHERE kind='task'",5,8,x=>x.ok||x.data!==undefined||x.item!==undefined]]){
  const count=()=>f.db.prepare('SELECT COUNT(*) n FROM '+table).get().n;
  after=0;a.equal(saved(await save(path,body)),true,path);a.equal(trips,total,path);
  for(const [off,on] of [['auth_session SET revoked=1','auth_session SET revoked=0'],['app_owner_scope SET enabled=0','app_owner_scope SET enabled=1']])for(after=1;after<total;after++){
   const before=count(),name=path+' '+off+' after trip '+after;withdraw=off;
   a.equal(saved(await save(path,body)),false,name);a.equal(count()-before,after<stored?0:1,name);
   // An interrupted planner save stays open by design. Clear it, so the next case starts clean.
   f.db.exec('UPDATE '+on+";DELETE FROM tx_attempt WHERE state='open'");
  }
 }
});

// The same composition as the live site, with every optional table. A remembered computer's session is an
// ordinary row, but reads check it in different ways: in a statement of their own, inside the read, or both.
test('a remembered computer reads every page until it is cancelled, and a cancel during a request is refused',async t=>{
 const f=await gatewayFixture(t),site=f.config.origin,visit={'Sec-Fetch-Site':'none','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'};
 for(const n of ['0011_private_records','0012_wellness_records','0015_gateway_link_icons','0016_bill_records','0017_remembered_browsers','0018_wellness_workouts','0019_task_sealing','0020_task_email_slot','0021_page_records'])f.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/optional/'+n+'.sql'),'utf8'));
 f.env.PCC_PRIVATE_DATA_KEY='ab'.repeat(32);f.env.PCC_OWNER_PRIMARY_TASKS_POLICY=JSON.stringify({...JSON.parse(f.env.PCC_OWNER_PRIMARY_TASKS_POLICY),dueReminders:true});
 const owner={Cookie:cookie(await f.login(),'__Host-pcc-session')},post=(h,csrf)=>({...h,Origin:site,'X-CSRF-Token':csrf,'Content-Type':'application/json'}),{csrf}=await (await f.req('/api/v1/auth/session','GET',owner)).json();
 const jar=new Map(),open=async(p,method='GET',h=visit)=>{const r=await f.req(p,method,{...h,Cookie:[...jar].map(x=>x.join('=')).join('; ')});for(const line of r.headers.getSetCookie()){const [,name,value]=/^([^=]+)=([^;]*)/.exec(line);jar.set(name,value);}return r;};
 const made=await f.req('/api/v1/access/create','POST',post(owner,csrf),f.env,JSON.stringify({name:'Sample Person'}));a.equal(made.status,200);
 await open((await made.json()).data.link);a.equal((await open('/join','POST',{Origin:'null','Sec-Fetch-Site':'same-origin','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'})).status,303);a.equal((await open('/')).status,303);
 const h={Cookie:'__Host-pcc-session='+jar.get('__Host-pcc-session')},me=(await (await f.req('/api/v1/me','GET',h)).json()).data;a.equal(me.remembered,true);
 const live=on=>f.db.exec('UPDATE auth_session SET revoked='+(on?0:1)+" WHERE session_id GLOB 'rb_*'"),rows=()=>['page_record','bill_record','wellness_profile'].map(x=>f.db.prepare('SELECT COUNT(*) n FROM '+x).get().n).join();
 // Cancels after the given trip. From then on no trip may store anything.
 let trips=0,after=0;const DB={...f.env.DB,async batch(stmts){const before=rows(),late=after>0&&trips>=after;trips++;const out=await f.env.DB.batch(stmts);if(late)a.equal(rows(),before,'stored after the cancel');if(trips===after)live(false);return out;}},env={...f.env,DB};
 const ask=(p,cancelAfter,body,method='POST')=>{trips=0;after=cancelAfter;return body?f.req(p,method,{...post(h,me.csrf),'Idempotency-Key':crypto.randomUUID()},env,JSON.stringify(body)):f.req(p,'GET',p==='/'?{...h,...visit}:h,env);};
 // The save-status answers 200 to everyone it knows, and says itself that saving is not possible.
 const refused=async(r,name)=>{const text=await r.text();a.ok(r.status>=400||JSON.parse(text).data.writable===false,name+' '+r.status);};
 // A save cancelled after it was stored is answered as unconfirmed. Its record would stop the next try.
 const clear=()=>f.db.exec('DELETE FROM page_record;DELETE FROM bill_record;DELETE FROM wellness_profile');
 const every=async(p,ok,body,method)=>{for(let k=1;k<20;k++){const r=await ask(p,k,body,method);if(trips<=k){a.equal(r.status,ok,p);live(true);return;}await refused(r,p+' cancelled after trip '+k);live(true);if(body)clear();}a.fail(p);};
 const save=async(p,ok,body,method)=>every('/api/v1/'+p,ok,body,method);
 await save('library/outings',201,{id:crypto.randomUUID(),content:{v:3,title:'Synthetic',kind:'day',date:'2020-01-02',end:null,who:'',again:null,note:'',places:[],details:[],money:[]}});
 await save('library/festivals',201,{hidden:['christmas']});
 await save('library/expenses',201,{id:'20270100-0000-4000-8000-000000000000',content:{v:1,month:'2027-01',entries:[['tea',4,2000,'','gro','need','upi','Synthetic','']]}});
 await save('health/wellness',200,{command:'save-profile',profileId:null,slot:1,name:'Synthetic',expected:0},'PUT');
 const profile=(await (await ask('/api/v1/health/wellness',0)).json()).data.profiles[0].id;
 const api=['auth/session','preferences','home','weather','google-calendar','github-attention','backup-status','intelligence/v2','intelligence/calendar','tasks','goals','productivity/getDailyPriorities','productivity/write-status','launcher/getApplications','launcher/scope','launcher/directory','launcher/shortcuts',
  'library/notes','library/prompts','library/task-notes','library/bills','library/bills/summary','library/festivals','library/outings','library/learning','library/expenses','health/wellness','health/wellness/'+profile+'/workouts'].map(x=>'/api/v1/'+x);
 for(const p of api){await every(p,200);live(false);a.equal((await ask(p,0)).status,401,p);live(true);}
 // The task email answers to its own token alone, and that token opens nothing else.
 const mail='/api/v1/scheduler/task-digest',token='cd'.repeat(32),bearer={Authorization:'Bearer '+token},mailEnv={...f.env,PCC_TASK_EMAIL_SCHEDULER_TOKEN:token,PCC_TASK_EMAIL_SENDER:'sender@example.test',PCC_TASK_EMAIL_APP_PASSWORD:'abcdefghijklmnop',PCC_TASK_EMAIL_RECIPIENT:'owner@example.test'};
 a.equal((await f.req(mail,'POST',post(h,me.csrf),mailEnv)).status,404);a.notEqual((await f.req(mail,'POST',bearer,mailEnv)).status,404);for(const p of ['tasks','access'])a.equal((await f.req('/api/v1/'+p,'GET',bearer,mailEnv)).status,401);
 // The app itself: without a live session the answer is the sign-in page.
 const app='synthetic pilot asset',page=async cancelAfter=>(await ask('/',cancelAfter)).text();
 a.equal(await page(0),app);const total=trips;for(let k=1;k<total;k++){a.notEqual(await page(k),app);live(true);}live(false);a.notEqual(await page(0),app);
 // Just after a renewal an older secret only has to try again. That page must reach the person through this entry.
 f.db.prepare('UPDATE auth_remembered_browser SET rotated_at=?').run(Date.now());const busy=jar.get('__Host-pcc-remembered').slice(0,33)+'0'.repeat(64);
 const wait=await f.req('/','GET',{...visit,Cookie:'__Host-pcc-remembered='+busy});a.equal(wait.status,429);a.match(await wait.text(),/Wait a minute.*href="\/">Try again/s);
});

test('ordinary signed productivity survives logout and new sign-in with deadlines, milestones and due reminders',async t=>{
 const f=await fixture(t,true,true,true),site=f.config.origin;ordinaryTasksFixture(f);
 f.env.PCC_OWNER_PRIMARY_TASKS_POLICY=JSON.stringify({...JSON.parse(f.env.PCC_OWNER_PRIMARY_TASKS_POLICY),dueReminders:true});
 const {createProductivityClient}=require('../.build/apps/web/src/modules/productivity/client');
 const signal=new AbortController().signal;
 let session,csrf;
 async function signIn(){
  const cb=await f.login();session=cookie(cb,'__Host-pcc-session');a.ok(session);
  const status=await f.req('/api/v1/auth/session','GET',{Cookie:session});a.equal(status.status,200);csrf=(await status.json()).csrf;a.ok(csrf);
  const write=await f.req('/api/v1/productivity/write-status','GET',{Cookie:session});a.equal(write.status,200);a.equal((await write.json()).data.writable,true);
 }
 function client(){const key=csrf,token=session;return createProductivityClient(()=>key,async(url,init)=>{
  const headers=new Headers(init.headers);headers.set('Cookie',token);if(init.method!=='GET')headers.set('Origin',site);return f.req(url,init.method,headers,f.env,init.body);
 },()=>key);}
 async function item(c,kind,id){const page=await c.list(kind,null,signal),result=page.items.find(x=>x.id===id);a.ok(result);return result;}
 async function dueIds(){const r=await f.req('/api/v1/notifications?limit=25','GET',{Cookie:session});a.equal(r.status,200);const d=(await r.json()).data;a.equal(d.mode,'derived-due-v1');return d.items.map(x=>x.id);}
 await signIn();let c=client();const overdue=new Date(Date.now()-86400000).toISOString(),future=new Date(Date.now()+3*86400000).toISOString();
 const task=await c.create('task',{title:'Synthetic task',due:overdue,priority:'high',category:'Fixture'});
 const goal=await c.create('goal',{title:'Synthetic goal',due:overdue,priority:'normal',category:null});
 a.deepEqual(new Set(await dueIds()),new Set([task.id,goal.id]));
 await c.change(await item(c,'task',task.id),{op:'edit',title:'Synthetic edited task',due:overdue,priority:'normal',category:null});
 await c.change(await item(c,'goal',goal.id),{op:'milestone',id:'fixture-milestone',title:'First',done:false});
 await c.change(await item(c,'goal',goal.id),{op:'milestone',id:'fixture-milestone',title:'Renamed',done:true});
 await c.change(await item(c,'task',task.id),{op:'complete'});a.deepEqual(await dueIds(),[goal.id]);
 const oldSession=session,oldCsrf=csrf;
 a.equal((await f.req('/api/v1/auth/logout','POST',{Cookie:session,Origin:site,'X-CSRF-Token':csrf})).status,204);
 a.equal((await f.req('/api/v1/tasks?limit=25','GET',{Cookie:oldSession})).status,401);
 await signIn();a.notEqual(session,oldSession);a.notEqual(csrf,oldCsrf);c=client();
 const t1=await item(c,'task',task.id);a.equal(t1.title,'Synthetic edited task');a.equal(t1.status,'complete');a.equal(t1.due,overdue);a.equal(t1.revision,3);
 const g1=await item(c,'goal',goal.id);a.deepEqual(g1.milestones,[{id:'fixture-milestone',title:'Renamed',done:true}]);a.equal(g1.revision,3);a.deepEqual(await dueIds(),[goal.id]);
 const stale=await f.req('/api/v1/tasks/'+task.id,'PATCH',{Cookie:session,Origin:site,'X-CSRF-Token':oldCsrf,'Idempotency-Key':'old-csrf','If-Match':'"3"','Content-Type':'application/json'},f.env,JSON.stringify({op:'reopen'}));a.notEqual(stale.status,200);
 await c.change(t1,{op:'reopen'});a.deepEqual(new Set(await dueIds()),new Set([task.id,goal.id]));
 await c.change(await item(c,'task',task.id),{op:'edit',title:'Synthetic edited task',due:future,priority:'normal',category:null});a.deepEqual(await dueIds(),[goal.id]);
 await c.change(g1,{op:'milestone-remove',id:'fixture-milestone'});a.deepEqual((await item(c,'goal',goal.id)).milestones,[]);
 await c.remove(await item(c,'task',task.id));await c.remove(await item(c,'goal',goal.id));
 a.deepEqual((await c.list('task',null,signal)).items,[]);a.deepEqual((await c.list('goal',null,signal)).items,[]);a.deepEqual(await dueIds(),[]);
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,11);
 a.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[]);
});
test('a planner save takes three requests, stays within its D1 trip cap and returns the item it stored',async t=>{
 const f=await fixture(t,true,true,true),site=f.config.origin;ordinaryTasksFixture(f);
 const h={Cookie:cookie(await f.login(),'__Host-pcc-session')},signal=new AbortController().signal;
 // The browser's own session client and scoped transports, so every request of a save is counted.
 let sent=[];const transport=async(url,init)=>{sent.push(init.method);const headers=new Headers(init.headers);headers.set('Cookie',h.Cookie);if(init.method!=='GET')headers.set('Origin',site);return f.req(url,init.method,headers,f.env,init.body);};
 const session=require('../.build/apps/web/src/modules/workspace/session-client').createSessionClient(transport);t.after(()=>session.dispose());await session.verify();
 const key=session.getSnapshot().instanceKey,{createHomeProductivityClient}=require('../.build/apps/web/src/modules/productivity/quick-add');
 const client=createHomeProductivityClient(session,key,()=>{},transport,()=>true);
 const used={},count=async(name,work)=>{sent=[];const start=f.d1Calls(),result=await work();used[name]=f.d1Calls()-start;return result;};
 const save=async(name,method,work)=>{let stored;const receipt=await count(name,()=>work({key:crypto.randomUUID(),signal,saved:x=>{stored=x;}}));a.deepEqual(sent,['GET',method,'GET'],name);return {receipt,stored};};
 const added=await save('add','POST',x=>client.create('task',{title:'Synthetic',due:'2027-01-05T18:29:59.999Z',priority:'normal',category:'Home',repeat:'day/1//'},x)),{id}=added.receipt;
 a.deepEqual(added.stored,await count('item',()=>client.get('task',id,signal)));
 // Two saves in a row, each from the reply to the one before. A ticked repeat is open on its next date.
 const ticked=(await save('tick','PATCH',x=>client.change(added.stored,{op:'complete'},x))).stored;
 a.deepEqual([ticked.revision,ticked.status,ticked.due],[2,'open','2027-01-06T18:29:59.999Z']);
 const {title,due,priority,category}=ticked,edited=(await save('edit','PATCH',x=>client.change(ticked,{op:'edit',title:title+' again',due,priority,category,repeat:'day/1//'},x))).stored;
 a.equal(edited.revision,3);a.deepEqual((await count('list',()=>client.list('task',null,signal))).items,[edited]);
 // An older copy is refused for certain, and nothing is written or left unsettled.
 const receipts=()=>f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,before=receipts();
 await a.rejects(client.change(ticked,{op:'complete'}),{reason:'changed'});a.equal(receipts(),before);
 a.equal((await save('delete','DELETE',x=>client.remove(edited,x))).stored,undefined);
 a.equal((await (await count('status',()=>f.req('/api/v1/productivity/write-status','GET',h))).json()).data.writable,true);
 console.log('PCC_PLANNER_D1_CALLS='+JSON.stringify(used));
 for(const [name,cap] of Object.entries({add:15,tick:15,edit:15,delete:15,item:10,list:10,status:6}))a.ok(used[name]<=cap,name);
});
test('productivity dispatch performs one fresh status check per batch row, none for an ordinary save, and no automatic replay',async()=>{
 const {decodeProductivityWriteStatus:decode,createProductivityDispatch:dispatch}=require('../.build/apps/web/src/modules/productivity/client');
 a.deepEqual(decode({writable:true,migrationRecoveryReady:true}),{writable:true,migration:true});a.equal(decode({writable:false,migrationRecoveryReady:true}),null);a.equal(decode({writable:true,extra:true}),null);
 let status={writable:true,migration:true},checks=0,writes=0,reads=0,denials=0,lose=0,failWrite=false,refuse=false;const {WriteRefused}=require('../.build/apps/web/src/core/scoped-write');
 const gate={enabled:true,migration:true},signal=new AbortController().signal;
 const options={read:async()=>{reads++;return Response.json({})},write:async()=>{writes++;if(refuse)throw new WriteRefused('blocked');if(failWrite)throw Error('lost acknowledgement');return Response.json({})},check:async()=>{checks++;return status},current:()=>gate,deny:()=>{denials++;gate.enabled=false;gate.migration=false},loseMigration:()=>{lose++;gate.migration=false}};
 const one=dispatch(options),batch=dispatch(options,true),post={method:'POST',signal};
 await one('/api/v1/tasks',post);a.equal(checks,0);a.equal(writes,1);
 await batch('/api/v1/goals',post);a.equal(checks,1);a.equal(writes,2);
 await batch('/api/v1/goals?limit=25',{method:'GET',signal});a.equal(reads,1);a.equal(checks,1);
 status={writable:true,migration:false};await a.rejects(batch('/api/v1/goals',post));a.equal(checks,2);a.equal(writes,2);a.equal(lose,1);a.equal(gate.enabled,true);
 refuse=true;await a.rejects(one('/api/v1/tasks',post),{reason:'blocked'});a.deepEqual([checks,writes,denials],[2,3,0],'a certain refusal leaves the planner usable');refuse=false;
 failWrite=true;await a.rejects(one('/api/v1/tasks',post));a.equal(checks,2);a.equal(writes,4);a.equal(denials,1);
 failWrite=false;await one('/api/v1/productivity/reconcile',post);a.equal(checks,2);a.equal(writes,5);
 await a.rejects(one('/api/v1/tasks',post));a.equal(checks,2);a.equal(writes,5);
});

const {classifyDeadline,decodeDailyPriorities,projectDailyPriorities,DAILY_PRIORITIES_PATH}=require('../.build/packages/shared-core/daily-overview');
test('daily priorities projection uses exact IST boundaries, complete bounded counts and actual goal deadlines',()=>{
 const now=Date.parse('2026-12-21T12:00:00.000Z'),instant=ms=>new Date(ms).toISOString(),day=86400000;
 const item=(id,delta,extra={})=>({id,kind:'task',title:'Synthetic '+id,due:delta===null?null:instant(now+delta),priority:'normal',status:'open',deleted:false,milestones:[],...extra});
 a.equal(classifyDeadline(instant(now-1),now),'overdue');a.equal(classifyDeadline(instant(now),now),'today');
 a.equal(classifyDeadline('2026-12-21T18:29:59.999Z',now),'today');a.equal(classifyDeadline('2026-12-21T18:30:00.000Z',now),'upcoming');
 a.equal(classifyDeadline('2026-12-28T18:29:59.999Z',now),'upcoming');a.equal(classifyDeadline('2026-12-28T18:30:00.000Z',now),'later');
 const rows=[item('past',-1),item('today',1),item('future',day),item('complete',-1,{status:'complete'}),item('deleted',-1,{deleted:true}),item('undated',null),item('later',8*day),item('goal',day,{kind:'goal',milestones:[{id:'a',title:'Done',done:true},{id:'b',title:'Next',done:false},{id:'c',title:'Later',done:false}]})];
 const x=projectDailyPriorities(rows,now);a.deepEqual([x.overdue.total,x.today.total,x.upcoming.total],[1,1,2]);a.deepEqual(x.milestones.items,[{goalId:'goal',goalTitle:'Synthetic goal',goalDue:instant(now+day),milestoneId:'b',title:'Next',remaining:2}]);
 const full=projectDailyPriorities(Array.from({length:400},(_,i)=>item('r'+i,-day,{kind:i<200?'task':'goal'})),now);a.equal(full.overdue.total,400);a.equal(full.overdue.items.length,4);
 // Goals and tasks with a checklist name their first step, and no more steps than an open page of an earlier release accepts.
 const steps=projectDailyPriorities(Array.from({length:400},(_,i)=>item('r'+i,-1-i,{revision:1,kind:i%2?'goal':'task',milestones:[{id:'a',title:'Step',done:false}]})),now,3);
 a.deepEqual([steps.milestones.total,steps.milestones.items[0].goalId,steps.milestones.items[1].goalId],[200,'r399','r398']);a.deepEqual(decodeDailyPriorities(JSON.parse(JSON.stringify(steps))),steps);
 a.throws(()=>projectDailyPriorities(Array.from({length:401},(_,i)=>item('r'+i,1)),now));a.throws(()=>projectDailyPriorities([],NaN));
});
test('signed Pages daily priorities uses current persistent records, not a write or independent provider',async t=>{
 const f=await fixture(t,true,true,true),site=f.config.origin;ordinaryTasksFixture(f);
 const cb=await f.login(),session=cookie(cb,'__Host-pcc-session');a.ok(session);
 const h={Cookie:session},csrf=(await (await f.req('/api/v1/auth/session','GET',h)).json()).csrf;
 const {createProductivityClient}=require('../.build/apps/web/src/modules/productivity/client'),signal=new AbortController().signal;
 const client=createProductivityClient(()=>csrf,async(url,init)=>{const headers=new Headers(init.headers);headers.set('Cookie',session);if(init.method!=='GET')headers.set('Origin',site);return f.req(url,init.method,headers,f.env,init.body);},()=>csrf);
 const past=new Date(Date.now()-86400000).toISOString(),future=new Date(Date.now()+86400000).toISOString();
 const task=await client.create('task',{title:'Synthetic overdue',due:past,priority:'high',category:null});
 const goal=await client.create('goal',{title:'Synthetic goal',due:future,priority:'normal',category:null});
 const g=(await client.list('goal',null,signal)).items.find(x=>x.id===goal.id);
 await client.change(g,{op:'milestone',id:'next',title:'Synthetic next',done:false});
 const receipts=f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n;
 const read=async()=>{const r=await f.req(DAILY_PRIORITIES_PATH,'GET',h);a.equal(r.status,200);return (await r.json()).data;};
 const x=await read();a.equal(x.overdue.total,1);a.equal(x.overdue.items[0].id,task.id);a.equal(x.upcoming.total,1);a.equal(x.milestones.items[0].milestoneId,'next');a.equal(x.milestones.items[0].goalDue,future);
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,receipts);
 a.notEqual((await f.req(DAILY_PRIORITIES_PATH)).status,200);a.notEqual((await f.req(DAILY_PRIORITIES_PATH+'?limit=25','GET',h)).status,200);
 a.notEqual((await f.req(DAILY_PRIORITIES_PATH,'POST',{...h,Origin:site,'X-CSRF-Token':csrf})).status,200);
 const t1=(await client.list('task',null,signal)).items.find(x=>x.id===task.id);await client.change(t1,{op:'complete'});a.equal((await read()).overdue.total,0);
 // A page asks for the form it can read; without the header the first is unchanged.
 const {DAILY_PRIORITIES_FORM}=require('../.build/packages/shared-core/daily-overview'),form=(await (await f.req(DAILY_PRIORITIES_PATH,'GET',{...h,[DAILY_PRIORITIES_FORM]:'2'})).json()).data;
 a.equal((await read()).mode,'daily-priorities-v1');a.deepEqual(decodeDailyPriorities(form),form);a.deepEqual([form.done.total,form.done.items[0].id,form.done.items[0].revision],[1,task.id,2]);
 const whole=(await (await f.req(DAILY_PRIORITIES_PATH,'GET',{...h,[DAILY_PRIORITIES_FORM]:'3'})).json()).data;a.deepEqual(whole,{...form,mode:'daily-priorities-v3',observedAt:whole.observedAt});
 // Bounded D1 round trips for a full first page of both kinds, within the client timeout.
 const add=(kind,n)=>{const id='bulk-'+String(n).padStart(3,'0'),key=JSON.stringify([f.config.ownerId,kind,id]),stamp=new Date(Date.now()-1000).toISOString();
  f.db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').run(key,f.config.ownerId,kind,id,1,null,JSON.stringify({ownerScope:f.config.ownerId,id,kind,title:'Synthetic '+id,due:past,priority:'normal',category:null,status:'open',deleted:false,revision:1,createdAt:stamp,updatedAt:stamp,generation:null,milestones:[]}));
  f.db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(key,f.config.ownerId,f.config.recipient,1,1);};
 for(let i=0;i<74;i++){add('task',i);add('goal',i);}
 const start=f.d1Calls();a.equal((await read()).overdue.total,148);const used=f.d1Calls()-start;console.log('PCC_PRIORITIES_D1_CALLS='+used);a.ok(used<=8);
 // A mutation between pages, or an attempt that contradicts its receipt, still denies the whole summary.
 for(let i=74;i<100;i++)add('task',i);a.equal((await read()).overdue.total,174);
 let pages=0;const racing={...f.env,DB:{...f.env.DB,async batch(stmts){const out=await f.env.DB.batch(stmts);if(stmts.some(s=>s.sql.includes('LEFT JOIN tx_source s'))&&++pages===1)f.db.prepare('UPDATE tx_authority SET mutation_epoch=mutation_epoch+1').run();return out;}}};
 a.equal((await f.req(DAILY_PRIORITIES_PATH,'GET',h,racing)).status,503);a.equal(pages,2);
 const attempt=f.db.prepare("SELECT receipt_key FROM tx_attempt WHERE state='committed' LIMIT 1").get().receipt_key;
 f.db.prepare("UPDATE tx_attempt SET state='open',execution_used=0 WHERE receipt_key=?").run(attempt);a.equal((await f.req(DAILY_PRIORITIES_PATH,'GET',h)).status,503);
 f.db.prepare("UPDATE tx_attempt SET state='committed',execution_used=1 WHERE receipt_key=?").run(attempt);a.equal((await read()).overdue.total,174);
 f.db.prepare('UPDATE tx_authority SET enabled=0').run();a.notEqual((await f.req(DAILY_PRIORITIES_PATH,'GET',h)).status,200);
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,receipts+1);
});

test('descriptive controller aliases share actual signed Pages scope, ordinary storage and receipts',async t=>{
 const f=await fixture(t,true,true,true),site=f.config.origin;ordinaryTasksFixture(f);
 const cb=await f.login(),session=cookie(cb,'__Host-pcc-session');a.ok(session);
 const headers={Cookie:session},legacySession=await f.req('/api/v1/me','GET',headers),namedSession=await f.req('/api/v1/session/getSessionScope','GET',headers);a.equal(legacySession.status,200);a.equal(namedSession.status,200);const me=(await legacySession.json()).data;a.deepEqual((await namedSession.json()).data,me);
 const legacyPrefs=await f.req('/api/v1/preferences','GET',headers),namedPrefs=await f.req('/api/v1/preferences/getPreferences','GET',headers);a.equal(legacyPrefs.status,200);a.equal(namedPrefs.status,200);a.deepEqual(await legacyPrefs.json(),await namedPrefs.json());
 const writeHeaders={...headers,Origin:site,'X-CSRF-Token':me.csrf,'Idempotency-Key':'fixture-named-task','Content-Type':'application/json'},form=JSON.stringify({title:'Synthetic named task',due:null,priority:'normal',category:null});
 const invalid=await f.req('/api/v1/productivity/addTask','GET',headers);a.equal(invalid.status,405);a.equal(invalid.headers.get('Allow'),'POST');
 a.notEqual((await f.req('/api/v1/productivity/addTask','POST',{...writeHeaders,'X-CSRF-Token':'invalid'},f.env,form)).status,201);
 const created=await f.req('/api/v1/productivity/addTask','POST',writeHeaders,f.env,form);a.equal(created.status,201);const receipt=(await created.json()).data;
 const before=f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n;const repeat=await f.req('/api/v1/tasks','POST',writeHeaders,f.env,form);a.notEqual(repeat.status,201);a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,before);
 const legacy=await f.req('/api/v1/tasks?limit=25','GET',headers),named=await f.req('/api/v1/productivity/getTasks?limit=25','GET',headers);a.equal(legacy.status,200);a.equal(named.status,200);a.deepEqual(await legacy.json(),await named.json());
 const item=await f.req('/api/v1/productivity/getTask/'+receipt.id,'GET',headers);a.equal(item.status,200);
 a.notEqual((await f.req('/api/v1/productivity/getTask','GET',headers)).status,200);a.notEqual((await f.req('/api/v1/productivity/getTasks?unexpected=1','GET',headers)).status,200);a.notEqual((await f.req('/api/v1/productivity/getTasks')).status,200);
});

test('private owner presentation only on signed matching scope, neutral fallback on invalid or absent configuration',async t=>{const f=await fixture(t,true,true,true),site=f.config.origin;const name='Sample Owner',profile={mode:'owner-presentation-v1',origin:site,owner:f.config.ownerId,recipient:f.config.recipient,configRevision:f.config.configRevision,displayName:name};f.env.PCC_OWNER_PRESENTATION=JSON.stringify(profile);const unauth=await f.req('/');a.ok(!(await unauth.text()).includes(name));a.equal((await f.req('/api/v1/me')).status,401);const cb=await f.login(),session=cookie(cb,'__Host-pcc-session'),h={Cookie:session};const read=async env=>{const r=await f.req('/api/v1/me','GET',h,env);a.equal(r.status,200);a.match(r.headers.get('Cache-Control'),/no-store/);return (await r.json()).data;};const full=await read(f.env);a.equal(full.displayName,name);for(const cfg of [undefined,JSON.stringify({...profile,owner:'foreign'}),JSON.stringify({...profile,recipient:'foreign'}),JSON.stringify({...profile,configRevision:2}),JSON.stringify({...profile,displayName:'<script>'}),JSON.stringify({...profile,extra:true})]){const data=await read({...f.env,PCC_OWNER_PRESENTATION:cfg});a.equal(Object.hasOwn(data,'displayName'),false);a.equal(data.csrf,full.csrf);a.deepEqual(data.capabilities,full.capabilities);}f.db.prepare('UPDATE app_owner_scope SET enabled=0').run();a.equal((await f.req('/api/v1/me','GET',h)).status,401);});
test('weather is owner-only, sends only a coarse area to one fixed address and survives bad settings and replies',async t=>{
 const {decodeWeather,weatherOutlook}=require('../.build/packages/shared-core/weather'),seen=[];let reply=forecastReply;
 const f=await fixture(t,true,true,true,null,(input,_body,init)=>{seen.push({url:new URL(input),init});return reply(input);}),path='/api/v1/weather',setting={mode:'weather-location-v1',label:'Sample Area',latitude:10.123,longitude:-20.5};
 a.equal((await f.req(path)).status,401);const h={Cookie:cookie(await f.login(),'__Host-pcc-session'),'CF-Connecting-IP':'192.0.2.1',Referer:f.config.origin+'/'};
 a.equal((await f.req(path,'GET',{...h,Origin:'https://foreign.invalid'})).status,403);a.equal((await f.req(path,'GET',{...h,'Sec-Fetch-Site':'cross-site'})).status,403);a.equal((await f.req(path+'?latitude=1','GET',h)).status,400);a.equal(seen.length,0);
 const read=raw=>f.req(path,'GET',h,{...f.env,PCC_WEATHER_LOCATION:raw}),data=async raw=>{const r=await read(raw);a.equal(r.status,200);a.match(r.headers.get('Cache-Control'),/private, no-store/);const text=await r.text();a.doesNotMatch(text,/latitude|longitude|10\.12|12\.97/);return JSON.parse(text).data;};
 const own=await data(JSON.stringify(setting)),{url,init}=seen[0];a.equal(own.label,'Sample Area');a.deepEqual(decodeWeather(own),own);
 a.equal(own.hours[3].rain,80);a.match(weatherOutlook(own,Date.now()),/^Rain likely after /);
 // Only a page that asks gets high and low times; an earlier page rejects unknown keys.
 a.ok(!('highAt' in own.days[0]));const timed=decodeWeather((await (await f.req(path,'GET',{...h,'X-PCC-Weather-Times':'1'},{...f.env,PCC_WEATHER_LOCATION:JSON.stringify(setting)})).json()).data);
 a.equal(timed.days[0].high,23);a.ok(timed.days.every(d=>d.highAt&&d.lowAt));
 a.equal(url.origin+url.pathname,'https://api.open-meteo.com/v1/forecast');a.equal(url.searchParams.get('latitude'),'10.12');a.equal(url.searchParams.get('longitude'),'-20.5');a.deepEqual(init.headers,{Accept:'application/json'});a.equal(init.redirect,'error');a.equal(init.credentials,'omit');a.ok(init.signal);
 await data(JSON.stringify(setting));a.equal(seen.length,1,'cached');
 // Every malformed setting shares the default, so only the first one is fetched.
 for(const raw of [undefined,'','{',JSON.stringify([setting]),JSON.stringify({...setting,extra:1}),JSON.stringify({...setting,mode:'other'}),JSON.stringify({...setting,label:'<b>'}),JSON.stringify({...setting,latitude:'10'}),JSON.stringify({...setting,latitude:10.1234}),JSON.stringify({...setting,longitude:181})])a.equal((await data(raw)).label,'Bengaluru');
 a.equal(seen.length,2);a.equal(seen[1].url.searchParams.get('latitude'),'12.97');
 const own2=JSON.stringify({...setting,latitude:11});
 for(const bad of [b=>{b.hourly.time[5]+=60;},b=>{b.hourly.temperature_2m.pop();},b=>{b.current.temperature_2m='24';},b=>{b.daily.precipitation_probability_max[0]=101;},b=>{b.current.time-=86400;},b=>{b.current_units.temperature_2m='°F';}]){reply=input=>forecastReply(input,forecastBody(bad));a.equal((await read(own2)).status,503);}
 for(const next of [input=>forecastReply(input,{pad:'x'.repeat(20000)}),input=>forecastReply(input,forecastBody(),{status:429}),()=>forecastReply('https://api.open-meteo.com.invalid/v1/forecast'),()=>{throw Error('offline');}]){reply=next;a.equal((await read(own2)).status,503);}
 a.equal((await f.req('/api/v1/me','GET',h)).status,200);
});
test('Google Calendar is owner-only, quiet when unset, never echoes its secret address and never reports a failure as no events',async t=>{
 const {decodeCalendar}=require('../.build/packages/shared-core/calendar'),seen=[],secret='private-'+'0f'.repeat(16),address='https://calendar.google.com/calendar/ical/sample%40example.invalid/'+secret+'/basic.ics';
 const day=new Date(Date.now()+86400000).toISOString().slice(0,10).replaceAll('-','');
 let reply=()=>new Response(['BEGIN:VCALENDAR','BEGIN:VEVENT','UID:a','DTSTART;VALUE=DATE:'+day,'SUMMARY:Sample event','END:VEVENT','END:VCALENDAR'].join('\r\n'),{headers:{'Content-Type':'text/calendar; charset=UTF-8'}});
 const f=await fixture(t,true,true,true,null,(input,_body,init)=>{seen.push({input,init});return Object.defineProperty(reply(),'url',{value:input});}),path='/api/v1/google-calendar';
 a.equal((await f.req(path,'GET',{},{...f.env,PCC_GOOGLE_CALENDAR_ICS_URL:address})).status,401);const h={Cookie:cookie(await f.login(),'__Host-pcc-session')};
 const read=async raw=>{const r=await f.req(path,'GET',h,{...f.env,PCC_GOOGLE_CALENDAR_ICS_URL:raw}),text=await r.text();a.match(r.headers.get('Cache-Control'),/private, no-store/);a.ok(!text.includes(secret)&&!text.includes('/calendar/ical/'));return {status:r.status,reason:r.headers.get('X-PCC-Reason'),data:JSON.parse(text).data};};
 a.deepEqual((await read(undefined)).data,{connected:false});
 // The backup status is just as private, and says nothing is set up without asking anyone.
 const asked=f.calls();a.equal((await f.req('/api/v1/backup-status')).status,401);a.deepEqual((await (await f.req('/api/v1/backup-status','GET',h)).json()).data,{connected:false});a.equal(f.calls(),asked);
 a.deepEqual(await read('https://example.invalid/'+secret),{status:503,reason:'CALENDAR_SETTING',data:undefined});a.equal(seen.length,0);
 const {data}=await read(address);a.equal(data.events[0].title,'Sample event');a.deepEqual(decodeCalendar(data),data);
 const [{input,init}]=seen;a.equal(input,address);a.equal(init.redirect,'error');a.equal(init.credentials,'omit');a.deepEqual(init.headers,{Accept:'text/calendar'});
 await read(address);a.equal(seen.length,1,'cached briefly');
 const other=address.replace('sample','other');
 for(const [next,reason] of [[()=>{throw Error(address);},'CALENDAR_FETCH'],[()=>new Response('moved',{status:302,headers:{Location:'https://example.invalid/'}}),'CALENDAR_FETCH'],[()=>new Response('<html>',{headers:{'Content-Type':'text/calendar'}}),'CALENDAR_CONTENT'],[()=>new Response('x'.repeat(3*1024*1024),{headers:{'Content-Type':'text/calendar'}}),'CALENDAR_CONTENT']]){
  reply=next;a.deepEqual(await read(other),{status:503,reason,data:undefined});
 }
});
test('private notes: unavailable without key or table, sealed in D1, no silent overwrite, and an unresolved note write never pauses the planner',async t=>{
 const f=await fixture(t,true,true,true),site=f.config.origin,notes='/api/v1/library/notes',id='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
 ordinaryTasksFixture(f);a.equal((await f.req(notes)).status,401);
 const h={Cookie:cookie(await f.login(),'__Host-pcc-session')},{csrf}=(await (await f.req('/api/v1/me','GET',h)).json()).data,w={...h,Origin:site,'X-CSRF-Token':csrf,'Content-Type':'application/json'};
 const env={...f.env,PCC_PRIVATE_DATA_KEY:'ab'.repeat(32)},content=(title,body='Synthetic body')=>({title,body,tags:['sample'],pinned:false});
 const list=async(e=env,path=notes)=>{const r=await f.req(path,'GET',h,e);a.equal(r.status,200);a.match(r.headers.get('Cache-Control'),/private, no-store/);return (await r.json()).data;};
 const send=(path,method,headers,body,e=env)=>f.req(path,method,{...w,...headers},e,body===undefined?undefined:JSON.stringify(body)),task=key=>f.req('/api/v1/tasks','POST',{...w,'Idempotency-Key':key},env,JSON.stringify({title:'Synthetic '+key,due:null,priority:'normal',category:null}));
 // No key, a malformed key, or no table: only notes are unavailable.
 for(const e of [f.env,{...env,PCC_PRIVATE_DATA_KEY:'AB'.repeat(32)},env]){a.deepEqual(await list(e),{available:false});a.equal((await send(notes,'POST',{'Idempotency-Key':'early'},{id,content:content('Early')},e)).status,503);a.equal((await f.req('/api/v1/tasks?limit=25','GET',h,e)).status,200);}
 f.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/optional/0011_private_records.sql'),'utf8'));a.deepEqual(await list(),{available:true,items:[],nextCursor:null});
 // Bills share the key and the mount but wait for their own table.
 const bills='/api/v1/library/bills',none={bills:[],checkup:{on:true,due:'2027-03-24'}};a.deepEqual(await list(env,bills),{available:false});a.deepEqual(await list(env,bills+'/summary'),{available:false});
 f.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/optional/0016_bill_records.sql'),'utf8'));
 a.equal((await send(bills,'POST',{'Idempotency-Key':'b1',Origin:'https://foreign.invalid'},{content:none})).status,403);a.equal((await send(bills,'POST',{'Idempotency-Key':'b1'},{content:none})).status,201);
 a.equal((await send(bills,'PATCH',{'Idempotency-Key':'b2','If-Match':'"1"'},{content:none})).status,200);a.deepEqual(await list(env,bills+'/summary'),{week:0,late:0,decide:0});
 // The festivals hidden from the homepage are a second record in that table, behind the same session, origin and CSRF checks.
 const festivals='/api/v1/library/festivals',hide={hidden:['yugadi']};a.equal((await f.req(festivals)).status,401);a.equal((await send(festivals,'POST',{'Idempotency-Key':'h1',Origin:'https://foreign.invalid'},hide)).status,403);a.equal((await send(festivals,'POST',{'Idempotency-Key':'h1'},{hidden:['Not an id']})).status,400);
 a.equal((await send(festivals,'POST',{'Idempotency-Key':'h1'},hide)).status,201);a.equal((await send(festivals,'PATCH',{'Idempotency-Key':'h2'},hide)).status,428);a.deepEqual(await list(env,festivals),{available:true,revision:1,...hide});a.equal((await list(env,bills)).revision,2);
 // Outings the same, in a table of their own.
 const outings='/api/v1/library/outings',trip={id,content:{v:1,title:'Synthetic trip',kind:'trip',date:'2009',end:null,who:'',paise:null,again:null,note:'',places:[],details:[]}};a.deepEqual(await list(env,outings),{available:false});
 f.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/optional/0021_page_records.sql'),'utf8'));
 for(const bad of [{Origin:'https://foreign.invalid'},{'X-CSRF-Token':''}])a.ok([401,403].includes((await send(outings,'POST',{'Idempotency-Key':'o1',...bad},trip)).status));a.equal((await send(outings,'POST',{'Idempotency-Key':'o1'},trip)).status,201);
 a.equal((await send(outings+'/'+id,'DELETE',{'Idempotency-Key':'o2','If-Match':'"1"'})).status,200);a.deepEqual((await list(env,outings)).items,[]);
 // Learning corner uses the same table and mount, as a kind of its own.
 const learning='/api/v1/library/learning',asked={id,content:{v:1,topic:'Synthetic',question:'Synthetic question?',short:'',more:'',sources:[],checked:null,added:0}};a.equal((await f.req(learning)).status,401);
 for(const bad of [{Origin:'https://foreign.invalid'},{'X-CSRF-Token':''}])a.ok([401,403].includes((await send(learning,'POST',{'Idempotency-Key':'l1',...bad},asked)).status));a.equal((await send(learning,'POST',{'Idempotency-Key':'l1'},asked)).status,201);
 a.equal((await list(env,learning)).items.length,1);a.deepEqual((await list(env,outings)).items,[]);
 // Expenses too, with one record for each month, which can be emptied and never deleted.
 const expenses='/api/v1/library/expenses',month='20270100-0000-4000-8000-000000000000',january={id:month,content:{v:1,month:'2027-01',entries:[['a1',5,24000,'Synthetic cafe','eat','want','upi','Synthetic lunch','15:07']]}};a.equal((await f.req(expenses)).status,401);
 for(const bad of [{Origin:'https://foreign.invalid'},{'X-CSRF-Token':''}])a.ok([401,403].includes((await send(expenses,'POST',{'Idempotency-Key':'e1',...bad},january)).status));a.equal((await send(expenses,'POST',{'Idempotency-Key':'e1'},january)).status,201);
 a.equal((await send(expenses+'/'+month,'DELETE',{'Idempotency-Key':'e2','If-Match':'"1"'})).status,404);a.deepEqual((await list(env,expenses)).items,[{...january,revision:1}]);a.equal((await list(env,learning)).items.length,1);a.deepEqual((await list(env,outings)).items,[]);
 const create={id,content:content('Synthetic title')};
 a.equal((await send(notes,'POST',{'Idempotency-Key':'n1','X-CSRF-Token':'x'.repeat(43)},create)).status,401);a.equal((await send(notes,'POST',{'Idempotency-Key':'n1',Origin:'https://foreign.invalid'},create)).status,403);a.equal((await send(notes,'POST',{},create)).status,400);
 a.equal((await send(notes,'POST',{'Idempotency-Key':'n1'},{id,content:content('Large','x'.repeat(32769))})).status,400);
 a.equal((await send(notes,'POST',{'Idempotency-Key':'n1'},create)).status,201);
 a.doesNotMatch(JSON.stringify(f.db.prepare('SELECT * FROM private_record').all()),/Synthetic|sample|title/);a.deepEqual((await list(env,'/api/v1/library/prompts')).items,[]);
 const edit=(key,rev,title,e=env)=>send(notes+'/'+id,'PATCH',{'Idempotency-Key':key,...(rev?{'If-Match':'"'+rev+'"'}:{})},{content:content(title)},e);
 a.equal((await edit('n2',0,'Blind')).status,428);a.equal((await (await edit('n2',1,'Edited')).json()).data.revision,2);a.equal((await edit('n3',1,'Stale')).status,412);a.equal((await list()).items[0].content.title,'Edited');
 // The write commits but its answer is lost. Tasks keep working, and only the original key resolves it.
 const lost={...env,DB:{...env.DB,async batch(s){const out=await env.DB.batch(s);if(s.some(x=>/private_record SET/.test(x.sql)))throw Error('lost');return out;}}};
 a.equal((await edit('n4',2,'Kept',lost)).status,503);a.equal((await task('during')).status,201);
 const check=async(key,record)=>(await (await send(notes+'/reconcile','POST',{'Idempotency-Key':key},{id:record})).json()).data.saved;
 a.equal((await check('n4',id)).revision,3);a.equal(await check('n5',id),null);a.equal(await check('n4',other),null);
 a.equal((await list({...env,PCC_PRIVATE_DATA_KEY:'cd'.repeat(32)})).items[0].content,null,'another key opens nothing');
 a.equal((await f.req(notes+'/'+id,'DELETE',{...w,'Idempotency-Key':'n6','If-Match':'"3"'},env)).status,200);a.deepEqual((await list()).items,[]);
 a.equal((await f.req('/api/v1/productivity/getDailyPriorities','GET',h,env)).status,200);
});

test('news scheduler refuses all but its exact token call, then refreshes each feed once per four hours and backs off failures',async t=>{
 const {FEEDS}=require('../.build/apps/api/src/modules/intelligence/upstream/public-feeds');
 const {decodePublicIntelligence}=require('../.build/apps/web/src/modules/intelligence/public-intelligence-model');
 let calls=0;const f=await fixture(t,true,true,true,async url=>{
  // Count only these feeds, so further publishers in a group do not change the totals.
  if(!url.startsWith('https://www.hindustantimes.com/'))return new Response(null,{status:503});
  calls++;if(url===FEEDS['ht-world'].url)return new Response(null,{status:503});
  const section=url===FEEDS['ht-india'].url?'india-news':'technology';
  const response=new Response('<rss version="2.0"><channel><item><title>Synthetic '+section+' story</title><link>https://www.hindustantimes.com/'+section+'/headline-101797829934001.html</link><pubDate>'+new Date().toUTCString()+'</pubDate></item></channel></rss>',{headers:{'Content-Type':'application/rss+xml'}});
  Object.defineProperty(response,'url',{value:url});return response;
 });
 const sql=name=>fs.readFileSync(path.join(__dirname,'../migrations/'+name+'.sql'),'utf8');
 for(const n of ['0007_mvp_public_news_cache','0008_mvp_public_news_expansion'])f.db.exec(sql('hosted-pilot/'+n));
 const policy={mode:'public-metadata-cache-v1',origin:f.config.origin,ownerId:f.config.ownerId,recipient:f.config.recipient,authorityEpoch:1,recoveryEpoch:1,configRevision:1,revision:1,validUntil:new Date(Date.now()+86400000).toISOString()};
 const token=Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'),route='/api/v1/scheduler/news';
 const env={...f.env,PCC_PUBLIC_NEWS_POLICY:JSON.stringify(policy),PCC_NEWS_SCHEDULER_TOKEN:token},auth={Authorization:'Bearer '+token,'Content-Length':'0'};
 const call=(headers=auth,override=env,method='POST',target=route,body=method==='POST'?streamBody():undefined)=>f.req(target,method,headers,override,body);
 // Token configured, migration not applied.
 a.equal((await call()).status,404);
 const at=Date.now()-60000;f.db.prepare('INSERT INTO pcc_public_news_cache VALUES(?,?,?,NULL)').run('ht-india',at,at+21600000);
 f.db.exec(sql('optional/0013_news_schedule_cache'));
 a.equal(f.db.prepare('SELECT next_ms-attempted_ms n FROM pcc_public_news_cache_4h').get().n,14400000);
 f.db.exec('DELETE FROM pcc_public_news_cache_4h');
 const refused=[call(auth,{...env,PCC_NEWS_SCHEDULER_TOKEN:undefined}),call(auth,{...env,PCC_NEWS_SCHEDULER_TOKEN:'short'}),call({'Content-Length':'0'}),call({...auth,Authorization:'Bearer '+'0'.repeat(64)}),call({...auth,Authorization:token}),call(auth,env,'GET'),call(auth,env,'POST',route+'?x=1'),call({Authorization:auth.Authorization},env,'POST',route,streamBody('{}'))];
 for(const response of await Promise.all(refused)){a.equal(response.status,404);a.equal(await response.text(),'');}
 a.equal(calls,0);
 // The token grants nothing else.
 a.equal((await f.req('/api/v1/me','GET',{Authorization:auth.Authorization},env)).status,401);
 a.equal((await f.req('/assets/main.js','GET',{Authorization:auth.Authorization},env)).status,401);
 const run=async()=>{const r=await call();a.equal(r.status,200);return r.json();};
 // A disabled owner scope stops the unattended refresh too.
 f.db.exec('UPDATE app_owner_scope SET enabled=0');a.deepEqual(await run(),{ok:true,claimed:0,published:0});a.equal(calls,0);f.db.exec('UPDATE app_owner_scope SET enabled=1');
 a.deepEqual(await run(),{ok:true,claimed:3,published:2});a.equal(calls,3);
 a.deepEqual(await run(),{ok:true,claimed:0,published:0});a.equal(calls,3);
 const age=ms=>f.db.prepare('UPDATE pcc_public_news_cache_4h SET attempted_ms=attempted_ms-?,next_ms=next_ms-?').run(ms,ms);
 age(3*3600000);a.equal((await run()).claimed,0);
 // Signed-in reads use the same four-hour rows.
 const session=cookie(await f.login(),'__Host-pcc-session'),read=await f.req('/api/v1/intelligence/v2','GET',{Cookie:session},env);a.equal(read.status,200);
 const view=decodePublicIntelligence((await read.json()).data);a.equal(view.sources.filter(x=>x.status==='fresh').length,2);
 // A run slightly ahead of the four hours still counts, but only once.
 age(2700000);a.equal((await run()).claimed,3);a.equal(calls,6);a.equal((await run()).claimed,0);
});
