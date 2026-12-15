const test=require('node:test'),a=require('node:assert/strict');
const {createProductivityClient}=require('../.build/apps/web/src/modules/productivity/client');
const {createProductivityLifecycle}=require('../.build/apps/web/src/modules/productivity/session-lifecycle');
function fixture(){
 const requests=[];
 const client=createProductivityClient(()=> 'fixture-csrf',(url,init)=>new Promise((resolve,reject)=>requests.push({url,init,resolve:data=>resolve(Response.json({ok:true,data})),reject})));
 return {client,requests};
}
const item=(title='Synthetic item')=>({id:'fixture-item',kind:'task',title,due:null,priority:'normal',category:null,status:'open',revision:1,milestones:[]});
const page=title=>({items:[item(title)],nextCursor:'fixture.cursor'});
const receipt={id:'fixture-item',kind:'task',revision:2};
const draft={form:{title:'Synthetic draft',due:null,priority:'high',category:'Synthetic category'},editingId:'fixture-item',milestoneGoal:'fixture-goal',milestoneTitle:'Synthetic milestone',confirm:true};
async function loaded(view,f,title){const result=view.load('task',null);f.requests.at(-1).resolve(page(title));a.equal(await result,true)}
function cleared(view){const s=view.snapshot();a.deepEqual(s.items,[]);a.equal(s.draft.form.title,'');a.equal(s.draft.form.category,null);a.equal(s.draft.editingId,null);a.equal(s.draft.milestoneGoal,null);a.equal(s.draft.milestoneTitle,'');a.equal(s.draft.confirm,false);a.equal(s.cursor,null);a.equal(s.nextCursor,null);a.equal(s.loading,false);a.equal(s.busy,false);a.equal(s.error,null);a.equal(s.needsRefresh,true)}
function trusted(){const proofs=new Map();const life=createProductivityLifecycle((ticket,evidence)=>proofs.get(ticket)?.proof===evidence?proofs.get(ticket).outcome:null);return {life,prove(ticket,outcome){const proof={};proofs.set(ticket,{proof,outcome});return proof}}}

