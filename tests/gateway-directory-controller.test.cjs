// Focused controller integration, synthetic trusted port only. No production storage/auth.
const {test}=require('node:test');
const a=require('node:assert/strict');
const {createDirectoryController,CHECKING,UNKNOWN}=require('../.build/apps/web/src/modules/gateway/directory-controller');
const {apply}=require('../.build/apps/api/src/modules/gateway/domain');
const {SETTLED_MS}=require('../.build/apps/web/src/core/settle-write');
const {quickWaits}=require('../packages/testing/quick-waits.cjs');
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
function harness(){
 let scope={ownerId:'owner-a',viewKey:'session-a',authorityEpoch:1,visibility:'approved'}, state={ownerId:'owner-a',directory:{categories:[],links:[]}}, admission='clear',serial=0,keyCount=0;
 const listeners=new Set(),submitted=[],checked=[];const receipts=new Map();
 const snapshot=()=>({scope:{...scope},writeAdmission:admission,projection:{scope:{...scope},complete:true,categories:state.directory.categories.map(c=>({...c,ownerId:scope.ownerId,visibility:'approved'})),links:state.directory.links.map(l=>({...l,ownerId:scope.ownerId,visibility:'approved'}))}});
 const port={currentScope:()=>scope,subscribeScope:fn=>{listeners.add(fn);return()=>listeners.delete(fn)},read:async()=>snapshot(),submit:async(key,command,signal)=>{submitted.push({key,command,signal});const r=apply(state,scope.ownerId,command,command.kind.startsWith('create')?'row-'+(++serial):undefined);if(r.ok)state=r.state;const reply=r.ok?{attemptKey:key,outcome:'committed',snapshot:snapshot()}:{attemptKey:key,outcome:'not-applied',code:r.code,snapshot:snapshot()};receipts.set(key,reply);return reply;},reconcile:async(key)=>{checked.push(key);return receipts.get(key)??{attemptKey:key,outcome:'unresolved'}}};
 return {port,snapshot,submitted,checked,receipts,setAdmission:v=>admission=v,setScope:v=>{scope=v;for(const f of listeners)f()},controller:()=>createDirectoryController(port,()=>`attempt-${++keyCount}`)};
}
const createCategory={kind:'createCategory',label:'Reading',order:10};
test('connected CRUD uses exact domain, fresh read, immutable command and confirmed revisions',async()=>{
 const h=harness(),c=h.controller();a.equal(c.getSnapshot().writeBlocked,true);await c.refresh();a.equal(c.getSnapshot().status,'ready');a.equal(c.getSnapshot().writeBlocked,false);
 a.deepEqual(await c.mutate(createCategory),{ok:true});const cat=c.getSnapshot().directory.categories[0];a.equal(cat.label,'Reading');
 a.deepEqual(await c.mutate({kind:'createLink',categoryId:cat.id,label:'Reference',url:'https://example.invalid/',order:1}),{ok:true});let link=c.getSnapshot().directory.links[0];a.equal(link.revision,1);
 a.deepEqual(await c.mutate({kind:'deleteCategory',id:cat.id,revision:1}),{ok:false,code:'CONFLICT'});a.equal(c.getSnapshot().writeBlocked,false);
 a.deepEqual(await c.mutate({kind:'editLink',id:link.id,revision:1,categoryId:cat.id,label:'Changed',url:link.url,order:2}),{ok:true});link=c.getSnapshot().directory.links[0];a.equal(link.revision,2);
 a.deepEqual(await c.mutate({kind:'deleteLink',id:link.id,revision:1}),{ok:false,code:'PRECONDITION_FAILED'});
 a.deepEqual(await c.mutate({kind:'deleteLink',id:link.id,revision:2}),{ok:true});a.deepEqual(await c.mutate({kind:'deleteCategory',id:cat.id,revision:1}),{ok:true});
 a.deepEqual(c.getSnapshot().directory,{categories:[],links:[]});a.ok(h.submitted.every(x=>Object.isFrozen(x.command)));a.equal(new Set(h.submitted.map(x=>x.key)).size,h.submitted.length);c.dispose();
});
test('a lost answer is never sent again; a fresh list, another key or a closed directory does not settle it, its own receipt does',async t=>{
 quickWaits(t);const h=harness(),c=h.controller(),submit=h.port.submit,reconcile=h.port.reconcile,said=[];c.subscribe(()=>said.push(c.getSnapshot().notice));
 h.port.submit=async(...args)=>{await submit(...args);throw Error('lost response')};await c.refresh();
 // Found by itself: the person is told once that it was saved, and nothing is left on the page.
 a.deepEqual(await c.mutate(createCategory),{ok:true});a.deepEqual([c.getSnapshot().writeBlocked,c.getSnapshot().notice,c.getSnapshot().directory.categories.length],[false,'',1]);a.deepEqual([...new Set(said)],['',CHECKING]);a.equal(h.submitted.length,1);
 // While no check answers, one message stays and nothing else can be saved.
 h.port.reconcile=async()=>{throw Error('no answer')};a.deepEqual(await c.mutate({...createCategory,label:'Second'}),{ok:false,code:'UNAVAILABLE'});a.deepEqual([c.getSnapshot().canReconcile,c.getSnapshot().writeBlocked,c.getSnapshot().notice],[true,true,UNKNOWN]);
 await c.refresh();a.equal(c.getSnapshot().directory.categories.length,2);a.equal(c.getSnapshot().writeBlocked,true);await c.mutate(createCategory);a.equal(h.submitted.length,2);
 const key=h.submitted[1].key,receipt=h.receipts.get(key);
 for(const wrong of [{...receipt,attemptKey:'another-key'},{...receipt,snapshot:{...receipt.snapshot,writeAdmission:'blocked'}}]){h.port.reconcile=async()=>wrong;await c.reconcile();a.deepEqual([c.getSnapshot().writeBlocked,c.getSnapshot().notice],[true,UNKNOWN]);}
 h.checked.length=0;h.port.reconcile=reconcile;await c.reconcile();a.deepEqual([c.getSnapshot().writeBlocked,c.getSnapshot().resetVersion,c.getSnapshot().canReconcile,c.getSnapshot().notice],[false,1,false,'']);a.deepEqual(h.checked,[key]);a.equal(h.submitted.length,2);c.dispose();
});
test('no record means not saved only once it is too late for the save and nothing else is being saved',async t=>{
 const waits=quickWaits(t),h=harness(),c=h.controller();let reads=0;const read=h.port.read;h.port.read=async()=>{reads++;return read();};
 h.port.submit=async key=>({attemptKey:key,outcome:'unresolved'});h.port.reconcile=async key=>{h.checked.push(key);return {attemptKey:key,outcome:'unrecorded'};};
 await c.refresh();reads=0;a.deepEqual(await c.mutate(createCategory),{ok:false,code:'UNSAVED'});a.deepEqual([h.checked.length,reads,c.getSnapshot().writeBlocked,c.getSnapshot().notice,c.getSnapshot().resetVersion],[5,1,false,'',0]);
 a.ok(waits.slice(0,5).reduce((sum,ms)=>sum+ms,0)>=SETTLED_MS);
 // A closed or unusable list is no proof either.
 for(const spoil of [x=>({...x,writeAdmission:'blocked'}),x=>({...x,projection:{...x.projection,complete:false}})]){
  h.port.read=async()=>spoil(h.snapshot());a.equal((await c.mutate(createCategory)).code,'UNAVAILABLE');a.equal(c.getSnapshot().notice,UNKNOWN);
  h.port.read=read;await c.reconcile();a.equal(c.getSnapshot().writeBlocked,false);a.match(c.getSnapshot().notice,/was not saved/);
 }
 c.dispose();
});
test('a closed directory accepts nothing, is read again quietly, and says so once if it stays closed',async t=>{
 quickWaits(t);const h=harness(),c=h.controller(),until=async done=>{for(let i=0;i<50&&!done();i++)await new Promise(r=>setImmediate(r));a.ok(done());};
 h.setAdmission('blocked');await c.refresh();a.deepEqual([c.getSnapshot().writeBlocked,c.getSnapshot().notice],[true,'']);await c.mutate(createCategory);a.equal(h.submitted.length,0);
 h.setAdmission('clear');await until(()=>!c.getSnapshot().writeBlocked);
 h.setAdmission('blocked');await c.refresh();await until(()=>c.getSnapshot().notice!=='');a.match(c.getSnapshot().notice,/cannot be saved right now/);a.equal(c.getSnapshot().status,'ready');c.dispose();
});
test('coming back to the page asks once more about a save that stayed unknown, however often the tab is switched',async t=>{
 const waits=quickWaits(t);const page=new EventTarget(),tab=Object.assign(new EventTarget(),{visibilityState:'visible'});globalThis.window=page;globalThis.document=tab;t.after(()=>{delete globalThis.window;delete globalThis.document;});
 const h=harness(),c=h.controller(),submit=h.port.submit,reconcile=h.port.reconcile;await c.refresh();h.port.submit=async(...args)=>{await submit(...args);throw Error('lost response')};h.port.reconcile=async()=>{throw Error('no answer')};
 a.equal((await c.mutate(createCategory)).code,'UNAVAILABLE');h.port.reconcile=reconcile;h.checked.length=waits.length=0;for(let i=0;i<5;i++)tab.dispatchEvent(new Event('visibilitychange'));for(let i=0;i<20;i++)await new Promise(r=>setImmediate(r));a.deepEqual([h.checked.length,waits],[1,[3000]]);
 a.deepEqual([c.getSnapshot().writeBlocked,c.getSnapshot().notice,c.getSnapshot().directory.categories.length],[false,'',1]);a.equal(h.submitted.length,1);c.dispose();
});
test('verified scope replacement retires and aborts a pending request; late response cannot restore data',async()=>{
 const h=harness(),c=h.controller();await c.refresh();const pending=deferred();let signal;h.port.submit=async(key,cmd,s)=>{signal=s;return pending.promise};const p=c.mutate(createCategory);a.equal(c.getSnapshot().busy,true);
 h.setScope({ownerId:'owner-b',viewKey:'session-b',authorityEpoch:2,visibility:'approved'});a.equal(signal.aborted,true);a.equal(c.getSnapshot().directory,null);a.equal(c.getSnapshot().retired,true);
 pending.resolve({attemptKey:'attempt-1',outcome:'committed',snapshot:h.snapshot()});a.deepEqual(await p,{ok:false,code:'UNAUTHENTICATED'});a.equal(c.getSnapshot().directory,null);await c.refresh();a.equal(c.getSnapshot().retired,true);c.dispose();
});
test('one pending operation and invalid directory response never expose partial data',async()=>{
 const h=harness(),c=h.controller();const pending=deferred();let reads=0;h.port.read=async()=>{reads++;return pending.promise};const p=c.refresh();await c.refresh();a.equal(reads,1);await c.mutate(createCategory);a.equal(h.submitted.length,0);
 pending.resolve({...h.snapshot(),projection:{...h.snapshot().projection,complete:false}});await p;a.equal(c.getSnapshot().status,'unavailable');a.equal(c.getSnapshot().directory,null);a.equal(c.getSnapshot().writeBlocked,true);
 h.port.read=async()=>h.snapshot();await c.refresh();a.equal(c.getSnapshot().status,'ready');c.dispose();
});
