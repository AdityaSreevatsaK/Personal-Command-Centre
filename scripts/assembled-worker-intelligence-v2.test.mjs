// Actual local authenticated HTTPS Worker / D1 v2 read, no DOM or live source claim.
import test from 'node:test';
import a from 'node:assert/strict';
import {startAssembledWorker} from './assembled-worker-fixture.mjs';
const cookie=(r,n)=>r.headers['set-cookie']?.find(x=>x.startsWith(n+'='))?.split(';')[0];
const data=r=>{a.equal(r.status,200,r.body);a.equal(r.headers['cache-control'],'private, no-store');const x=JSON.parse(r.body);a.equal(x.ok,true);return x.data;};
async function signIn(f){
 const start=await f.request('/api/v1/auth/start',{method:'POST',headers:{Origin:f.origin}});a.equal(start.status,303);
 const login=cookie(start,'__Host-pcc-login');a.ok(login);
 const auth=await f.request(start.headers.location);a.equal(auth.status,303);
 const cb=await f.request(auth.headers.location,{headers:{Cookie:login}});a.equal(cb.status,303);
 const session=cookie(cb,'__Host-pcc-session');a.ok(session);
 return session;
}
test('mounted source details and regional calendar: actual admitted primary D1 read',{timeout:180000},async t=>{
 const f=await startAssembledWorker({scenario:'intelligence-v2'});t.after(()=>f.close());
 const path='/api/v1/intelligence/v2';a.equal((await f.request(path)).status,401);
 const session=await signIn(f),get=p=>f.request(p,{headers:{Cookie:session}});
 const me=data(await get('/api/v1/me'));a.ok(me.capabilities.includes('intelligence'));
 const view=data(await get(path));a.equal(view.version,2);
 a.equal(view.briefing.data.items.length,6);a.equal(view.briefing.coverage,'partial');
 a.ok(view.briefing.data.items.every(x=>x.acquisition==='recorded_public'&&x.url.startsWith('https://')));
 a.equal(view.calendar.data.length,15);a.equal(view.calendar.coverage,'partial');
 a.ok(view.calendar.data.some(x=>x.title.includes('Sankranti')));
 a.equal((await get(path+'?source=foreign')).status,404);
 a.equal((await get('/api/v1/briefing')).status,200);
 const logout=await f.request('/api/v1/auth/logout',{method:'POST',headers:{Cookie:session,Origin:f.origin,'X-CSRF-Token':me.csrf}});a.equal(logout.status,204);
 a.equal((await get(path)).status,401);
});
test('mounted v2 rejects wrong restored state with unchanged independent inventory',{timeout:180000},async t=>{
 const f=await startAssembledWorker({scenario:'intelligence-v2-mismatch'});t.after(()=>f.close());
 const session=await signIn(f),get=p=>f.request(p,{headers:{Cookie:session}});
 const result=await get('/api/v1/intelligence/v2');a.equal(result.status,503);a.equal(JSON.parse(result.body).ok,false);
 a.equal((await get('/api/v1/briefing')).status,200);
});
