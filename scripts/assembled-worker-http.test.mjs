// Actual HTTPS Worker requests, not Node app.fetch or a 404 stub.
import test from 'node:test';import a from 'node:assert/strict';
import {startAssembledWorker} from './assembled-worker-fixture.mjs';
const cookie=(r,n)=>r.headers['set-cookie']?.find(x=>x.startsWith(n+'='))?.split(';')[0];
const data=r=>{a.equal(r.status,200);a.equal(r.headers['cache-control'],'private, no-store');const x=JSON.parse(r.body);a.equal(x.ok,true);return x.data;};
async function login(f){
 const start=await f.request('/api/v1/auth/start',{method:'POST',headers:{Origin:f.origin}});a.equal(start.status,303);
 const loginCookie=cookie(start,'__Host-pcc-login');a.ok(loginCookie);a.match(start.headers['set-cookie'].join(';'),/Secure; HttpOnly; SameSite=Lax/);
 const auth=await f.request(start.headers.location);a.equal(auth.status,303);
 const cb=await f.request(auth.headers.location,{headers:{Cookie:loginCookie}});a.equal(cb.status,303);a.equal(cb.headers.location,'/');
 const session=cookie(cb,'__Host-pcc-session');a.ok(session);a.match(cb.headers['set-cookie'].join(';'),/Secure; HttpOnly; SameSite=Lax/);
 return session;
}
test('real loopback HTTPS Worker: login, protected built assets, five read modules, denied writes, logout',{timeout:180000},async t=>{
 const f=await startAssembledWorker();t.after(()=>f.close());
 const root=await f.request('/');a.equal(root.status,200);a.match(root.body,/Sign in/);a.doesNotMatch(root.body,/\/assets\//);
 for(const p of ['/api/v1/me','/api/v1/tasks','/api/v1/briefing','/api/v1/health/profile','/api/v1/notifications','/api/v1/launcher/directory','/assets/missing.js'])a.equal((await f.request(p)).status,401,p);
 a.equal((await f.request('/api/v1/auth/start',{method:'POST',headers:{Origin:'https://foreign.invalid'}})).status,403);
 const session=await login(f),get=p=>f.request(p,{headers:{Cookie:session}});
 const me=data(await get('/api/v1/me'));a.deepEqual(me.capabilities,['intelligence','productivity','gateway','health','automation']);
 const html=await get('/');a.equal(html.status,200);a.equal(html.headers['cache-control'],'private, no-store');const assets=[...html.body.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(m=>m[1]);a.ok(assets.length>0);
 for(const p of assets){a.equal((await f.request(p)).status,401);a.equal((await get(p)).status,200);}
 a.equal(data(await get('/api/v1/tasks')).items[0].id,'synthetic-task');
 a.equal(data(await get('/api/v1/goals')).items[0].id,'synthetic-goal');
 a.equal(data(await get('/api/v1/launcher/directory')).writeAdmission,'blocked');
 a.equal(data(await get('/api/v1/health/synthetic-profile/summary?days=7')).days.at(-1).metrics.waterMl.value,250);
 a.equal(data(await get('/api/v1/notifications')).items[0].safeTitle,'Task reminder');
 a.equal(data(await get('/api/v1/briefing')).data[0].title,'Synthetic research record');
 a.equal(data(await get('/api/v1/calendar')).data[0].title,'Synthetic calendar entry');
 const write=await f.request('/api/v1/tasks',{method:'POST',headers:{Cookie:session,Origin:f.origin,'X-CSRF-Token':me.csrf,'Content-Type':'application/json'},body:'{}'});a.ok([405,503].includes(write.status));
 const logout=await f.request('/api/v1/auth/logout',{method:'POST',headers:{Cookie:session,Origin:f.origin,'X-CSRF-Token':me.csrf}});a.equal(logout.status,204);a.equal((await get('/api/v1/tasks')).status,401);
});
test('real Worker capability denial and unavailable service',{timeout:360000},async t=>{
 for(const scenario of ['restricted','unavailable']){
  const f=await startAssembledWorker({scenario});try{const session=await login(f),get=p=>f.request(p,{headers:{Cookie:session}}),me=data(await get('/api/v1/me'));
   if(scenario==='restricted'){a.deepEqual(me.capabilities,['productivity']);for(const p of ['/api/v1/briefing','/api/v1/health/profile','/api/v1/notifications','/api/v1/launcher/directory'])a.equal((await get(p)).status,404,p);}
   else{a.ok(me.capabilities.includes('intelligence'));a.equal((await get('/api/v1/briefing')).status,503);a.equal((await get('/api/v1/calendar')).status,503);}
   a.equal(data(await get('/api/v1/tasks')).items[0].id,'synthetic-task');
  }finally{await f.close();}
 }
});

test('real Worker denies expired independent scope while cookie is retained',{timeout:240000},async t=>{
 const f=await startAssembledWorker({scenario:'expiry'});t.after(()=>f.close());
 const session=await login(f),get=p=>f.request(p,{headers:{Cookie:session}});
 const status=await get('/api/v1/auth/session');a.equal(status.status,200);
 const expiry=JSON.parse(status.body).expiresAtMs;a.ok(expiry>Date.now()&&expiry<=Date.now()+30000);
 a.equal(data(await get('/api/v1/tasks')).items[0].id,'synthetic-task');
 const deadline=Date.now()+45000;let denied=false;
 while(Date.now()<deadline){
  const started=Date.now(),r=await get('/api/v1/tasks');
  if([401,403,503].includes(r.status)){a.equal(Object.hasOwn(JSON.parse(r.body),'data'),false);if(r.status===401&&Date.now()>=expiry){denied=true;break;}}
  else{a.equal(r.status,200);a.ok(started<expiry,'payload returned after independent scope expired');}
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 a.ok(denied,'scope expiry not observed');for(let i=0;i<3;i++){const r=await get('/api/v1/tasks');a.equal(r.status,401);a.equal(Object.hasOwn(JSON.parse(r.body),'data'),false);}
 a.equal((await get('/api/v1/auth/session')).status,401);
 const root=await get('/');a.equal(root.status,200);a.match(root.body,/Sign in/);a.doesNotMatch(root.body,/\/assets\//);
});

test('real Worker synthetic exchange binds S256 and nonce and consumes codes once',{timeout:180000},async t=>{
 const f=await startAssembledWorker();t.after(()=>f.close());
 const begin=async()=>{const r=await f.request('/api/v1/auth/start',{method:'POST',headers:{Origin:f.origin}});a.equal(r.status,303);return {cookie:cookie(r,'__Host-pcc-login'),url:new URL(r.headers.location)};};
 const exchange=async(b,change)=>{if(change)change(b.url);const auth=await f.request(b.url.href);a.equal(auth.status,303);const cb=new URL(auth.headers.location);return {cb,result:await f.request(cb.href,{headers:{Cookie:b.cookie}})};};
 for(const [key,value] of [['nonce','a'.repeat(64)],['code_challenge','A'.repeat(43)]]){const b=await begin(),x=await exchange(b,u=>u.searchParams.set(key,value));a.equal(x.result.status,403);a.equal(cookie(x.result,'__Host-pcc-session'),undefined);}
 const first=await begin(),good=await exchange(first);a.equal(good.result.status,303);a.ok(cookie(good.result,'__Host-pcc-session'));
 const again=await f.request(good.cb.href,{headers:{Cookie:first.cookie}});a.equal(again.status,403);
 const second=await begin(),auth=await f.request(second.url.href);a.equal(auth.status,303);const callback=new URL(auth.headers.location);callback.searchParams.set('code',good.cb.searchParams.get('code'));const replay=await f.request(callback.href,{headers:{Cookie:second.cookie}});a.equal(replay.status,403);a.equal(cookie(replay,'__Host-pcc-session'),undefined);
});
