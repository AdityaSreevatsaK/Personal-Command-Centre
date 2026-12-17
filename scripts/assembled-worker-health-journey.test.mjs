// Actual local HTTPS Worker/D1 health journey; no browser DOM or production grant.
import test from 'node:test';
import a from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {startAssembledWorker} from './assembled-worker-fixture.mjs';
const cookie=(r,n)=>r.headers['set-cookie']?.find(x=>x.startsWith(n+'='))?.split(';')[0];
const data=(r,status=200)=>{a.equal(r.status,status,r.body);a.equal(r.headers['cache-control'],'private, no-store');const x=JSON.parse(r.body);a.equal(x.ok,true);return x.data;};
async function signIn(f){
 const start=await f.request('/api/v1/auth/start',{method:'POST',headers:{Origin:f.origin}});a.equal(start.status,303);
 const login=cookie(start,'__Host-pcc-login');a.ok(login);
 const auth=await f.request(start.headers.location);a.equal(auth.status,303);
 const cb=await f.request(auth.headers.location,{headers:{Cookie:login}});a.equal(cb.status,303);
 const session=cookie(cb,'__Host-pcc-session');a.ok(session);
 const get=p=>f.request(p,{headers:{Cookie:session}}),me=data(await get('/api/v1/me'));
 const profileId=data(await get('/api/v1/health/profile')).profileId,root='/api/v1/health/'+profileId;
 const summary=async()=>data(await get(root+'/summary?days=7'));
 const day=(await summary()).today;
 const headers={Cookie:session,Origin:f.origin,'X-CSRF-Token':me.csrf,'Content-Type':'application/json'};
 const write=(key,value,expected,opts={})=>f.request('/api/v1/health/'+(opts.profile??profileId)+'/manual/'+day+'/weightG',{method:'PUT',headers:{...headers,'Idempotency-Key':key,...(expected===null?{'If-None-Match':'*'}:{'If-Match':'"'+expected+'"'}),...opts.headers},body:opts.body??JSON.stringify({value})});
 const reconcile=attempt=>f.request(root+'/reconcile',{method:'POST',headers,body:JSON.stringify({attempt})});
 const status=async()=>data(await get(root+'/write-status')).state;
 return {session,get,me,profileId,day,root,summary,headers,write,reconcile,status};
}
test('mounted shared health: create, durable edit, lost receipt, reload reconciliation, denial and logout',{timeout:180000},async t=>{
 const f=await startAssembledWorker({scenario:'health-write-journey'});t.after(()=>f.close());
 a.equal((await f.request('/api/v1/health/synthetic-profile/write-status')).status,401);
 const h=await signIn(f);a.equal(await h.status(),'ready');a.equal((await h.summary()).latestWeightG,null);
 a.notEqual((await h.write('health-create',81000,null,{profile:'foreign-profile'})).status,201);
 a.notEqual((await h.write('health-create',81000,null,{body:'{"value":81000,"value":80000}'})).status,201);
 a.notEqual((await h.write('health-create',81000,null,{headers:{'X-CSRF-Token':'wrong'}})).status,201);
 a.equal(await h.status(),'ready');a.equal((await h.summary()).latestWeightG,null);
 const receipt=(revision)=>({profileId:h.profileId,date:h.day,metric:'weightG',revision});
 a.deepEqual(data(await h.write('health-create',81000,null),201),receipt(1));a.equal((await h.summary()).latestWeightG,81000);a.equal(await h.status(),'ready');
 // The actual domain transaction and shared receipt commit, but the independent
 // synthetic terminal witness is withheld on the final proof before terminal CAS.
 const lost=await h.write('health-lost',80500,1);a.equal(lost.status,503);a.equal(await h.status(),'held');a.equal((await h.summary()).latestWeightG,80500);
 a.equal((await h.write('health-blocked',80000,2)).status,503);
 await assertOtherDomainHeld(f,h);
 // A remounted client with no in-memory attempt reconciles only its retained
 // exact committed receipt, and never resends the mutation.
 a.deepEqual(data(await h.reconcile(null)),{kind:'clear'});a.equal(await h.status(),'ready');
 const attempt={profileId:h.profileId,day:h.day,metric:'weightG',expected:1,key:'health-lost',digest:createHash('sha256').update(JSON.stringify([h.day,'weightG',80500,1])).digest('hex')};
 a.deepEqual(data(await h.reconcile(attempt)),{kind:'committed',attempt,receipt:receipt(2)});
 a.deepEqual(data(await h.reconcile({...attempt,digest:'0'.repeat(64)})),{kind:'unresolved'});
 a.deepEqual(data(await h.write('health-final',80000,2)),receipt(3));
 a.equal((await h.summary()).latestWeightG,80000);a.equal(await h.status(),'ready');
 const logout=await f.request('/api/v1/auth/logout',{method:'POST',headers:{Cookie:h.session,Origin:f.origin,'X-CSRF-Token':h.me.csrf}});a.equal(logout.status,204);
 a.equal((await h.get(h.root+'/write-status')).status,401);a.equal((await h.get(h.root+'/summary?days=7')).status,401);
});
test('mounted health revocation after reservation: no observation and unresolved owner barrier',{timeout:180000},async t=>{
 const f=await startAssembledWorker({scenario:'health-write-revoke'});t.after(()=>f.close());const h=await signIn(f);
 a.equal(await h.status(),'ready');a.equal((await h.summary()).latestWeightG,null);
 a.equal((await h.write('health-revoke',81000,null)).status,503);a.equal((await h.summary()).latestWeightG,null);
 a.equal(await h.status(),'held');a.deepEqual(data(await h.reconcile(null)),{kind:'unresolved'});a.equal((await h.summary()).latestWeightG,null);
});

