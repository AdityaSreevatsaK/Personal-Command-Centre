// Test-only HTTPS app and distinct-site provider. Actual locked native D1,
// real auth composition and RS256 verification; no real provider or credentials.
import {createRequire} from 'node:module';
import {createServer,request as httpsRequest} from 'node:https';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,createHash,X509Certificate} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import a from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {Miniflare,convertV4MiniflareOptions}=createRequire(new URL('../node_modules/wrangler/package.json',import.meta.url))('miniflare');
const {createAuthenticatedApplication}=require('../.build/apps/api/src/core/authenticated-application.js');
const {createRs256OidcVerifier}=require('../.build/apps/api/src/auth/oidc-rs256.js');
const listen=s=>new Promise((ok,no)=>{s.once('error',no);s.listen(0,'127.0.0.1',()=>ok(s.address().port));});
const close=s=>new Promise(ok=>{s.closeAllConnections();s.close(()=>ok());});
const bytes=async req=>{let n=0;const all=[];for await(const x of req){n+=x.length;if(n>16384)throw Error('request size');all.push(x);}return Buffer.concat(all);};
const send=(res,status,headers={},body='')=>{res.writeHead(status,{'Cache-Control':'no-store',...headers});res.end(body);};
const hex=()=>randomBytes(32).toString('hex');
export async function startCrossOriginFixture(){
 const dir=mkdtempSync(join(tmpdir(),'pcc-cross-oauth-')),key=join(dir,'key.pem'),cert=join(dir,'cert.pem');
 let mf,appServer,providerServer,foreignServer;
 const cleanup=async()=>{try{for(const s of [appServer,providerServer,foreignServer])if(s?.listening)await close(s);}finally{try{await mf?.dispose();}finally{rmSync(dir,{recursive:true,force:true});}}};
 try{
 const generated=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1,DNS:localhost','-keyout',key,'-out',cert],{stdio:'ignore',timeout:30000});a.equal(generated.status,0);chmodSync(key,0o600);
 const certificate=readFileSync(cert),tls={key:readFileSync(key),cert:certificate},spkiSha256=createHash('sha256').update(new X509Certificate(certificate).publicKey.export({type:'spki',format:'der'})).digest('base64');
 let app,origin,issuer,foreign;const counters={start:0,start303:0,authorize:0,token:0,jwks:0,callback:0,foreign:0,assets:0};const grants=new Map();let foreignSubject=false,redirectForeign=false;
 const owner='synthetic-owner',subject='synthetic-subject',recipient='synthetic-recipient',clientId='synthetic-client',secret='fixture-only-not-real';
 const signing=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const jwk={...await crypto.subtle.exportKey('jwk',signing.publicKey),kid:'synthetic-rsa',alg:'RS256',use:'sig'};
 foreignServer=createServer(tls,(_req,res)=>{counters.foreign++;send(res,403);});
 foreign='https://127.0.0.1:'+await listen(foreignServer);
 providerServer=createServer(tls,async(req,res)=>{try{
  const u=new URL(req.url,issuer);if(req.headers.host!==new URL(issuer).host)throw Error('host');
  if(u.pathname==='/oauth/authorize'&&req.method==='GET'){
   counters.authorize++;if(req.headers['sec-fetch-site']==='cross-site')counters.crossSiteAuthorize=(counters.crossSiteAuthorize??0)+1;const q=u.searchParams,keys=['response_type','client_id','redirect_uri','scope','state','nonce','code_challenge','code_challenge_method'];
   a.equal([...q.keys()].length,8);a.ok(keys.every(k=>q.getAll(k).length===1));a.equal(q.get('response_type'),'code');a.equal(q.get('client_id'),clientId);a.equal(q.get('redirect_uri'),origin+'/api/v1/auth/callback');a.equal(q.get('scope'),'openid');a.equal(q.get('code_challenge_method'),'S256');a.match(q.get('nonce'),/^[a-f0-9]{64}$/);a.match(q.get('state'),/^[a-f0-9]{64}$/);a.match(q.get('code_challenge'),/^[A-Za-z0-9_-]{43}$/);
   a.equal(req.headers.cookie,undefined,'app host-only cookies must not reach provider');
   if(redirectForeign){send(res,303,{Location:foreign+'/untrusted','Referrer-Policy':'no-referrer'});return;}
   const code=hex();grants.set(code,{nonce:q.get('nonce'),challenge:q.get('code_challenge'),deadline:Date.now()+60000});
   const next=new URL(origin+'/api/v1/auth/callback');next.searchParams.set('state',q.get('state'));next.searchParams.set('code',code);next.searchParams.set('iss',issuer);
   send(res,303,{Location:next.href,'Referrer-Policy':'no-referrer'});return;
  }
  if(u.pathname==='/oauth/token'&&req.method==='POST'&&!u.search){
   counters.token++;const q=new URLSearchParams((await bytes(req)).toString('utf8')),g=grants.get(q.get('code'));grants.delete(q.get('code'));a.ok(g&&Date.now()<g.deadline);a.equal(q.get('client_id'),clientId);a.equal(q.get('client_secret'),secret);a.equal(q.get('redirect_uri'),origin+'/api/v1/auth/callback');a.equal(q.get('grant_type'),'authorization_code');a.equal(createHash('sha256').update(q.get('code_verifier')).digest('base64url'),g.challenge);
   const iat=Math.floor(Date.now()/1000),h=Buffer.from(JSON.stringify({alg:'RS256',kid:jwk.kid,typ:'JWT'})).toString('base64url'),p=Buffer.from(JSON.stringify({iss:issuer,sub:foreignSubject?'foreign-subject':subject,aud:clientId,nonce:g.nonce,iat,exp:iat+300})).toString('base64url'),sig=Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',signing.privateKey,Buffer.from(h+'.'+p))).toString('base64url');
   send(res,200,{'Content-Type':'application/json'},JSON.stringify({id_token:h+'.'+p+'.'+sig}));return;
  }
  if(u.pathname==='/oauth/jwks'&&req.method==='GET'&&!u.search){counters.jwks++;send(res,200,{'Content-Type':'application/json'},JSON.stringify({keys:[jwk]}));return;}
  send(res,404);
 }catch{send(res,403);}});
 issuer='https://localhost:'+await listen(providerServer);
 appServer=createServer(tls,async(req,res)=>{try{
  const u=new URL(req.url,origin);if(req.headers.host!==new URL(origin).host)throw Error('host');
  if(u.pathname==='/api/v1/auth/start'){counters.start++;if(req.method==='POST'&&req.headers.origin===origin&&req.headers['sec-fetch-site']==='same-origin')counters.nativeStart=(counters.nativeStart??0)+1;}
  if(u.pathname==='/api/v1/auth/callback'){counters.callback++;if(req.headers['sec-fetch-site']==='cross-site')counters.crossSiteCallback=(counters.crossSiteCallback??0)+1;}
  const body=await bytes(req),headers=new Headers();for(let i=0;i<req.rawHeaders.length;i+=2)headers.append(req.rawHeaders[i],req.rawHeaders[i+1]);
  const r=await app.fetch(new Request(u,{method:req.method,headers,...(body.length?{body}:{})}));
  if(u.pathname==='/api/v1/auth/start'&&r.status===303)counters.start303++;
  for(const [k,v] of r.headers)if(k!=='set-cookie')res.setHeader(k,v);const cookies=r.headers.getSetCookie();if(cookies.length)res.setHeader('Set-Cookie',cookies);
  res.writeHead(r.status);res.end(Buffer.from(await r.arrayBuffer()));
 }catch{send(res,503);}});
 origin='https://127.0.0.1:'+await listen(appServer);
 const opts=convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response(null,{status:404})}}',host:'127.0.0.1',port:0,cf:false,compatibilityDate:'2025-12-01',d1Databases:{DB:'00000000-0000-4000-8000-000000000006'}});
 a.equal(opts.resourcePersistencePath,undefined);mf=new Miniflare({...opts,enableDevRegistry:false});const db=await mf.getD1Database('DB');
 const schema=new DatabaseSync(':memory:');try{for(const n of ['0001_auth','0002_scope_preferences'])schema.exec(readFileSync(new URL('../migrations/hosted-pilot/'+n+'.sql',import.meta.url),'utf8'));for(const row of schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all())a.equal((await db.prepare(row.sql).run()).success,true);}finally{schema.close();}
 for(const [sql,args] of [['INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)',[owner,issuer,subject,1,1,1]],['INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)',[owner,recipient,1,1,1,1,1]],['INSERT INTO app_preferences VALUES(?,?,?,?)',[owner,'dark','comfortable',1]]])a.equal((await db.prepare(sql).bind(...args).run()).success,true);
 const oidc={issuer,clientId,authorizationEndpoint:issuer+'/oauth/authorize',redirectUri:origin+'/api/v1/auth/callback',owner:{ownerId:owner,issuer,subject}};
 // Actual TLS request to fixture provider only, using its exact ephemeral CA.
 const transport=async(input,init)=>{const u=new URL(input);a.equal(u.origin,issuer);a.ok(['/oauth/token','/oauth/jwks'].includes(u.pathname));a.equal(init.redirect,'error');return new Promise((ok,no)=>{const req=httpsRequest(u,{method:init.method,headers:init.headers,ca:certificate,rejectUnauthorized:true,lookup:(_h,_opts,cb)=>cb(null,'127.0.0.1',4),family:4,signal:init.signal,agent:false},res=>{const chunks=[];let n=0;res.on('data',x=>{n+=x.length;if(n>131072)req.destroy(Error('bound'));chunks.push(x)});res.on('error',no);res.on('end',()=>ok(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:{'Content-Type':res.headers['content-type']??'text/plain'}})));});req.on('error',no);req.end(init.body?.toString());});};
 const verifier=createRs256OidcVerifier({issuer,clientId,redirectUri:oidc.redirectUri,tokenEndpoint:issuer+'/oauth/token',jwksUri:issuer+'/oauth/jwks',clientSecret:secret},transport);
 const authKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 app=createAuthenticatedApplication({origin,oidc,db,authKey,verifier,scopeAuthority:{async resolve(p,epoch,now){if(p.ownerId!==owner||p.subject!==subject||p.issuer!==issuer||epoch!==1)return null;const row=await db.prepare('SELECT enabled,reconciled FROM app_owner_scope WHERE owner=? AND recipient=?').bind(owner,recipient).first();return row?.enabled===1&&row.reconciled===1?{ownerId:owner,sessionId:p.sessionId,authorityEpoch:1,recipientScope:recipient,recoveryEpoch:1,configRevision:1,expiresAtMs:p.expiresAtMs}:null;}},features:{},assets:async r=>{counters.assets++;const p=new URL(r.url).pathname;if(p==='/')return new Response(readFileSync(new URL('../dist/web/index.html',import.meta.url)),{headers:{'Content-Type':'text/html'}});if(!/^\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(p))return new Response(null,{status:404});return new Response(readFileSync(new URL('../dist/web'+p,import.meta.url)),{headers:{'Content-Type':p.endsWith('.js')?'application/javascript':'text/css'}});}});
 const probe=(path,{method='GET',headers={},body}={})=>new Promise((ok,no)=>{const u=new URL(path,origin);a.equal(u.origin,origin);const req=httpsRequest(u,{method,headers,ca:certificate,rejectUnauthorized:true,agent:false,timeout:5000},res=>{res.resume();res.once('end',()=>ok(res.statusCode));});req.on('timeout',()=>req.destroy(Error('probe timeout')));req.on('error',no);req.end(body);});
 return {origin,issuer,foreign,spkiSha256,probe,close:cleanup,counters:()=>({...counters}),foreignSubject:v=>{foreignSubject=v},redirectForeign:v=>{redirectForeign=v},sessions:async()=>(await db.prepare('SELECT count(*) AS n FROM auth_session WHERE revoked=0').first()).n};
 }catch(e){await cleanup();throw e;}
}
