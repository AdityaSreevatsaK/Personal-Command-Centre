// Focused controller integration, synthetic trusted port only. No production storage/auth.
const {test}=require('node:test');
const a=require('node:assert/strict');
const {createDirectoryController}=require('../.build/apps/web/src/modules/gateway/directory-controller');
const {apply}=require('../.build/apps/api/src/modules/gateway/domain');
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
test('lost committed response never replays or unlocks on fresh read; exact receipt and admission resolve',async()=>{
 const h=harness(),c=h.controller(),submit=h.port.submit;h.port.submit=async(...args)=>{await submit(...args);throw Error('lost response')};await c.refresh();a.deepEqual(await c.mutate(createCategory),{ok:false,code:'UNAVAILABLE'});a.equal(c.getSnapshot().canReconcile,true);a.equal(c.getSnapshot().writeBlocked,true);
 await c.refresh();a.equal(c.getSnapshot().directory.categories.length,1);a.equal(c.getSnapshot().writeBlocked,true);await c.mutate(createCategory);a.equal(h.submitted.length,1);
 const receipt=h.receipts.get(h.submitted[0].key),reconcile=h.port.reconcile;h.port.reconcile=async()=>({...receipt,attemptKey:'another-key'});await c.reconcile();a.equal(c.getSnapshot().writeBlocked,true);
 h.port.reconcile=async()=>({...receipt,snapshot:{...receipt.snapshot,writeAdmission:'blocked'}});await c.reconcile();a.equal(c.getSnapshot().writeBlocked,true);
 h.port.reconcile=reconcile;await c.reconcile();a.equal(c.getSnapshot().writeBlocked,false);a.equal(c.getSnapshot().resetVersion,1);a.equal(c.getSnapshot().canReconcile,false);a.deepEqual(h.checked,[h.submitted[0].key]);a.equal(h.submitted.length,1);c.dispose();
});
test('no-effect proof retains editor version; malformed projection and durable blocked fresh view fail closed',async()=>{
 const h=harness(),c=h.controller();h.setAdmission('blocked');await c.refresh();a.equal(c.getSnapshot().writeBlocked,true);await c.mutate(createCategory);a.equal(h.submitted.length,0);
 h.setAdmission('clear');await c.refresh();h.port.submit=async(key)=>({attemptKey:key,outcome:'unresolved'});await c.mutate(createCategory);a.equal(c.getSnapshot().canReconcile,true);
 h.port.reconcile=async(key)=>({attemptKey:key,outcome:'not-applied',snapshot:{...h.snapshot(),projection:{...h.snapshot().projection,complete:false}}});await c.reconcile();a.equal(c.getSnapshot().writeBlocked,true);
 h.port.reconcile=async(key)=>({attemptKey:key,outcome:'not-applied',snapshot:h.snapshot()});await c.reconcile();a.equal(c.getSnapshot().writeBlocked,false);a.equal(c.getSnapshot().resetVersion,0);a.match(c.getSnapshot().notice,/not applied/);c.dispose();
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
