const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {createPrivateRecordStore}=require('../.build/apps/api/src/core/private-record-store');
const sql=n=>fs.readFileSync(path.join(__dirname,'../migrations',n),'utf8');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
// Real D1 statement shapes over SQLite, with the canonical session tables.
async function fixture(t,limits={records:500,page:50}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql','optional/0011_private_records.sql'])db.exec(sql(n));
 const now=Date.now(),expires=now-1000+28800000;
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run('fixture-owner','https://issuer.invalid','fixture-subject',1,1,1);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run('fixture-owner','fixture-recipient',1,1,1,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token','fixture-session','fixture-owner','https://issuer.invalid','fixture-subject',1,now-1000,expires,'fixture-csrf',0);
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){db.exec('BEGIN');try{const out=list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const c={principal:{kind:'owner',ownerId:'fixture-owner',sessionId:'fixture-session',issuer:'https://issuer.invalid',subject:'fixture-subject',expiresAtMs:expires,revoked:false,csrf:'c'.repeat(43)},recipientScope:'fixture-recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now-1000,scopeExpiresAtMs:expires};
 const store=createPrivateRecordStore(D1,await createPrivateRecordBox('ab'.repeat(32)),limits);
 return {db,c,store,deadline:now+60000,D1};
}
test('private record writes keep the first of two competing edits and never bring back a deleted record',async t=>{
 const {db,c,store,deadline}=await fixture(t),value={title:'Synthetic plan'},write=command=>store.write(c,{kind:'note',id:id(1),...command},deadline);
 a.equal((await write({op:'create',key:'k1',value})).state,'saved');
 a.equal((await write({op:'create',key:'k1',value:{title:'Replayed'}})).state,'changed','a repeated request changes nothing');
 a.equal((await write({op:'replace',key:'k2',expected:1,value:{title:'First'}})).stamp.revision,2);
 a.equal((await write({op:'replace',key:'k3',expected:1,value:{title:'Second'}})).state,'changed');
 a.deepEqual((await store.list(c,'note',null,deadline)).items.map(x=>x.value),[{title:'First'}]);
 a.equal((await store.find(c,'note',id(1),'k2',deadline)).revision,2);a.equal(await store.find(c,'note',id(1),'k3',deadline),null);
 a.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM private_record').all()),/First|Synthetic|title/);
 a.equal((await write({op:'delete',key:'k4',expected:2})).stamp.revision,3);
 a.equal(db.prepare('SELECT sealed FROM private_record').get().sealed,null);
 a.equal((await write({op:'create',key:'k5',value})).state,'changed');a.equal((await write({op:'replace',key:'k6',expected:3,value})).state,'changed');
 a.deepEqual(await store.list(c,'note',null,deadline),{items:[],nextCursor:null});
});
test('private record pages are bounded by count and size, complete, and stop at the record limit',async t=>{
 const {c,store,deadline}=await fixture(t,{records:30,page:12}),big={body:'x'.repeat(70000)},all=async()=>{const pages=[];let after=null;do{const p=await store.list(c,'note',after,deadline);pages.push(p.items.length);after=p.nextCursor;}while(after!==null);return pages;};
 for(let i=0;i<12;i++)await store.write(c,{kind:'note',op:'create',id:id(i),key:'k'+i,value:big},deadline);
 a.deepEqual(await all(),[10,2],'size bound');
 for(let i=0;i<12;i++)await store.write(c,{kind:'note',op:'delete',id:id(i),key:'d'+i,expected:1},deadline);
 for(let i=20;i<50;i++)a.equal((await store.write(c,{kind:'note',op:'create',id:id(i),key:'k'+i,value:{n:i}},deadline)).state,'saved');
 a.deepEqual(await all(),[12,12,6],'count bound');
 a.equal((await store.write(c,{kind:'note',op:'create',id:id(60),key:'k60',value:{}},deadline)).state,'full');
 a.equal((await store.write(c,{kind:'prompt',op:'create',id:id(60),key:'k60',value:{}},deadline)).state,'saved');
});
test('private records are refused for a revoked session, a paused scope or another owner, and moved ciphertext never opens',async t=>{
 const {db,c,store,deadline}=await fixture(t),create=n=>store.write(c,{kind:'note',op:'create',id:id(n),key:'k'+n,value:{n}},deadline);
 await create(1);await create(2);
 db.prepare('UPDATE private_record SET sealed=(SELECT sealed FROM private_record WHERE id=?) WHERE id=?').run(id(1),id(2));
 a.deepEqual((await store.list(c,'note',null,deadline)).items.map(x=>x.value),[{n:1},null]);
 const denied=async(context=c)=>{for(const work of [()=>store.list(context,'note',null,deadline),()=>store.find(context,'note',id(1),'k1',deadline),()=>store.write(context,{kind:'note',op:'delete',id:id(1),key:'x',expected:1},deadline)])await a.rejects(work());a.equal(db.prepare('SELECT COUNT(*) n FROM private_record WHERE deleted=0').get().n,2);};
 await denied({...c,principal:{...c.principal,ownerId:'another-owner'}});
 for(const [off,on] of [['UPDATE auth_session SET revoked=1','UPDATE auth_session SET revoked=0'],['UPDATE app_owner_scope SET enabled=0','UPDATE app_owner_scope SET enabled=1']]){db.exec(off);await denied();db.exec(on);}
});
test('the page keeps typed text until a save is proven: a lost answer is only checked, and a conflict overwrites nothing',async t=>{
 const {createLibrary}=require('../.build/apps/web/src/modules/library/library-client'),{SETTLED_MS}=require('../.build/apps/web/src/core/settle-write');
 const {toastStore}=require('../.build/apps/web/src/core/toast-store'),toasts=()=>toastStore.getSnapshot().map(toast=>toast.message);
 const session={verifyFeature:async()=>true,invalidate(){},canAccess:()=>true,csrfFor:()=>'c'.repeat(43),subscribe:()=>()=>{}},sent=[];
 let answer,now=1000;t.mock.method(performance,'now',()=>now);const data=x=>Response.json({ok:true,data:x}),stamp=(record,revision)=>({id:record,revision,createdAt:'2026-12-23T00:00:00.000Z',updatedAt:'2026-12-23T00:00:00.000Z'});
 const library=createLibrary(session,'instance','note',async(path,init)=>{sent.push(init.method+' '+path);return answer(path,init);});
 // A conflict reloads the list, and its retries would keep the process alive for eight seconds.
 t.after(()=>library.reading.cancel());
 const state=()=>library.editing.getSnapshot(),settle=()=>new Promise(done=>setTimeout(done,20));
 library.create();library.change({title:'Synthetic',body:'Typed text'});const record=state().draft.id;
 answer=()=>{throw Error('lost');};library.save();await settle();
 a.equal(state().write.phase,'unconfirmed');library.save();library.discard();await settle();
 a.deepEqual(toasts(),[],'an unconfirmed write is never announced as a success');
 a.equal(state().draft.fields.body,'Typed text');a.equal(sent.length,1,'never sent a second time');
 answer=()=>data({saved:null});library.check();await settle();a.equal(state().write.phase,'unconfirmed','too soon to call it failed');
 answer=()=>data({saved:stamp(record,1)});library.check();await settle();
 a.equal(state().draft,null);a.deepEqual(toasts(),['Saved.']);a.equal(sent.at(-1),'POST /api/v1/library/notes/reconcile');
 library.edit({...stamp(record,1),content:{title:'Synthetic',body:'Typed text',tags:[],pinned:false}});library.change({body:'Second thoughts'});
 answer=()=>new Response(null,{status:412});library.save();await settle();
 a.equal(state().write.phase,'changed');a.equal(state().draft.fields.body,'Second thoughts');
 library.discard();library.create();library.change({body:'Never arrived'});
 // The wait begins when the answer is given up, not when the save was sent.
 answer=()=>{now+=SETTLED_MS;throw Error('lost');};library.save();await settle();
 answer=()=>data({saved:null});library.check();await settle();a.equal(state().write.phase,'unconfirmed','too soon after a slow save');
 now+=SETTLED_MS;answer=()=>data({saved:null});library.check();await settle();
 a.equal(state().write.phase,'refused');a.equal(state().draft.fields.body,'Never arrived');
});
test('a private read is one guarded trip, and an ended session gets neither a record nor the answer that a table is missing',async t=>{
 const {db,c,D1}=await fixture(t),route=n=>require('../.build/apps/api/src/modules/library/'+n);
 let trips=0,after=null;const counted={prepare:D1.prepare,async batch(list){trips++;try{return await D1.batch(list);}finally{after?.();}}};
 const port={db:counted,box:await createPrivateRecordBox('ab'.repeat(32))},never=async()=>{throw Error('a read asked for the session again');};
 const library=route('library-route').createLibraryRoute(port,never),bills=route('bills-route').createBillsRoute(port,never),festivals=route('hidden-festivals-route').createHiddenFestivalsRoute(port,never),outings=route('outings-route').createOutingsRoute(port,never);
 const reads=[[library,'notes'],[library,'prompts'],[library,'task-notes'],[library,'task-notes/'+id(1)],[bills,'bills'],[bills,'bills/summary'],[festivals,'festivals'],[outings,'outings']];
 const read=async([handler,path])=>{trips=0;const r=await handler(new Request('https://fixture.invalid/api/v1/library/'+path),c,'fixture-correlation');return [r.status,(await r.json()).data,trips];};
 const end=()=>db.exec('UPDATE auth_session SET revoked=1'),resume=()=>{after=null;db.exec('UPDATE auth_session SET revoked=0');};
 const check=async(there,missing)=>{
  for(const one of there){
   const [status,,count]=await read(one);a.deepEqual([status,count],[200,1],one[1]);
   end();a.deepEqual((await read(one)).slice(0,2),[503,undefined],one[1]);resume();
  }
  for(const one of missing){
   a.deepEqual(await read(one),[200,{available:false},2],one[1]);
   after=end;a.deepEqual((await read(one)).slice(0,2),[503,undefined],one[1]);resume();
  }
 };
 // Notes have their table here and the others do not, then the other way round.
 await check(reads.slice(0,4),reads.slice(4));
 db.exec('DROP TABLE private_record');db.exec(sql('optional/0016_bill_records.sql'));db.exec(sql('optional/0021_page_records.sql'));
 await check(reads.slice(4),reads.slice(0,4));
});
test('a task note is sealed, stays with its own task, is never overwritten by a stale edit and cannot be deleted',async t=>{
 const {db,c,D1}=await fixture(t),{createLibraryRoute}=require('../.build/apps/api/src/modules/library/library-route');
 const route=createLibraryRoute({db:D1,box:await createPrivateRecordBox('ab'.repeat(32))},async()=>true);
 const call=async(method,suffix,{key,match,body}={})=>{const r=await route(new Request('https://fixture.invalid/api/v1/library/task-notes'+suffix,{method,headers:{...(key?{'Idempotency-Key':key}:{}),...(match?{'If-Match':match}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),c,'fixture-correlation');return {status:r.status,data:(await r.json()).data};};
 a.deepEqual((await call('GET','/'+id(1))).data,{available:true,note:null});
 a.equal((await call('POST','',{key:'k1',body:{id:id(1),content:{body:'Synthetic note\nsecond line'}}})).status,201);
 a.doesNotMatch(db.prepare("SELECT sealed FROM private_record WHERE kind='task-note'").get().sealed,/Synthetic/);
 a.equal((await call('GET','/'+id(1))).data.note.content.body,'Synthetic note\nsecond line');
 a.deepEqual((await call('GET','/'+id(2))).data,{available:true,note:null});
 a.equal((await call('PATCH','/'+id(1),{key:'k2',match:'"1"',body:{content:{body:''}}})).status,200);
 a.equal((await call('PATCH','/'+id(1),{key:'k3',match:'"1"',body:{content:{body:'stale'}}})).status,412);
 a.equal((await call('POST','',{key:'k4',body:{id:id(2),content:{body:'x'.repeat(8193)}}})).status,400);
 a.equal((await call('DELETE','/'+id(1),{key:'k5',match:'"2"'})).status,404);
 a.equal((await call('GET','/'+id(1))).data.note.content.body,'');
 a.equal((await call('POST','',{key:'k6',body:{id:id(2),content:{body:'x'}}})).status,201);
 a.deepEqual((await call('GET','')).data,{available:true,noted:[id(2)]},'a cleared note is not marked, the shortest one is');
 db.exec('DROP TABLE private_record');a.deepEqual((await call('GET','/'+id(1))).data,{available:false});
});
test('a note typed with a new item is asked for only when it has text, waits after a failure and is stored once after a lost answer',async()=>{
 const {createTaskNotes}=require('../.build/apps/web/src/modules/productivity/task-note-client');
 const session={verifyFeature:async()=>true,invalidate(){},canAccess:()=>true,csrfFor:()=>'c'.repeat(43),subscribe:()=>()=>{}},stored=new Map(),sent=[];
 let answer='ok';const reply=(data,status=200)=>Response.json({ok:true,data},{status}),times={createdAt:'2026-12-24T00:00:00.000Z',updatedAt:'2026-12-24T00:00:00.000Z'};
 const notes=createTaskNotes(session,'instance',async(path,{method,body})=>{
  if(method==='GET'){const key=path.split('/').pop();return reply({available:true,note:{id:key,revision:1,...times,content:{body:stored.get(key)}}});}
  const note=JSON.parse(body);sent.push([method,path,note.id]);
  if(answer==='refused')return new Response(null,{status:409});
  if(stored.has(note.id))return new Response(null,{status:412});
  stored.set(note.id,note.content.body);if(answer==='lost')throw Error('lost');return reply({id:note.id,revision:1,...times},201);
 });
 const note=at=>notes.getSnapshot().open.get(id(at)),settle=()=>new Promise(done=>setTimeout(done,20)),post=at=>['POST','/api/v1/library/task-notes',id(at)];
 notes.add(id(1),'No note',' \n ');await settle();a.deepEqual([sent,note(1)],[[],undefined]);
 answer='refused';notes.add(id(2),'Refused','Call first\nThen write');a.equal(note(2).added,'sending');await settle();
 a.deepEqual([note(2).added,note(2).save,note(2).body],['waiting','refused','Call first\nThen write']);notes.retire();a.ok(note(2),'it is kept when the planner is left');
 answer='ok';notes.save(id(2));await settle();a.equal(note(2),undefined);a.equal(stored.get(id(2)),'Call first\nThen write');
 answer='lost';notes.add(id(3),'Lost','Once');await settle();a.deepEqual([note(3).added,note(3).save,note(3).body],['waiting','unconfirmed','Once']);
 answer='ok';notes.save(id(3));await settle();a.equal(note(3),undefined);a.deepEqual([...stored.values()],['Call first\nThen write','Once']);
 a.deepEqual(sent,[post(2),post(2),post(3),post(3)],'only the note is sent again');a.ok(notes.getSnapshot().noted.has(id(3)));
});
test('typed task note text survives a lost answer, a conflict and leaving the planner, and replaces a newer note only when asked',async()=>{
 const {createTaskNotes}=require('../.build/apps/web/src/modules/productivity/task-note-client');
 const {ReadError}=require('../.build/apps/web/src/core/scoped-read');
 let cut=false;const session={verifyFeature:async()=>{if(cut)throw new ReadError('unreached');return true;},invalidate(){},canAccess:()=>true,csrfFor:()=>'c'.repeat(43),subscribe:()=>()=>{}},sent=[];
 let stored=null,drop=false;const reply=(data,status=200)=>Response.json({ok:true,data},{status}),times={createdAt:'2026-12-24T00:00:00.000Z',updatedAt:'2026-12-24T00:00:00.000Z'};
 const notes=createTaskNotes(session,'instance',async(path,{method,headers,body})=>{
  if(method==='GET')return reply({available:true,note:stored&&{id:id(1),revision:stored.revision,...times,content:{body:stored.body}}});
  const match=new Headers(headers).get('If-Match'),text=JSON.parse(body).content.body;sent.push(text);
  if(match!==(stored?'"'+stored.revision+'"':null))return new Response(null,{status:412});
  stored={revision:(stored?.revision??0)+1,body:text};if(drop){drop=false;throw Error('lost');}return reply({id:id(1),revision:stored.revision,...times});
 });
 const note=()=>notes.getSnapshot().open.get(id(1)),settle=()=>new Promise(done=>setTimeout(done,20));
 notes.open(id(1),'Sample task');await settle();notes.change(id(1),'First');drop=true;notes.save(id(1));await settle();
 a.equal(note().save,'unconfirmed');a.equal(note().body,'First');
 // Tried again without a connection: the first save is stored, so it is not called unsaved. Another text is.
 cut=true;notes.save(id(1));await settle();a.deepEqual([note().save,sent.length],['unconfirmed',1]);
 notes.change(id(1),'First, longer');notes.save(id(1));await settle();a.equal(note().save,'unreached');
 cut=false;notes.save(id(1));await settle();
 a.equal(note().save,null);a.deepEqual(stored,{revision:2,body:'First, longer'},'our own lost save is recognised, not reported as a conflict');
 notes.change(id(1),'Mine');stored={revision:3,body:'Theirs'};notes.retire();a.equal(note().body,'Mine','unsaved text is kept when the planner is left');
 notes.save(id(1));await settle();
 a.equal(stored.body,'Theirs');a.equal(note().body,'Mine');a.deepEqual(note().newer,{revision:3,body:'Theirs'});
 const before=sent.length;notes.save(id(1));await settle();a.equal(sent.length,before,'nothing is sent until one is chosen');
 notes.keepMine(id(1));await settle();a.deepEqual(stored,{revision:4,body:'Mine'});a.equal(note().save,null);
 notes.retire();a.equal(note(),undefined);
});
