// Learning corner. All questions are samples. The storage rules it shares with Outings are tested there.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {createLearningRoute}=require('../.build/apps/api/src/modules/library/learning-route'),{createOutingsRoute}=require('../.build/apps/api/src/modules/library/outings-route');
const {createLearning}=require('../.build/apps/web/src/modules/learning/learning-client'),model=require('../.build/apps/web/src/modules/learning/learning-model'),{LIST_EXAMPLE,readList}=require('../.build/apps/web/src/modules/learning/learning-list');
const {SETTLED_MS}=require('../.build/apps/web/src/core/settle-write');
const {learningContent,LEARNING_LIMITS:LIMITS,LEARNING_PATH,sourceSite}=require('../.build/packages/shared-core/learning'),{OUTINGS_PATH}=require('../.build/packages/shared-core/outings');
const sql=n=>fs.readFileSync(path.join(__dirname,'../migrations',n),'utf8'),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const question=(text,more={})=>({v:1,topic:'Sample topic',question:text,short:'Sample answer.',more:'',sources:[],checked:null,added:1,...more});
async function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql','optional/0021_page_records.sql'])db.exec(sql(n));
 const now=Date.now(),expires=now+28799000;
 // The sign-in tables hold one owner. A second person's record is put in beside it by hand.
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run('fixture-owner','https://issuer.invalid','fixture-subject',1,1,1);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run('fixture-owner','fixture-recipient',1,1,1,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token','fixture-session','fixture-owner','https://issuer.invalid','fixture-subject',1,now-1000,expires,'fixture-csrf',0);
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){db.exec('BEGIN');try{const out=list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const c={principal:{kind:'owner',ownerId:'fixture-owner',sessionId:'fixture-session',issuer:'https://issuer.invalid',subject:'fixture-subject',csrf:'fixture-csrf',expiresAtMs:expires,revoked:false},recipientScope:'fixture-recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now,scopeExpiresAtMs:expires};
 const box=await createPrivateRecordBox('ab'.repeat(32));let n=0;
 const caller=(route,root)=>async(method,suffix='',{match,body,key='k'+n++}={},context=c)=>{const r=await route(new Request('https://fixture.invalid'+root+suffix,{method,headers:{...(method==='GET'?{}:{'Idempotency-Key':key}),...(match?{'If-Match':'"'+match+'"'}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})}),context,'fixture-correlation'),text=await r.text();return {status:r.status,text,data:JSON.parse(text).data};};
 return {db,c,box,call:caller(createLearningRoute({db:D1,box},async()=>true),LEARNING_PATH),outings:caller(createOutingsRoute({db:D1,box},async()=>true),OUTINGS_PATH)};
}
// The page's client over the real route.
function tab(t,serve){
 const sent=[],transport=async(url,init={})=>{
  const method=init.method??'GET',suffix=url.slice(LEARNING_PATH.length),request={match:init.headers?.['If-Match']?.replaceAll('"',''),key:init.headers?.['Idempotency-Key'],body:init.body?JSON.parse(init.body):undefined};sent.push({method,suffix,...request});
  const r=await serve(method,suffix,request);if(!r)throw new TypeError('no answer');return new Response(r.text,{status:r.status,headers:{'Content-Type':'application/json'}});
 };
 const page=createLearning({verifyFeature:async()=>true,invalidate(){},canAccess:()=>true,csrfFor:()=>'c'.repeat(43),subscribe:()=>()=>{}},'tab',transport);t.after(()=>page.reading.cancel());
 const until=async ready=>{for(let i=0;i<400&&!ready();i++)await new Promise(done=>setTimeout(done,5));a.ok(ready());},edit=page.editing.getSnapshot;
 return {page,sent,edit,settled:()=>until(()=>!['sending','checking'].includes(edit().notice?.phase)),load:async()=>{page.reading.load();await until(()=>!page.reading.getSnapshot().pending);},titles:()=>model.newestFirst(page.reading.getSnapshot().data.items).map(x=>x.content.question)};
}
test('a question is sealed, belongs to one profile and one kind, and an older copy never replaces a newer one',async t=>{
 const {db,c,box,call,outings}=await fixture(t),first=question('Sample question?',{more:'Sample detail',sources:[{name:'Sample source',url:'https://example.com/a'}],checked:'2026-12-30'});
 a.equal((await call('POST','',{body:{id:id(1),content:first}})).status,201);a.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM page_record').all()),/Sample|example|2026-12/);
 a.deepEqual((await call('GET')).data.items,[{id:id(1),revision:1,content:first}]);
 // Outings live in the same table and see nothing of it, nor the other way round.
 a.deepEqual((await outings('GET')).data.items,[]);a.equal((await outings('DELETE','/'+id(1),{match:1})).status,412);
 // Another profile's question, even one copied into this profile's rows, is never opened.
 const row=db.prepare('INSERT INTO page_record VALUES(?,?,?,1,1,1,0,?,?)'),theirs=await box.seal({owner:'other-owner',kind:'learning',id:id(2),revision:1},question('Someone else?'));
 db.exec('PRAGMA foreign_keys=OFF');row.run('other-owner','learning',id(2),'k',theirs);a.equal((await call('GET')).data.items.length,1);a.equal((await call('PATCH','/'+id(2),{match:1,body:{content:first}})).status,412);a.equal((await call('DELETE','/'+id(2),{match:1})).status,412);
 row.run('fixture-owner','learning',id(2),'k',theirs);a.deepEqual((await call('GET')).data.items[1],{id:id(2),revision:1,content:null});
 for(const context of [{...c,principal:{...c.principal,ownerId:'other-owner'}},{...c,recoveryEpoch:2}])for(const [method,suffix,more] of [['GET',''],['DELETE','/'+id(1),{match:1}],['PATCH','/'+id(1),{match:1,body:{content:first}}]])a.equal((await call(method,suffix,more,context)).status,503);
 a.equal((await call('PATCH','/'+id(1),{match:1,body:{content:question('Newer?')}})).data.revision,2);a.equal((await call('PATCH','/'+id(1),{match:1,body:{content:first}})).status,412);a.equal((await call('GET')).data.items[0].content.question,'Newer?');
});
test('only plain text and http or https sources are stored',async t=>{
 const {call}=await fixture(t),kept=more=>learningContent(question('x',more)),source=url=>({sources:[{name:'x',url}]});
 for(const more of [{short:''},{more:'a\n\n```\n\tcode\n```'},source('http://example.com'),{short:'<script>alert(1)</script>'}])a.deepEqual(kept(more),question('x',more));
 for(const url of ['javascript:alert(1)','JAVASCRIPT:alert(1)','data:text/html,x','file:///c:/x','mailto:a@example.com','//example.com','example.com','https://example.com@evil.invalid/','https://exa mple.com','https://','']){a.equal(sourceSite(url),null,url);a.equal(kept(source(url)),null,url);a.equal((await call('POST','',{body:{id:id(1),content:question('x',source(url))}})).status,400,url);}
 for(const more of [{v:2},{extra:1},{topic:''},{question:'a\nb'},{question:' x'},{question:'x'.repeat(301)},{short:'',more:'x'},{short:'a\u0000'},{short:'\ud800'},{checked:'2026-02-30'},{added:-1},{sources:Array(LIMITS.sources+1).fill({name:'',url:'https://example.com'})},{short:'€'.repeat(2000),more:'€'.repeat(12000)}])a.equal(kept(more),null,JSON.stringify(more).slice(0,60));
});
test('a pasted list: the documented example, code that looks like labels, and a clear problem for each wrong entry only',()=>{
 const [one,two]=readList(LIST_EXAMPLE,[],[],1000);a.deepEqual([one.problems,two.problems],[[],[]]);
 a.deepEqual({...one.content,more:''},{v:1,topic:'Python',question:'What is the difference between a list and a tuple?',short:'A list can be changed after it is made. A tuple cannot.',more:'',sources:[{name:'Python documentation',url:'https://docs.python.org/3/library/stdtypes.html'}],checked:'2026-12-30',added:1000});a.match(one.content.more,/hashable\.\n\n```\nstart = \(3, 4\)\n.*\n```$/);
 a.deepEqual(two.content,{v:1,topic:'Python',question:'What makes a function a generator?',short:'',more:'',sources:[],checked:null,added:999},'the topic of the one above, and below it in the list');
 const code='Topic: A\nQuestion: Code?\nAnswer: Yes.\nDetail: As here:\n~~~\n===\nQuestion: not one\n```\n~~~\n===\r\n\r\nquestion : Next?\r\nanswer: <b>1</b>';
 const read=readList(code,[],['a'],9);a.deepEqual(read.map(x=>[x.problems,x.content.topic,x.content.question]),[[[],'a','Code?'],[[],'a','Next?']]);a.match(read[0].content.more,/===\nQuestion: not one/);a.equal(read[1].content.short,'<b>1</b>');
 const wrong=(text,...reasons)=>{const list=readList('Topic: A\nQuestion: Good one?\n===\n'+text,[],[],9);a.equal(list.length,2);a.notEqual(list[0].content,null);a.equal(list[1].content,null);for(const reason of reasons)a.ok(list[1].problems.some(p=>reason.test(p)),reason+' '+list[1].problems);return list[1];};
 wrong('Answer: Alone.',/Write the question first/);wrong('Question: One?\nQuestion: Two?',/Line 5: .*second time.*===/);wrong('Question: One?\nDetail: x\nAnswer: y',/has to come before “Detail:”/);wrong('Question: One?\nDetail: x',/short answer/);wrong('Here is your list\nQuestion: x',/Line 4: this belongs to no part/);
 wrong('Question: One?\nSource: Site | javascript:alert(1)\nChecked: soon',/https:\/\//,/2026-12-30/);wrong('Question: One?\nAnswer: a\nDetail:\n```\ncode\n===\nQuestion: Swallowed?',/Line 7: the code block/);
 a.equal(wrong('Question: One?\nChecked: x').raw,'Topic: A\nQuestion: One?\nChecked: x','can be corrected by itself');a.match(readList('Question: One?',[],[],9)[0].problems[0],/topic/);a.deepEqual(readList(' \n===\n',[],[],9),[]);
 a.deepEqual(readList('Topic: A\nQuestion: what IS  `x`\n===\nQuestion: New?\n===\nQuestion: “New”',[question('What is x?')],[],9).map(x=>x.twin),['Already saved, under “Sample topic”.',null,'The same question as entry 2 of this list.']);
});
test('adding many stops when answers stop, keeps the rest, and never adds one twice when it goes on',async t=>{
 const {db,call}=await fixture(t);let posts=0,down=false;
 // The sixth is stored but its answer is lost, and from then on nothing gets through.
 const {page,edit,sent,settled,load,titles}=tab(t,async(...x)=>{if(x[0]==='GET')return call(...x);if(down)return null;posts++;if(posts===6){down=true;await call(...x);return null;}return call(...x);});await load();
 page.openList();page.typeList('Topic: A\n'+Array.from({length:12},(_,i)=>'Question: Sample '+i+'?').join('\n===\n')+'\n===\nQuestion: Broken?\nDetail: x');page.previewList();
 page.addList(edit().list.entries.filter(x=>x.content));await settled();
 a.equal(edit().notice.phase,'refused');a.match(edit().notice.text,/The rest is still here/);const left=edit().list.batch.waiting.length;a.ok(left>=6&&left<12);
 down=false;page.resumeList();await settled();a.equal(edit().notice,null);a.equal(db.prepare('SELECT count(*) AS n FROM page_record').get().n,12);
 a.deepEqual(titles(),Array.from({length:12},(_,i)=>'Sample '+i+'?'),'in the order of the list');await load();a.equal(titles().length,12);
 a.match(edit().list.text,/^Topic: A\nQuestion: Broken\?/,'only the wrong one stays');a.equal(edit().list.entries.length,1);a.ok(sent.filter(x=>x.method==='POST').length>12);
});
test('a failed save keeps the typing, a lost answer is asked about and not sent again, and a conflict overwrites nothing',async t=>{
 const {call}=await fixture(t);let mode='',now=0;t.mock.method(performance,'now',()=>now);
 const {page,edit,sent,settled,load,titles}=tab(t,async(...x)=>{if(x[0]==='GET')return call(...x);if(mode==='refuse')return {status:400,text:'{}'};if(mode==='lose'){await call(...x);return null;}if(mode==='drop')return x[1]==='/reconcile'?call(...x):null;return call(...x);});await load();
 const type=more=>page.change({...edit().draft.form,...more}),save=async(another=false)=>{page.save(model.readForm(edit().draft.form,edit().draft,[]).content,another);await settled();},writes=()=>sent.filter(x=>x.method!=='GET'&&x.suffix!=='/reconcile').length;
 page.add('A');type({question:'First?',short:'Typed'});mode='refuse';await save();a.equal(edit().notice.phase,'refused');a.equal(edit().draft.form.short,'Typed');
 mode='lose';await save();a.equal(edit().notice.phase,'unconfirmed');type({short:'Late'});a.equal(edit().draft.form.short,'Typed');const before=writes();mode='';page.check();await settled();a.deepEqual([edit().draft,titles(),writes()],[null,['First?'],before]);
 // Never arrived: open until it can no longer arrive, then the form can be used again.
 page.add('A');type({question:'Second?'});mode='drop';await save();a.equal(edit().notice.phase,'unconfirmed');now+=SETTLED_MS;page.check();await settled();a.deepEqual([edit().notice.phase,edit().draft.form.question],['refused','Second?']);mode='';await save(true);a.deepEqual([edit().draft.form.question,edit().draft.form.topic],['','A']);page.discard();
 const first=page.reading.getSnapshot().data.items.find(x=>x.content.question==='First?');page.edit(first);type({short:'Mine'});await call('PATCH','/'+first.id,{match:1,body:{content:{...first.content,short:'Elsewhere'}}});await save();
 a.deepEqual([edit().notice.phase,edit().draft.form.short],['changed','Mine']);await load();a.equal(page.reading.getSnapshot().data.items.find(x=>x.id===first.id).content.short,'Elsewhere');
});
test('search says that the words are in the answer, and room is counted before anything is sent',()=>{
 const item=(n,more)=>({id:id(n),revision:1,content:question('What is '+n+'?',more)}),items=[item(1,{topic:'SQL',more:'Hidden word'}),item(2,{topic:'Python'})],find=(q,topic=null)=>model.findQuestions(items,q,topic).map(x=>[x.item.id===id(1)?1:2,x.inAnswer]);
 a.deepEqual([find('what'),find('HIDDEN sql'),find('python'),find('hidden','Python'),find('absent')],[[[1,false],[2,false]],[[1,true]],[[2,false]],[],[]]);
 const large=Array.from({length:130},(_,n)=>item(n,{more:'x'.repeat(12000)}));a.match(model.noRoom(large,[question('x')]),/backup/);a.equal(model.noRoom(large,[question('x')],id(1)),null,'a smaller version still fits');a.match(model.noRoom(Array(1000).fill(items[0]),[question('x')]),/room for 1,000/);
});
test('practice shows every question once before any again, and a new shuffle does not start with the last one',()=>{
 const {newRound,fitRound,nextOf,previousOf,shuffledAgain}=require('../.build/apps/web/src/modules/learning/learning-practice'),ids=Array.from({length:12},(_,i)=>'q'+i),all=()=>true;
 const play=(round,view)=>{const seen=[];while(round.now!==null){seen.push(round.now);round=nextOf(round,view);}return {seen,round};},firsts=new Map();
 for(let n=0;n<600;n++){
  const {seen,round}=play(fitRound(newRound,ids,all),all);a.deepEqual([...seen].sort(),[...ids].sort());firsts.set(seen[0],(firsts.get(seen[0])??0)+1);a.equal(previousOf(round,all).now,seen.at(-1));
  const again=play(shuffledAgain(round,all),all);a.deepEqual([...again.seen].sort(),[...ids].sort());a.notEqual(again.seen[0],seen.at(-1));
  // Two topics of which only one is gone through again: the rule holds within it.
  const pair=id=>id==='q0'||id==='q1',one=play(fitRound(newRound,ids,pair),pair);a.equal(one.seen.length,2);a.notEqual(shuffledAgain(one.round,pair).now,one.seen[1]);
 }
 // A fair shuffle starts with each of the 12 about 50 times in 600.
 a.equal(firsts.size,12);for(const n of firsts.values())a.ok(n>15&&n<100,String(n));
 const only=play(fitRound(newRound,['q0'],all),all).round;a.equal(shuffledAgain(only,all).now,'q0');
});
test('choosing other topics, and questions that come or go during practice, never repeat or lose one',()=>{
 const {newRound,fitRound,nextOf,placeOf}=require('../.build/apps/web/src/modules/learning/learning-practice'),ids=Array.from({length:10},(_,i)=>'q'+i),all=()=>true,even=id=>Number(id.slice(1))%2===0;
 for(let n=0;n<200;n++){
  let round=fitRound(newRound,ids,all);const seen=[round.now],go=view=>{round=nextOf(round,view);if(round.now)seen.push(round.now);};go(all);go(all);
  const before=round.now;round=fitRound(round,ids,even);a.ok(round.now===null||even(round.now));if(round.now!==null&&round.now!==before)seen.push(round.now);a.equal(placeOf(round,even).total,5);a.equal(fitRound(round,ids,even),round);
  while(round.now!==null)go(even);a.deepEqual(placeOf(round,even),{at:5,total:5});
  // Back to all topics, with q9 deleted and q10 added: what is left follows, each once.
  const now=[...ids.slice(0,9),'q10'];round=fitRound(round,now,all);if(round.now)seen.push(round.now);while(round.now!==null)go(all);
  a.equal(new Set(seen).size,seen.length);a.deepEqual(seen.filter(id=>id!=='q9').sort(),[...now].sort());
 }
});