async function assertOtherDomainHeld(f,h){
 const task=await f.request('/api/v1/tasks',{method:'POST',headers:{...h.headers,'Idempotency-Key':'other-domain-held'},body:JSON.stringify({title:'Synthetic blocked task',due:null,priority:'normal',category:null})});
 a.equal(task.status,503);a.equal(data(await h.get('/api/v1/tasks?limit=25')).items.some(x=>x.title==='Synthetic blocked task'),false);
}
test('independent execution denial after reservation with primary policy unchanged',{timeout:180000},async t=>{
 const f=await startAssembledWorker({scenario:'health-write-proof-deny'});t.after(()=>f.close());const h=await signIn(f);
 a.equal(await h.status(),'ready');a.equal((await h.write('health-create',81000,null)).status,503);
 a.equal((await h.summary()).latestWeightG,null);a.equal(await h.status(),'held');
 await assertOtherDomainHeld(f,h);
 a.deepEqual(data(await h.reconcile(null)),{kind:'unresolved'});
});
for(const scenario of ['health-write-retire','health-write-expire']){
 test('final receipt proof '+scenario+' retains the owner barrier until exact reconcile',{timeout:180000},async t=>{
 const f=await startAssembledWorker({scenario});t.after(()=>f.close());const h=await signIn(f);
 a.equal(await h.status(),'ready');a.equal((await h.write('health-create',81000,null)).status,503);
 a.equal((await h.summary()).latestWeightG,81000);a.equal(await h.status(),'held');
 await assertOtherDomainHeld(f,h);
 const attempt={profileId:h.profileId,day:h.day,metric:'weightG',expected:null,key:'health-create',digest:createHash('sha256').update(JSON.stringify([h.day,'weightG',81000,null])).digest('hex')};
 a.deepEqual(data(await h.reconcile({...attempt,digest:'0'.repeat(64)})),{kind:'unresolved'});a.equal(await h.status(),'held');
 a.deepEqual(data(await h.reconcile(attempt)),{kind:'committed',attempt,receipt:{profileId:h.profileId,date:h.day,metric:'weightG',revision:1}});
 a.equal(await h.status(),'ready');
 });
}
