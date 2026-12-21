import test from 'node:test';
import a from 'node:assert/strict';
import {createApplicationEntry} from '../.build/apps/api/src/core/application-entry.js';
const origin='https://app.invalid',provider='https://provider.invalid:8443',endpoint=provider+'/oauth/authorize';
const csp="default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
function fixture({enabled=true,authorizationEndpoint=endpoint,location=endpoint+'?state=synthetic',authenticated=false}={}){
 const redirect=new Headers({'Location':location,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'Set-Cookie':'__Host-pcc-login=synthetic; Path=/; Secure; HttpOnly; SameSite=Lax'});
 let calls=0;
 const app=createApplicationEntry({origin,allowSignIn:enabled,authorizationEndpoint,clock:()=>1000,resolve:async()=>null,
 auth:async()=>{calls++;return new Response(null,{status:303,headers:redirect})},
 app:async()=>new Response(authenticated?'protected fixture':'denied',{status:authenticated?200:401,headers:{'Content-Security-Policy':csp,'Cache-Control':'private, no-store'}})});
 return {calls:()=>calls,req:(p,method='GET',headers={})=>app.fetch(new Request(origin+p,{method,headers}))};
}
test('configured provider added only to public unauthenticated root form; no request-derived source',async()=>{
 const f=fixture(),r=await f.req('/','GET',{'Origin':'https://evil.invalid'});
 a.equal(r.status,200);a.match(r.headers.get('Content-Security-Policy'),new RegExp('^'+(csp+' '+provider).replace(/[.*+?^${}()|[\]\\]/g,'\\a.equal(r.headers.get('Content-Security-Policy'),csp+' '+provider);')+"; style-src 'sha256-[A-Za-z0-9+/=]+'$"));a.equal(r.headers.get('Referrer-Policy'),'same-origin');a.equal(r.headers.get('Cache-Control'),'private, no-store');
 const body=await r.text();a.match(body,/<form action="\/api\/v1\/auth\/start" method="post">/);a.ok(!body.includes(provider)&&!body.includes('evil.invalid'));a.equal(f.calls(),0);
 for(const p of ['/assets/main.js','/?next=https://evil.invalid','/api/v1/auth/session']){const x=await f.req(p);a.equal(x.status,401);a.equal(x.headers.get('Content-Security-Policy'),csp);}
 const authenticated=await fixture({authenticated:true}).req('/');a.equal(authenticated.headers.get('Content-Security-Policy'),csp);a.equal(await authenticated.text(),'protected fixture');
});
test('disabled and same-origin sign-in shells keep original form-action self',async()=>{
 const disabled=await fixture({enabled:false}).req('/');a.ok(disabled.headers.get('Content-Security-Policy').startsWith(csp+"; style-src 'sha256-"));a.doesNotMatch(await disabled.text(),/<form/);
 const same=await fixture({authorizationEndpoint:origin+'/authorize'}).req('/');a.ok(same.headers.get('Content-Security-Policy').startsWith(csp+"; style-src 'sha256-"));
});
test('noncanonical/insecure endpoint configuration rejected before request handling',()=>{
 for(const v of ['http://provider.invalid/oauth/authorize','https://user@provider.invalid/oauth/authorize','https://provider.invalid/oauth/authorize?x=1','https://provider.invalid/oauth/authorize#frag','https://provider.invalid:443/oauth/authorize',' https://provider.invalid/oauth/authorize','https://provider.invalid/oauth/authorize\n','https://provider.invalid/a/../oauth/authorize'])a.throws(()=>fixture({authorizationEndpoint:v}),/canonical authorization endpoint/);
});
test('exact configured redirect preserved including original protected cookie and headers',async()=>{
 const f=fixture(),r=await f.req('/api/v1/auth/start','POST',{Origin:origin});a.equal(r.status,303);a.equal(r.headers.get('Location'),endpoint+'?state=synthetic');a.equal(r.headers.get('Content-Security-Policy'),"default-src 'none'; frame-ancestors 'none'");a.match(r.headers.get('Set-Cookie'),/Secure; HttpOnly; SameSite=Lax/);a.equal(f.calls(),1);
});
test('foreign host, port, path, scheme, userinfo, fragment and relative start redirects fail closed',async()=>{
 for(const location of ['https://foreign.invalid/oauth/authorize','https://provider.invalid:8444/oauth/authorize',provider+'/wrong', 'http://provider.invalid:8443/oauth/authorize','https://user@provider.invalid:8443/oauth/authorize',endpoint+'#fragment','/oauth/authorize','javascript:alert(1)']){
  const r=await fixture({location}).req('/api/v1/auth/start','POST',{Origin:origin});a.equal(r.status,503);a.equal(r.headers.get('Location'),null);a.equal(r.headers.get('Set-Cookie'),null);a.equal(r.headers.get('Content-Security-Policy'),csp);a.doesNotMatch(await r.text(),/provider\.invalid|foreign\.invalid|synthetic/);
 }
});

test('CSP host-token delimiter and wildcard inputs fail closed',()=>{for(const v of ['https://example.com;script-src/','https://foo*bar.test/','https://foo,bar.test/','https://foo\'bar.test/','https://-bad.test/','https://bad-.test/','https://bad..test/'])a.throws(()=>fixture({authorizationEndpoint:v}));});

test('native already-authenticated START rechecks canonical scope; API 409 unchanged; no scope no redirect',async()=>{
 const nav={Origin:origin,'Sec-Fetch-Site':'same-origin','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document',Cookie:'__Host-pcc-session=fixture-only'};
 for(const valid of [true,false]){
  let resolves=0,auths=0,assets=0;
  const app=createApplicationEntry({origin,allowSignIn:true,authorizationEndpoint:endpoint,clock:()=>1000,
   auth:async()=>{auths++;return Response.json({code:'ALREADY_AUTHENTICATED'},{status:409})},
   resolve:async r=>{resolves++;a.equal(r.method,'GET');a.equal(r.url,origin+'/');a.equal(r.headers.get('Cookie'),nav.Cookie);a.equal(r.headers.get('X-CSRF-Token'),null);
    return valid?{principal:{kind:'owner',revoked:false,expiresAtMs:3000},scopeExpiresAtMs:2000}:null},
   app:async()=>{assets++;throw Error('no asset read during navigation recovery')}});
  const call=headers=>app.fetch(new Request(origin+'/api/v1/auth/start',{method:'POST',headers}));
  const api=await call({Origin:origin,Cookie:nav.Cookie});a.equal(api.status,409);a.equal(resolves,0);
  const r=await call(nav);a.equal(r.status,valid?303:403);a.equal(r.headers.get('Location'),valid?'/':null);a.equal(r.headers.get('Set-Cookie'),null);a.equal(r.headers.get('Cache-Control'),'private, no-store');
  if(!valid){const body=await r.text();a.match(body,/Workspace access unavailable/);a.doesNotMatch(body,/<form|<script|fixture-only/);}
  a.equal(auths,2);a.equal(resolves,1);a.equal(assets,0);
 }
});

test('public login is branded and only fixed CSS hash is permitted',async()=>{const r=await fixture().req('/'),body=await r.text(),style=body.match(/<style>([\\s\\S]+)<\\/style>/)[1],digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(style))).toString('base64');a.ok(r.headers.get('Content-Security-Policy').includes("style-src 'sha256-"+digest+"'"));a.match(body,/Taiyou Home/);a.match(body,/Sign in with Hugging Face/);a.doesNotMatch(body,/<script|<img|https:\\/\\//);});
