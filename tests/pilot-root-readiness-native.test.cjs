// Exact bundled hosted Worker + native Workerd/D1, synthetic environment only.
// No actual provider, deployed account, secret, cookie or diagnostic value logged.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{DatabaseSync}=require('node:sqlite');
const {Miniflare,convertV4MiniflareOptions,Response:MFResponse}=require('node:module').createRequire(path.join(__dirname,'../node_modules/wrangler/package.json'))('miniflare');
const esbuild=require('esbuild');
const origin='https://synthetic-pilot.invalid',issuer='https://huggingface.co';
const root=path.join(__dirname,'..');
test('native hosted root readiness: fixed denial, valid sign-in, no anonymous assets or remote dispatch',{timeout:120000},async t=>{
 const now=Date.now(),config={mode:'synthetic-read-only',origin,clientId:'fixture-client',ownerId:'fixture-owner',subject:'fixture-subject',recipient:'fixture-recipient',authorityEpoch:2,recoveryEpoch:1,configRevision:2,issuedAtMs:now-1000,expiresAtMs:now+600000};
 const wrapper=`import pilot from './apps/api/src/hosted-pilot.ts';
 export default {async fetch(r,env){
 const mode=r.headers.get('X-Fixture-Mode'),p=JSON.parse(env.PCC_PILOT_CONFIG);
 const e={DB:env.DB,ASSETS:{fetch(){throw Error('fixture assets must never be accessed anonymously');}},PCC_PILOT_CONFIG:env.PCC_PILOT_CONFIG,PCC_AUTH_KEY_HEX:env.PCC_AUTH_KEY_HEX,PCC_OIDC_CLIENT_SECRET:env.PCC_OIDC_CLIENT_SECRET};
 if(mode==='missing-config')delete e.PCC_PILOT_CONFIG;
 if(mode==='malformed-config')e.PCC_PILOT_CONFIG='{';
 if(mode==='noncanonical')e.PCC_PILOT_CONFIG+='\\n';
 if(mode==='expired')e.PCC_PILOT_CONFIG=JSON.stringify({...p,issuedAtMs:Date.now()-2000,expiresAtMs:Date.now()-1});
 if(mode==='wrong-subject')e.PCC_PILOT_CONFIG=JSON.stringify({...p,subject:'fixture-other'});
 if(mode==='wrong-revision')e.PCC_PILOT_CONFIG=JSON.stringify({...p,configRevision:3});
 if(mode==='missing-key')delete e.PCC_AUTH_KEY_HEX;
 if(mode==='bad-key')e.PCC_AUTH_KEY_HEX='0'.repeat(64);
 if(mode==='missing-secret')delete e.PCC_OIDC_CLIENT_SECRET;
 if(mode==='missing-assets')delete e.ASSETS;
 if(mode==='missing-db')delete e.DB;
 if(mode==='db-error')e.DB={prepare(){throw Error('fixture');},batch(){throw Error('fixture');}};
 return pilot.fetch(r,e);
 }};`;
 const bundle=esbuild.buildSync({stdin:{contents:wrapper,resolveDir:root,sourcefile:'fixture-root.ts'},bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',logLevel:'silent'}).outputFiles[0].text;
 let outbound=0;
 const mf=new Miniflare({...convertV4MiniflareOptions({modules:true,script:bundle,host:'127.0.0.1',port:0,cf:false,compatibilityDate:'2025-12-01',compatibilityFlags:['fetch_redirect_error'],d1Databases:{DB:'00000000-0000-4000-8000-000000000008'},bindings:{PCC_PILOT_CONFIG:JSON.stringify(config),PCC_AUTH_KEY_HEX:'a'.repeat(64),PCC_OIDC_CLIENT_SECRET:'fixture-secret'},outboundService:async()=>{outbound++;return new MFResponse(null,{status:500});}}),enableDevRegistry:false});t.after(()=>mf.dispose());
 const db=await mf.getD1Database('DB'),run=async(sql,...args)=>{const r=await db.prepare(sql).bind(...args).run();a.equal(r.success,true);},one=(sql,...args)=>db.prepare(sql).bind(...args).first();
 const catalog=new DatabaseSync(':memory:');try{for(const n of ['0001_auth','0002_scope_preferences'])catalog.exec(fs.readFileSync(path.join(root,'migrations/hosted-pilot/'+n+'.sql'),'utf8'));for(const x of catalog.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all())await run(x.sql);}finally{catalog.close();}
 await run('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)','fixture-owner',issuer,'fixture-subject',2,1,1);await run('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)','fixture-owner','fixture-recipient',2,1,2,1,1);await run('INSERT INTO app_preferences VALUES(?,?,?,?)','fixture-owner','dark','comfortable',1);
 const request=(p='/',mode='',method='GET',host=origin)=>mf.dispatchFetch(host+p,{method,headers:{'X-Fixture-Mode':mode,...(method==='POST'?{Origin:origin}:{})},redirect:'manual'});
 const baseline=await request();a.equal(baseline.status,200);a.match(await baseline.text(),/Sign in/);a.equal(baseline.headers.get('Set-Cookie'),null);
 const modes=['missing-config','malformed-config','noncanonical','expired','wrong-subject','wrong-revision','missing-key','bad-key','missing-secret','missing-assets','missing-db','db-error'];
 let body=null;
 async function deny(mode){const r=await request('/',mode);a.equal(r.status,503,mode);a.equal(r.headers.get('Set-Cookie'),null);a.equal(r.headers.get('Cache-Control'),'private, no-store');const txt=await r.text();a.match(txt,/Sign-in is temporarily unavailable/);a.ok(!txt.includes('<form'));if(body===null)body=txt;else a.equal(txt,body,mode);const start=await request('/api/v1/auth/start',mode,'POST');a.equal(start.status,503,mode);a.equal(start.headers.get('Location'),null);a.equal(start.headers.get('Set-Cookie'),null);}
 for(const mode of modes)await deny(mode);
 await run('UPDATE auth_owner_authority SET active=0');await deny('');await run('UPDATE auth_owner_authority SET active=1');
 await run('UPDATE app_owner_scope SET enabled=0');await deny('');await run('UPDATE app_owner_scope SET enabled=1');
 a.equal((await request('/','','GET','https://foreign.invalid')).status,403);
 a.equal((await request('/assets/private.js')).status,401);
 a.equal((await request('/api/v1/auth/session')).status,401);
 a.equal((await one('SELECT count(*) n FROM auth_login')).n,0);
 const start=await request('/api/v1/auth/start','','POST');a.equal(start.status,303);a.equal(new URL(start.headers.get('Location')).origin,issuer);a.ok(start.headers.get('Set-Cookie'));a.equal((await one('SELECT count(*) n FROM auth_login')).n,1);a.equal((await one('SELECT count(*) n FROM auth_session')).n,0);
 a.equal(outbound,0);console.log(JSON.stringify({nativeWorker:true,nativeD1:true,rootNegativeCases:modes.length+2,readyRoot:true,authStart:true,anonymousDenied:true,noRemote:true}));
});
