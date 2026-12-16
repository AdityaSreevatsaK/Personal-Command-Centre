// Actual local HTTPS Worker + D1 synthetic task/goal journey. No browser DOM or live records.
import test from 'node:test';
import a from 'node:assert/strict';
import {startAssembledWorker} from './assembled-worker-fixture.mjs';
const cookie=(r,n)=>r.headers['set-cookie']?.find(x=>x.startsWith(n+'='))?.split(';')[0];
const data=(r,status=200)=>{a.equal(r.status,status,r.body);a.equal(r.headers['cache-control'],'private, no-store');const x=JSON.parse(r.body);a.equal(x.ok,true);return x.data;};
test('actual mounted HTTPS workspace: six guarded task and goal commands with fresh readback',{timeout:180000},async t=>{
 const f=await startAssembledWorker({scenario:'write-journey'});t.after(()=>f.close());
 const start=await f.request('/api/v1/auth/start',{method:'POST',headers:{Origin:f.origin}});a.equal(start.status,303);
 const login=cookie(start,'__Host-pcc-login');a.ok(login);
 const auth=await f.request(start.headers.location);a.equal(auth.status,303);
 const cb=await f.request(auth.headers.location,{headers:{Cookie:login}});a.equal(cb.status,303);
 const session=cookie(cb,'__Host-pcc-session');a.ok(session);
 const get=p=>f.request(p,{headers:{Cookie:session}}),me=data(await get('/api/v1/me'));
 a.ok(me.capabilities.includes('productivity'));a.equal(data(await get('/api/v1/productivity/write-status')).writable,true);
 const root=await get('/');a.equal(root.status,200);const assets=[...root.body.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(x=>x[1]);a.ok(assets.length>0);for(const p of assets)a.equal((await get(p)).status,200);
 let n=0;
 const write=(path,method,body,revision=null,csrf=me.csrf)=>f.request(path,{method,headers:{Cookie:session,Origin:f.origin,'X-CSRF-Token':csrf,'Idempotency-Key':'journey-'+(++n),'Content-Type':'application/json',...(revision===null?{}:{'If-Match':'"'+revision+'"'} )},body:JSON.stringify(body)});
 const task='/api/v1/tasks',goal='/api/v1/goals';
 const newItem=title=>({title,due:null,priority:'normal',category:null});
 const read=async(path,id)=>data(await get(path+'?limit=25')).items.find(x=>x.id===id);
 // Outer auth resolver rejects mismatched CSRF as unauthenticated before route execution.
 const wrong=await write(task,'POST',newItem('Denied'),null,'wrong-csrf');a.equal(wrong.status,401);a.equal(JSON.parse(wrong.body).ok,false);
 a.equal(data(await get('/api/v1/productivity/write-status')).writable,true);a.equal(data(await get(task+'?limit=25')).items.some(x=>x.title==='Denied'),false);
 for(const [path,kind,id] of [[task,'task','journey-task'],[goal,'goal','journey-goal']]){
  const create=await write(path,'POST',newItem('Synthetic '+kind));a.deepEqual(data(create,201),{id,kind,revision:1});a.equal(create.headers.etag,'"1"');
  const before=await read(path,id);a.equal(before.title,'Synthetic '+kind);a.equal(before.revision,1);
  const edit=await write(path+'/'+id,'PATCH',{op:'edit',...newItem('Edited '+kind),priority:'high'},1);a.deepEqual(data(edit),{id,kind,revision:2});a.equal(edit.headers.etag,'"2"');
  const after=await read(path,id);a.equal(after.title,'Edited '+kind);a.equal(after.priority,'high');a.equal(after.revision,2);
 }
 a.deepEqual(data(await write(task+'/journey-task','PATCH',{op:'complete'},2)),{id:'journey-task',kind:'task',revision:3});
 a.equal((await read(task,'journey-task')).status,'complete');
 a.deepEqual(data(await write(goal+'/journey-goal','PATCH',{op:'milestone',id:'synthetic-milestone',title:'Synthetic milestone',done:true},2)),{id:'journey-goal',kind:'goal',revision:3});
 a.equal((await read(goal,'journey-goal')).milestones[0].done,true);
 a.equal(data(await get('/api/v1/productivity/write-status')).writable,false);
 const denied=await write(task,'POST',newItem('Unadmitted'));a.equal(denied.status,503);
 a.equal(data(await get(task+'?limit=25')).items.some(x=>x.title==='Unadmitted'),false);
 const logout=await f.request('/api/v1/auth/logout',{method:'POST',headers:{Cookie:session,Origin:f.origin,'X-CSRF-Token':me.csrf}});a.equal(logout.status,204);
 a.equal((await get(task)).status,401);
});
