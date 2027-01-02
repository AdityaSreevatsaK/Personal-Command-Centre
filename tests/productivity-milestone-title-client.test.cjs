const test=require('node:test'),a=require('node:assert/strict');
const {milestoneTitleCommand:make}=require('../.build/apps/web/src/modules/productivity/milestone-title');
const {createProductivityClient}=require('../.build/apps/web/src/modules/productivity/client');
const goal={id:'fixture-goal',kind:'goal',revision:7},old={id:'fixture-milestone',title:'Original',done:true};
const command=()=>make('Renamed',old,()=>{throw Error('unexpected allocation')});
test('rename sends existing goal PATCH, captured revision and unchanged milestone identity/state',async()=>{
 const calls=[];const client=createProductivityClient(()=> 'fixture-csrf',async(url,init)=>{calls.push({url,init});return Response.json({ok:true,data:{id:goal.id,kind:'goal',revision:8}})});
 const receipt=await client.change(goal,command());a.equal(receipt.revision,8);a.equal(calls.length,1);
 const {url,init}=calls[0];a.equal(url,'/api/v1/goals/fixture-goal');a.equal(init.method,'PATCH');a.equal(init.credentials,'same-origin');a.equal(init.cache,'no-store');a.equal(init.redirect,'error');a.equal(init.headers.get('If-Match'),'"7"');a.equal(init.headers.get('X-CSRF-Token'),'fixture-csrf');a.match(init.headers.get('Idempotency-Key'),/^[a-f0-9-]{36}$/);a.deepEqual(JSON.parse(init.body),{op:'milestone',id:old.id,title:'Renamed',done:true});
});
test('stale rename receipt is rejected without mutation retry',async()=>{
 let calls=0;const client=createProductivityClient(()=> 'fixture-csrf',async()=>{calls++;return Response.json({ok:false,error:{code:'PRECONDITION_FAILED'}},{status:412})});await a.rejects(client.change(goal,command()),/REQUEST_FAILED/);a.equal(calls,1);
});
test('a new task and its steps are one request, which saving again after a lost answer repeats exactly',async()=>{
 const {newSteps}=require('../.build/apps/web/src/modules/productivity/client'),{createAddKeys}=require('../.build/apps/web/src/modules/productivity/save-lookup');
 const typed=[{id:'s1',title:' Book the room ',done:false},{id:'s2',title:'  ',done:false},{id:'s3',title:'Send the list',done:false}],form={title:'Sample',due:null,priority:'normal',category:null},task=()=>({...form,milestones:newSteps(typed)});
 const bodies=[],client=createProductivityClient(()=>'fixture-csrf',async(_url,init)=>{bodies.push(JSON.parse(init.body));return Response.json({ok:true,data:{id:'new',kind:'task',revision:1}});});
 await client.create('task',task());a.deepEqual(bodies,[{...form,milestones:[{id:'s1',title:'Book the room',done:false},{id:'s3',title:'Send the list',done:false}]}]);
 const keys=createAddKeys(()=>'another');keys.notSaved('first',task(),false);a.equal(keys.keyFor(task()),'first');
 a.equal(newSteps([{id:'s1',title:'a\tb',done:false}]),null);a.deepEqual(newSteps([typed[1]]),[]);
});
test('the export reads past a task with steps and leaves it out',async()=>{
 const {exportMigration}=require('../.build/apps/web/src/modules/productivity/migration'),row=(id,milestones)=>({id,kind:'task',title:id,due:null,priority:'normal',category:null,status:'open',revision:1,milestones});
 const list=async kind=>({items:kind==='task'?[row('a',[]),row('b',[{id:'s1',title:'Step',done:false}])]:[],nextCursor:null}),found=await exportMigration({list},new AbortController().signal);
 a.deepEqual([found.included,found.excluded],[1,1]);
});
