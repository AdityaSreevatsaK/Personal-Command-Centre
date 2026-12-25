import test from 'node:test';
import a from 'node:assert/strict';
import {createApplicationEntry} from '../.build/apps/api/src/core/application-entry.js';
import {sunTimes} from '../.build/packages/shared-core/day-phase.js';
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
 a.equal(r.status,200);a.ok(r.headers.get('Content-Security-Policy').startsWith(csp+' '+provider+"; style-src 'sha256-"));a.equal(r.headers.get('Referrer-Policy'),'same-origin');a.equal(r.headers.get('Cache-Control'),'private, no-store');
 const body=await r.text();a.match(body,/<form action="\/api\/v1\/auth\/start" method="post">/);a.doesNotMatch(body,/provider\.invalid|evil\.invalid/);a.equal(f.calls(),0);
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

test('public login is branded and only fixed CSS hash is permitted',async()=>{const r=await fixture().req('/'),body=await r.text(),start=body.indexOf('<style>')+7,end=body.indexOf('</style>');a.ok(start>6&&end>start);const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body.slice(start,end)))).toString('base64');a.ok(r.headers.get('Content-Security-Policy').includes("style-src 'sha256-"+digest+"'"));a.match(body,/Taiyou Home/);a.match(body,/Sign in with Hugging Face/);a.ok(!body.includes('<script')&&!body.includes('<img')&&!body.includes('https://'));});

// The sign-in page and its messages. Times are IST on an invented visit date.
const visit={'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'},midnight=Date.UTC(2026,11,24)-330*60000;
const refusal=(status=403)=>new Response('{"code":"FORBIDDEN"}',{status,headers:[['Content-Type','application/json; charset=utf-8'],['Cache-Control','no-store'],['Pragma','no-cache'],['Referrer-Policy','no-referrer'],['X-Content-Type-Options','nosniff'],['Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'"],['Set-Cookie','__Host-pcc-login=; Max-Age=0'],['Set-Cookie','__Host-pcc-other=; Max-Age=0']]});
const entryAt=(now,{enabled=true,auth=async()=>refusal()}={})=>createApplicationEntry({origin,allowSignIn:enabled,authorizationEndpoint:endpoint,clock:()=>now,resolve:async()=>null,auth,app:async()=>new Response(null,{status:401})});

test('the sky and greeting follow the India clock, and every state is one hashed style block with nothing external',async()=>{
 const {sunrise,sunset}=sunTimes(midnight);
 const states=[[{},r=>r.fetch(new Request(origin+'/'))],[{enabled:false},r=>r.fetch(new Request(origin+'/'))],[{},r=>r.fetch(new Request(origin+'/api/v1/auth/callback',{headers:visit}))],
  [{auth:async()=>new Response(null,{status:409})},r=>r.fetch(new Request(origin+'/api/v1/auth/start',{method:'POST',headers:{...visit,'Sec-Fetch-Site':'same-origin',Origin:origin}}))]];
 for(const [minute,phase] of [[sunrise-41,'night'],[sunrise-40,'dawn'],[sunrise+49,'dawn'],[sunrise+50,'day'],[sunset-51,'day'],[sunset-50,'dusk'],[sunset+39,'dusk'],[sunset+40,'night']])for(const [options,open] of states){
  const r=await open(entryAt(midnight+minute*60000,options)),body=await r.text(),blocks=[...body.matchAll(/<style>([\s\S]*?)<\/style>/g)];
  a.ok(body.includes('<html lang="en" class="'+phase+'">'),phase+' at '+minute);a.equal(blocks.length,1);
  const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(blocks[0][1]))).toString('base64');
  a.match(r.headers.get('Content-Security-Policy'),/^default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action /);a.ok(r.headers.get('Content-Security-Policy').endsWith("; style-src 'sha256-"+digest+"'"));
  a.doesNotMatch(body,/<script|<link|<img|<iframe|\sstyle=|\son\w+=|\ssrc=|@import|\/\/|https?:|url\((?!#)/i);a.match(r.headers.get('Cache-Control'),/no-store/);
 }
 for(const [minute,line] of [[0,'Welcome back. Sign in to continue.'],[299,'Welcome back. Sign in to continue.'],[300,'Good morning. Sign in to start your day.'],[719,'Good morning. Sign in to start your day.'],[720,'Good afternoon. Sign in to carry on.'],[1019,'Good afternoon. Sign in to carry on.'],[1020,'Good evening. Sign in to wrap up the day.'],[1439,'Good evening. Sign in to wrap up the day.']]){
  const body=await (await entryAt(midnight+minute*60000).fetch(new Request(origin+'/'))).text();a.equal(body.match(/<p>(.*?)<\/p>/)[1].replace(/<\/?span>/g,''),line,'at '+minute);a.equal(body.match(/<h1>/g).length,1);a.ok(body.includes('<main class="home">'));
 }
 const disabled=await (await entryAt(midnight+600*60000,{enabled:false}).fetch(new Request(origin+'/'))).text();a.ok(disabled.includes('<main class="home">'));a.match(disabled,/<p>Sign-in is not configured\.<\/p>/);a.doesNotMatch(disabled,/Sign in to|<form/);
});

test('a failed callback opened by a person gets a page with the same status and cookies; anything else is unchanged',async()=>{
 const address='/api/v1/auth/callback?error=access_denied&state=echo-state&code=echo-code',get=(headers,auth,method='GET')=>entryAt(midnight,auth?{auth}:{}).fetch(new Request(origin+address,{method,headers}));
 const bodies=new Set();
 for(const status of [403,503]){
  const r=await get({...visit,Cookie:'__Host-pcc-login=echo-cookie','User-Agent':'echo-agent'},async()=>refusal(status)),body=await r.text(),plain=refusal(status);bodies.add(body);
  a.equal(r.status,status);a.deepEqual(r.headers.getSetCookie(),plain.headers.getSetCookie());a.equal(r.headers.get('Content-Type'),'text/html; charset=utf-8');
  for(const name of ['Cache-Control','Pragma','Referrer-Policy','X-Content-Type-Options'])a.equal(r.headers.get(name),plain.headers.get(name),name);
  a.match(body,/<a class="action" href="\/">Try again<\/a>/);a.doesNotMatch(body,/<form|echo|access_denied|FORBIDDEN|403|503|Hugging|account|allowed/i);
 }
 a.equal(bodies.size,1);
 for(const [headers,method] of [[{}],[{'Sec-Fetch-Site':'cross-site'}],[{...visit,'Sec-Fetch-Dest':'iframe'}],[{...visit,'Sec-Fetch-Mode':'no-cors','Sec-Fetch-Dest':'empty'}],[{...visit,'Sec-Fetch-Mode':'cors'}],[visit,'POST']]){
  const r=await get(headers,undefined,method),plain=refusal();a.equal(r.status,403);a.deepEqual([...r.headers],[...plain.headers]);a.equal(await r.text(),await plain.text());
 }
 const signedIn=await get(visit,async()=>new Response(null,{status:303,headers:{Location:'/','Set-Cookie':'__Host-pcc-session=synthetic'}}));a.equal(signedIn.status,303);a.equal(signedIn.headers.get('Location'),'/');a.equal(await signedIn.text(),'');
});