test('session/profile or client replacement retires records and drafts and stale cleanup cannot revoke new view',async()=>{
 const life=createProductivityLifecycle(),f=fixture(),g=fixture(),session={},profile={};const old=life.bind(session,f.client);
 await loaded(old,f);a.equal(old.setDraft(draft),true);a.equal(life.bind(session,f.client),old);
 const next=life.bind(profile,f.client);a.equal(old.isActive(),false);cleared(old);cleared(next);
 await loaded(next,f);a.equal(next.setDraft(draft),true);const last=life.bind(profile,g.client);cleared(next);cleared(last);
 life.unmount(next);a.equal(last.isActive(),true);life.revoke();cleared(last);a.equal(life.pendingMutation(),null);
});
test('late and superseded reads cannot repopulate retired state or mutate current state',async()=>{
 const life=createProductivityLifecycle(),f=fixture(),g=fixture(),old=life.bind({},f.client);
 const p=old.load('task',null),first=f.requests[0];const next=life.bind({},g.client);a.equal(first.init.signal.aborted,true);
 await loaded(next,g,'Current synthetic item');first.resolve(page('Old synthetic item'));a.equal(await p,false);cleared(old);
 const p1=next.load('task','first'),r1=g.requests.at(-1),p2=next.load('task','second'),r2=g.requests.at(-1);a.equal(r1.init.signal.aborted,true);
 r2.resolve(page('Newest synthetic item'));a.equal(await p2,true);r1.reject(Error('late'));a.equal(await p1,false);a.equal(next.snapshot().items[0].title,'Newest synthetic item');a.equal(next.snapshot().error,null);
 const p3=next.load('task',null),r3=g.requests.at(-1);life.revoke();r3.reject(Error('revoked'));a.equal(await p3,false);cleared(next);
 for(const action of [()=>next.load('task',null),()=>next.create(),()=>next.change('fixture-item',{op:'complete'}),()=>next.remove('fixture-item')])a.equal(await action(),false);
 a.equal(next.setDraft(draft),false);a.equal(g.requests.length,4);
});
test('ambiguous current write remains blocked after refresh, draft and repeated user action',async()=>{
 const {life,prove}=trusted(),f=fixture(),v=life.bind({},f.client);await loaded(v,f);v.setDraft(draft);
 const write=v.create(),attempt=life.pendingMutation();a.equal(attempt.status,'in_flight');a.equal(f.requests[1].init.method,'POST');a.ok(f.requests[1].init.headers.get('Idempotency-Key'));
 a.equal(life.reconcile(v,attempt.ticket,prove(attempt.ticket,'committed')),false);a.equal(await v.create(),false);a.equal(await v.load('task',null),false);
 f.requests[1].reject(Error('ambiguous'));a.equal(await write,false);a.equal(life.pendingMutation().status,'unresolved');a.equal(v.snapshot().error,'CHANGE_UNCONFIRMED');a.equal(v.snapshot().mutationBlocked,true);
 await loaded(v,f);a.equal(v.snapshot().needsRefresh,false);a.equal(v.setDraft(draft),true);a.equal(v.snapshot().mutationBlocked,true);
 for(const action of [()=>v.create(),()=>v.change('fixture-item',{op:'complete'}),()=>v.remove('fixture-item')])a.equal(await action(),false);
 a.equal(f.requests.length,3);a.equal(life.reconcile(v,attempt.ticket,{outcome:'committed'}),false);a.equal(life.reconcile(v,Symbol(),prove(attempt.ticket,'committed')),false);
 a.equal(life.reconcile(v,attempt.ticket,prove(attempt.ticket,'committed')),true);a.equal(life.pendingMutation(),null);cleared(v);
 a.equal(await v.create(),false);await loaded(v,f);v.setDraft(draft);const next=v.create();a.equal(f.requests.length,5);a.notEqual(f.requests[4].init.headers.get('Idempotency-Key'),f.requests[1].init.headers.get('Idempotency-Key'));f.requests[4].resolve({...receipt,revision:1});a.equal(await next,true);
});
test('retired in-flight attempt remains fenced across remount and late success or rejection',async()=>{
 for(const rejected of [false,true]){
  const {life,prove}=trusted(),f=fixture(),g=fixture(),old=life.bind({},f.client);await loaded(old,f);const write=old.change('fixture-item',{op:'complete'}),ticket=life.pendingMutation().ticket;
  life.revoke();cleared(old);a.equal(life.pendingMutation().status,'unresolved');const next=life.bind({},g.client);await loaded(next,g);next.setDraft(draft);const before=next.snapshot();
  a.equal(await next.create(),false);a.equal(life.reconcile(old,ticket,prove(ticket,'committed')),false);life.unmount(old);
  if(rejected)f.requests[1].reject(Error('late'));else f.requests[1].resolve(receipt);
  a.equal(await write,false);a.deepEqual(next.snapshot(),before);a.equal(life.pendingMutation().ticket,ticket);a.equal(g.requests.length,1);
  a.equal(life.reconcile(next,ticket,prove(ticket,rejected?'terminal_no_effect':'committed')),true);cleared(next);
 }
});
test('verified reconciliation invalidates outstanding reads and old write settlement cannot clear a new fence',async()=>{
 const {life,prove}=trusted(),f=fixture(),g=fixture(),old=life.bind({},f.client);await loaded(old,f);const write=old.change('fixture-item',{op:'complete'}),ticket=life.pendingMutation().ticket;
 const next=life.bind({},g.client);const read=next.load('task',null),r=g.requests[0];a.equal(life.reconcile(next,ticket,prove(ticket,'committed')),true);a.equal(r.init.signal.aborted,true);r.resolve(page());a.equal(await read,false);cleared(next);
 await loaded(next,g);const newWrite=next.change('fixture-item',{op:'complete'}),newTicket=life.pendingMutation().ticket;a.notEqual(ticket,newTicket);
 f.requests[1].resolve(receipt);a.equal(await write,false);a.equal(life.pendingMutation().ticket,newTicket);a.equal(life.reconcile(next,ticket,prove(ticket,'committed')),false);
 g.requests.at(-1).resolve(receipt);a.equal(await newWrite,true);a.equal(life.pendingMutation(),null);cleared(next);
});
test('no verifier or malformed receipt is fail closed; refresh cannot unlock',async()=>{
 const f=fixture(),life=createProductivityLifecycle(),v=life.bind({},f.client);await loaded(v,f);const write=v.change('fixture-item',{op:'complete'}),ticket=life.pendingMutation().ticket;
 f.requests[1].resolve({...receipt,id:'wrong-item'});a.equal(await write,false);a.equal(life.pendingMutation().status,'unresolved');a.equal(life.reconcile(v,ticket,{outcome:'committed'}),false);
 await loaded(v,f);a.equal(await v.remove('fixture-item'),false);a.equal(f.requests.length,3);
});
test('confirmed matching receipt releases attempt but still requires refresh, without replay',async()=>{
 const life=createProductivityLifecycle(),f=fixture(),v=life.bind({},f.client);await loaded(v,f);const write=v.change('fixture-item',{op:'complete'});
 a.equal(f.requests[1].init.headers.get('If-Match'),'"1"');a.equal(await v.remove('fixture-item'),false);f.requests[1].resolve(receipt);a.equal(await write,true);cleared(v);a.equal(life.pendingMutation(),null);a.equal(v.snapshot().mutationBlocked,false);a.equal(await v.remove('fixture-item'),false);a.equal(f.requests.length,2);
});
