const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{DatabaseSync}=require('node:sqlite');
const {createHostedPilot}=require('../.build/apps/api/src/hosted-pilot');
const {CALLBACK_STAGES}=require('../.build/apps/api/src/auth/callback-diagnostic');
const origin='https://synthetic-pilot.invalid',issuer='https://huggingface.co',b64=x=>Buffer.from(x).toString('base64url');
const cookie=(r,name)=>r.headers.getSetCookie().find(x=>x.startsWith(name+'='))?.split(';')[0];
test('native D1 callback diagnostic stages: fail closed, single slot, no provider or identifier persistence', {timeout:120000},async t=>{
 const {Miniflare,convertV4MiniflareOptions}=require('node:module').createRequire(path.join(__dirname,'../node_modules/wrangler/package.json'))('miniflare');
 const opts=convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response(null,{status:404})}}',host:'127.0.0.1',port:0,cf:false,compatibilityDate:'2025-12-01',d1Databases:{DB:'00000000-0000-4000-8000-000000000008'}});
 const mf=new Miniflare({...opts,enableDevRegistry:false});t.after(()=>mf.dispose());const db=await mf.getD1Database('DB'),run=async(sql,...args)=>{const x=await db.prepare(sql).bind(...args).run();a.equal(x.success,true);return x;},one=(sql,...args)=>db.prepare(sql).bind(...args).first();
 const catalog=new DatabaseSync(':memory:');try{for(const n of ['0001_auth','0002_scope_preferences'])catalog.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot/'+n+'.sql'),'utf8'));for(const x of catalog.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all())await run(x.sql);}finally{catalog.close();}
 await run('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)','fixture-owner',issuer,'fixture-subject',2,0,0);
 await run('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)','fixture-owner','fixture-recipient',2,1,2,0,0);
 await run('INSERT INTO app_preferences VALUES(?,?,?,?)','fixture-owner','dark','comfortable',1);
 const arm=fs.readFileSync(path.join(__dirname,'../scripts/pilot-callback-diagnostic-arm.sql'),'utf8').split(';').map(s=>s.trim()).filter(Boolean);
 async function prepare(){await run('UPDATE auth_owner_authority SET active=0,reconciled=0');await run('UPDATE app_owner_scope SET enabled=0,reconciled=0');await run('DELETE FROM auth_login');await run('UPDATE auth_session SET revoked=1');for(const sql of arm)await run(sql);await run('UPDATE auth_owner_authority SET active=1,reconciled=1');await run('UPDATE app_owner_scope SET enabled=1,reconciled=1');}
 const stage=async()=> (await one('SELECT stage FROM pcc_callback_diagnostic WHERE slot=1')).stage;
 const now=Date.now(),config={mode:'synthetic-read-only',origin,clientId:'fixture-client',ownerId:'fixture-owner',subject:'fixture-subject',recipient:'fixture-recipient',authorityEpoch:2,recoveryEpoch:1,configRevision:2,issuedAtMs:now-1000,expiresAtMs:now+600000};
 const signing=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const jwk={...await crypto.subtle.exportKey('jwk',signing.publicKey),kid:'fixture-rsa',alg:'RS256',use:'sig'};
 let mode='',nonce='',calls=0;
 const transport=async(input,init)=>{calls++;a.equal(init.redirect,'error');a.equal(init.cache,'no-store');
  if(input===issuer+'/oauth/jwks'){if(mode==='jwks-transport')throw Error('synthetic-only');if(mode==='jwks-response')return Response.json({}, {status:503});if(mode==='jwks-key')return Response.json({keys:[]});if(mode==='jwks-body')return new Response('not json',{headers:{'Content-Type':'application/json'}});return Response.json({keys:[jwk]});}
  a.equal(input,issuer+'/oauth/token');if(mode==='token-transport')throw Error('synthetic-only');if(mode==='token-status')return Response.json({}, {status:401});if(mode==='token-shape')return Response.json({});if(mode==='token-body')return new Response('not json',{headers:{'Content-Type':'application/json'}});
  const iat=Math.floor(Date.now()/1000),h=b64(JSON.stringify({alg:mode==='header'?'HS256':'RS256',kid:'fixture-rsa',typ:'JWT'})),p=b64(JSON.stringify({iss:mode==='issuer'?'https://foreign.invalid':issuer,sub:mode==='subject'?'foreign-fixture':'fixture-subject',aud:mode==='audience'?'foreign-client':config.clientId,nonce:mode==='claims'?'wrong':nonce,iat,exp:mode==='expired'?iat:iat+300,...(mode==='hash'?{at_hash:'wrong'}:{})}));let sig=b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',signing.privateKey,Buffer.from(h+'.'+p)));if(mode==='signature')sig=(sig[0]==='A'?'B':'A')+sig.slice(1);return Response.json({id_token:h+'.'+p+'.'+sig,access_token:'synthetic-only'});
 };
 const env={DB:db,ASSETS:{async fetch(){return new Response('synthetic asset')}},PCC_PILOT_CONFIG:JSON.stringify(config),PCC_AUTH_KEY_HEX:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'),PCC_OIDC_CLIENT_SECRET:'fixture-only-secret',PCC_CALLBACK_DIAGNOSTIC:'1'};
 const pilot=createHostedPilot(transport),req=(p,method='GET',headers={},e=env)=>pilot.fetch(new Request(origin+p,{method,headers}),e);
 async function start(){const r=await req('/api/v1/auth/start','POST',{Origin:origin});a.equal(r.status,303);const u=new URL(r.headers.get('Location'));nonce=u.searchParams.get('nonce');return {state:u.searchParams.get('state'),cookie:cookie(r,'__Host-pcc-login')};}
 const cb=(state,cookie,extra='',e=env)=>req('/api/v1/auth/callback?state='+encodeURIComponent(state)+'&code=fixture-code'+extra,'GET',{...(cookie?{Cookie:cookie}:{}),'Sec-Fetch-Site':'cross-site'},e);
 const cases=[['query','QUERY'],['cookie','COOKIE'],['wrong-cookie','LOGIN_CONSUME'],['decrypt','LOGIN_DECRYPT'],['binding','FLOW_BINDING'],['token-transport','TOKEN_TRANSPORT'],['token-status','TOKEN_HTTP'],['token-body','TOKEN_BODY'],['token-shape','TOKEN_SHAPE'],['header','JWT_HEADER'],['jwks-transport','JWKS_TRANSPORT'],['jwks-response','JWKS_HTTP'],['jwks-body','JWKS_BODY'],['jwks-key','JWKS_SELECTION'],['signature','SIGNATURE'],['claims','CLAIMS_NONCE'],['issuer','CLAIMS_ISSUER'],['audience','CLAIMS_AUDIENCE'],['expired','CLAIMS_TIME'],['hash','TOKEN_HASH'],['subject','FLOW_IDENTITY']];
 for(const [kind,want] of cases){
  await prepare();mode=kind;const s=await start();let e=env;
  if(kind==='decrypt')await run("UPDATE auth_login SET sealed=substr(sealed,1,length(sealed)-2)||CASE WHEN substr(sealed,-2)='00' THEN '01' ELSE '00' END");
  if(kind==='binding')e={...env,PCC_PILOT_CONFIG:JSON.stringify({...config,subject:'foreign-fixture'})};
  const r=await cb(s.state,kind==='cookie'?null:kind==='wrong-cookie'?'__Host-pcc-login='+'f'.repeat(64):s.cookie,kind==='query'?'&unexpected=1':'',e);
  a.equal(r.status,403,kind);a.deepEqual(await r.json(),{code:'FORBIDDEN'},kind);a.equal(await stage(),want,kind);a.equal(cookie(r,'__Host-pcc-session'),undefined);a.equal((await one('SELECT count(*) n FROM auth_session WHERE revoked=0')).n,0);
  await cb(s.state,s.cookie,'&unexpected=1');a.equal(await stage(),want,'slot cannot be overwritten');
 }
 await prepare();mode='';const s=await start();const bogus=await cb('f'.repeat(64),s.cookie);a.equal(bogus.status,403);a.equal(await stage(),'ARMED');
 const success=await cb(s.state,s.cookie);a.equal(success.status,303);a.equal(await stage(),'COMPLETE');a.ok(cookie(success,'__Host-pcc-session'));a.equal((await one('SELECT count(*) n FROM auth_session WHERE revoked=0')).n,1);
 await prepare();const d=await start();const disabled=await cb(d.state,d.cookie,'&unexpected=1',{...env,PCC_CALLBACK_DIAGNOSTIC:undefined});a.equal(disabled.status,403);a.equal(await stage(),'ARMED');
 a.equal((await one('SELECT count(*) n FROM pcc_callback_diagnostic')).n,1);
 const columns=(await db.prepare("PRAGMA table_info(pcc_callback_diagnostic)").all()).results.map(x=>x.name);a.deepEqual(columns,['slot','stage']);a.ok(CALLBACK_STAGES.includes('COMPLETE'));a.ok(calls>0);
 console.log(JSON.stringify({negativeStages:cases.length,nativeD1:true,success:true,disabledOptIn:true,unmatchedStateIgnored:true,singleSlot:true,genericDenial:true,noIdentifierColumns:true}));
});
