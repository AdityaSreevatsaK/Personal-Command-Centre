import test,{after} from 'node:test';
import a from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,mkdirSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:net';
import {get} from 'node:https';
import {checkServerIdentity} from 'node:tls';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {buildPilotSeed,verifiedSubject} from '../scripts/pilot-seed.mjs';
import {startOwnerBootstrap,writeVerifiedSubject} from '../scripts/pilot-owner-bootstrap.mjs';
import {createRs256OidcVerifier} from '../apps/api/src/auth/oidc-rs256.ts';
const dir=mkdtempSync(join(tmpdir(),'pcc-bootstrap-test-'));after(()=>rmSync(dir,{recursive:true,force:true}));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(dir,'key.pem'),'-out',join(dir,'cert.pem'),'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
const tls={key:readFileSync(join(dir,'key.pem')),cert:readFileSync(join(dir,'cert.pem'))};
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'synthetic-key',alg:'RS256',use:'sig'};
const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
async function freePort(){const s=createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
function request(url,headers={}){return new Promise((resolve,reject)=>{get(url,{ca:tls.cert,headers,agent:false,checkServerIdentity:(_name,cert)=>checkServerIdentity('127.0.0.1',cert)},r=>{let body='';r.on('data',x=>body+=x);r.on('end',()=>resolve({status:r.statusCode,body}));}).on('error',reject);});}
async function fixture(t,mode='valid',timeoutMs=10000){let auth,calls=0,release;const gate=new Promise(r=>{release=r;});
 const f=await startOwnerBootstrap({clientId:'synthetic-client',clientSecret:'synthetic-secret',tls,port:await freePort(),timeoutMs,createVerifier:config=>createRs256OidcVerifier(config,async(url,init)=>{
  if(url==='https://huggingface.co/oauth/jwks')return Response.json({keys:[jwk]});
  a.equal(url,'https://huggingface.co/oauth/token');calls++;a.equal(init.redirect,'error');const form=init.body;
  a.equal(form.get('client_secret'),'synthetic-secret');a.equal(form.get('redirect_uri'),f.redirectUri);a.equal(form.get('code'),'synthetic-code');a.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'),auth.searchParams.get('code_challenge'));
  if(mode==='delay')await gate;
  const now=Math.floor(Date.now()/1000),claims={iss:config.issuer,sub:'synthetic-subject',aud:config.clientId,nonce:auth.searchParams.get('nonce'),iat:now,exp:now+60};
  if(mode==='issuer')claims.iss='https://foreign.invalid';if(mode==='nonce')claims.nonce='wrong';if(mode==='expiry')claims.exp=now-1;if(mode==='audience')claims.aud='foreign';
  const unsigned=enc({alg:'RS256',kid:'synthetic-key',typ:'JWT'})+'.'+enc(claims),signature=mode==='signature'?Buffer.alloc(256):sign('RSA-SHA256',Buffer.from(unsigned),privateKey);
  return Response.json({id_token:unsigned+'.'+signature.toString('base64url'),access_token:'synthetic-access-token'});
 })});t.after(()=>f.close());auth=new URL(f.authorizationUrl);a.equal(auth.searchParams.get('scope'),'openid');a.equal(auth.searchParams.get('code_challenge_method'),'S256');
 const callback=(state=auth.searchParams.get('state'))=>f.redirectUri+'?'+new URLSearchParams({code:'synthetic-code',state,iss:'https://huggingface.co'});
 return {f,auth,callback,calls:()=>calls,release};}
test('real HTTPS loopback and existing RS256 verifier return only verified issuer and subject',async t=>{const x=await fixture(t);const r=await request(x.callback());a.equal(r.status,200);a.deepEqual(await x.f.result,{issuer:'https://huggingface.co',subject:'synthetic-subject'});a.equal(x.calls(),1);a.ok(!r.body.includes('synthetic-subject'));});
test('wrong state, duplicate state and wrong host never exchange; valid state remains usable',async t=>{const x=await fixture(t);a.equal((await request(x.callback('wrong'))).status,403);a.equal((await request(x.callback()+'&state=duplicate')).status,403);a.equal((await request(x.callback(),{Host:'foreign.invalid'})).status,403);a.equal(x.calls(),0);a.equal((await request(x.callback())).status,200);a.ok(await x.f.result);a.equal(x.calls(),1);});
test('foreign issuer, nonce, audience, expired and invalid signature fail closed with no subject',async t=>{for(const mode of ['issuer','nonce','audience','expiry','signature']){const x=await fixture(t,mode);a.equal((await request(x.callback())).status,403);a.equal(await x.f.result,null);a.equal(x.calls(),1);}});
test('concurrent repeated callback cannot exchange a second code',async t=>{const x=await fixture(t,'delay');const first=request(x.callback());for(let i=0;i<100&&x.calls()===0;i++)await new Promise(r=>setTimeout(r,5));a.equal(x.calls(),1);a.equal((await request(x.callback())).status,403);x.release();a.equal((await first).status,200);a.ok(await x.f.result);a.equal(x.calls(),1);});
test('unconsumed local authorization expires without an exchange',async t=>{const x=await fixture(t,'valid',100);a.equal(await x.f.result,null);a.equal(x.calls(),0);});

test('protected verified handoff traverses actual seed and accepted migrations',async t=>{
 const x=await fixture(t);a.equal((await request(x.callback())).status,200);const identity=await x.f.result;a.ok(identity);
 const privateDir=join(dir,'identity');mkdirSync(privateDir,{mode:0o700});const output=join(privateDir,'subject.json');
 writeVerifiedSubject(identity,output);if(process.platform!=='win32')a.equal(lstatSync(output).mode&0o777,0o600);
 const raw=readFileSync(output,'utf8');a.deepEqual(JSON.parse(raw),{issuer:'https://huggingface.co',subject:'synthetic-subject'});a.ok(!raw.includes('token'));
 a.throws(()=>writeVerifiedSubject(identity,output));a.throws(()=>writeVerifiedSubject({...identity,token:'synthetic'},join(privateDir,'bad.json')));
 if(process.platform!=='win32'){const shared=join(dir,'shared');mkdirSync(shared,{mode:0o755});a.throws(()=>writeVerifiedSubject(identity,join(shared,'denied.json')));}
 const subject=verifiedSubject(JSON.parse(raw)),db=new DatabaseSync(':memory:');t.after(()=>db.close());
 for(const f of ['0001_auth.sql','0002_scope_preferences.sql'])db.exec(readFileSync(new URL('../migrations/hosted-pilot/'+f,import.meta.url),'utf8'));
 const run=(phase,s=subject)=>db.exec(buildPilotSeed(s,phase));const check=(phase,s=subject)=>db.prepare(buildPilotSeed(s,phase)).get().exact_pilot_state;
 run('seed-disabled');a.equal(check('verify-disabled'),1);a.equal(check('verify-enabled'),0);
 run('enable','foreign-subject');a.equal(check('verify-disabled'),1);run('enable');a.equal(check('verify-enabled'),1);
 a.equal(db.prepare('SELECT subject FROM auth_owner_authority').get().subject,subject);a.equal(db.prepare('SELECT count(*) n FROM auth_session').get().n,0);
});
