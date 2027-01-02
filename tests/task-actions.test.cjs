// Homepage task changes: never sent twice, always checked against the revision shown, and
// a list that counts what it does not show. All data is synthetic.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createTaskActions}=require('../.build/apps/web/src/modules/productivity/task-actions.js');
const {WriteRefused,createScopedProductivityWrite}=require('../.build/apps/web/src/core/scoped-write.js'),{ReadError}=require('../.build/apps/web/src/core/scoped-read.js');
const {canTick}=require('../.build/apps/web/src/modules/productivity/task-moves.js');
const {projectDailyPriorities,decodeDailyPriorities}=require('../.build/packages/shared-core/daily-overview.js');
const {dueGroups,dayTotals}=require('../.build/apps/web/src/modules/workspace/home-day.js');
const ist=(day,time)=>Date.parse(day+'T'+time+':00+05:30'),iso=(day,time)=>new Date(ist(day,time)).toISOString(),endOf=day=>day+'T18:29:59.999Z';
const now=ist('2027-01-10','16:00');

test('a tick sends the shown revision once; an unconfirmed one is looked up, never repeated',async()=>{
 const sent=[],checks=[];let fail='',found=false;
 const actions=createTaskActions(onSend=>({change:async(item,action,{key})=>{if(fail==='before')throw Error('gate');onSend();sent.push([item.id,item.revision,action.op,key]);if(fail)throw Error('lost');return {id:item.id,kind:'task',revision:item.revision+1};},
  reconcile:async original=>{checks.push([original.key,original.method,original.expectedRevision]);if(!found)throw Error('unknown');return {};}}),()=>'key-'+sent.length,()=>now);
 const state=actions.getSnapshot,target={id:'t',title:'Water plants',due:endOf('2027-01-10'),priority:'normal',revision:3};
 assert.equal(await actions.tick(target),'saved');assert.equal(state().changed,1);const {last}=state();assert.deepEqual([last.state,last.task.revision],['done',4]);
 assert.equal(await actions.tick(target),'refused');assert.equal(sent.length,1,'a row still showing revision 3 sends nothing');
 await actions.undo(last.task);assert.deepEqual(sent[1],['t',4,'reopen','key-1'],'undo acts on the revision just written');
 fail='before';assert.equal(await actions.tick({...target,revision:5}),'refused');assert.equal(state().phase,'refused');assert.equal(state().changed,2);
 fail='after';assert.equal(await actions.tick({...target,revision:5}),'unconfirmed');assert.equal(state().changed,3,'the list is reread');
 assert.equal(await actions.tick({...target,id:'other'}),'refused');assert.equal(sent.length,3,'nothing else is sent while one change is unconfirmed');
 assert.equal(await actions.check(),false);assert.equal(state().phase,'idle');assert.equal(state().unknown,true);assert.deepEqual(checks,[['key-2','PATCH',6]]);assert.equal(sent.length,3);
 fail='before';assert.equal(await actions.tick({...target,revision:5}),'refused');assert.equal(state().unknown,true,'the first try may still be stored');fail='after';
 await actions.tick({...target,revision:5});found=true;assert.equal(await actions.check(),true);assert.equal(state().last.task.revision,6);assert.equal(sent.length,4);
});

test('a task that is stored as a goal is ticked as one, stays finished after the next read and can be put back',async()=>{
 const sent=[],actions=createTaskActions(onSend=>({change:async(item,{op})=>{onSend();sent.push([item.kind,op]);return {id:item.id,kind:item.kind,revision:item.revision+1};}}),()=>'key',()=>now);
 const stored={id:'g',kind:'goal',title:'g',due:endOf('2027-01-10'),priority:'normal',status:'open',deleted:false,revision:1,updatedAt:iso('2027-01-09','09:00'),milestones:[]},shown=row=>dueGroups(projectDailyPriorities([row],now,3),actions.getSnapshot().results,now).today.rows.map(x=>[x.kind,x.doneAt!==null]);
 const [{doneAt,next,...task}]=dueGroups(projectDailyPriorities([stored],now,3),[],now).today.rows;assert.equal(await actions.tick(task),'saved');
 // The summary lists finished tasks only, so this page remembers it.
 actions.reread();const finished={...stored,status:'complete',revision:2};assert.deepEqual(shown(finished),[['goal',true]]);assert.equal(dayTotals(projectDailyPriorities([finished],now,3),actions.getSnapshot().results,now).cleared,true);
 assert.deepEqual(shown({...stored,revision:3}),[['goal',false]],'reopened in the planner');
 await actions.undo(actions.getSnapshot().results[0].task);assert.deepEqual(sent,[['goal','complete'],['goal','reopen']]);
});

test('a change stopped by a dropped connection was never sent, and one that was sent can still be looked up by its key',async()=>{
 const sent=[],headers={'Idempotency-Key':'key-1','X-CSRF-Token':'c'.repeat(43)};let down=true,cut=false;
 const write=createScopedProductivityWrite({verify:async()=>{if(down)throw new ReadError('unreached');return true;},csrf:()=>'c'.repeat(43),invalidate(){}},async(url,init)=>{sent.push([url,init.headers.get('Idempotency-Key')]);if(cut)down=true;return Response.json({ok:true,data:{}});});
 const add=()=>write('/api/v1/tasks',{method:'POST',headers,body:'{}'}),ask=()=>write('/api/v1/productivity/reconcile',{method:'POST',headers:{...headers,'X-PCC-Productivity-Operation':'POST:task:collection'}}),unsent=error=>error instanceof WriteRefused&&error.reason==='unreached';
 await assert.rejects(add(),unsent);assert.equal(sent.length,0);
 // Down only after it was sent: whether it was saved is not known, and must not be called refused.
 down=false;cut=true;await assert.rejects(add(),error=>!(error instanceof WriteRefused));assert.equal(sent.length,1);await assert.rejects(ask(),unsent);
 let answer=new WriteRefused('unreached');const checks=[],actions=createTaskActions(onSend=>({change:async()=>{onSend();throw Error('lost');},reconcile:async original=>{checks.push(original.key);if(answer)throw answer;return {};}}),()=>'original',()=>now);
 const target={id:'t',title:'Water plants',due:endOf('2027-01-10'),priority:'normal',revision:3};assert.equal(await actions.tick(target),'unconfirmed');
 assert.equal(await actions.check(),false);assert.equal(actions.getSnapshot().phase,'unconfirmed');answer=null;assert.equal(await actions.check(),true);assert.deepEqual(checks,['original','original']);
});

test('a repeating task is ticked only when undoing it leaves every later date alone',()=>{
 const due=day=>({due:endOf(day)});
 assert.equal(canTick(due('2027-01-10'),now),true);
 for(const [day,repeat] of [['2027-01-10','day/1///2026-12-01'],['2027-01-01','week/2/15//2026-12-28'],['2027-01-31','month/1///2026-10-31']])assert.equal(canTick({...due(day),repeat},now),true,repeat);
 // A month end held to a shorter month would forget the 31st, and a last date drops its rule.
 assert.equal(canTick({...due('2027-02-28'),repeat:'month/1///2027-01-31'},ist('2027-02-28','09:00')),false);
 assert.equal(canTick({...due('2027-01-10'),repeat:'day/1//2027-01-10/2027-01-01'},now),false);
});

test('an earlier form of the homepage reply still reads, and "All done" counts goals and hidden tasks',()=>{
 const row=(id,extra)=>({id,kind:'task',title:id,due:endOf('2027-01-10'),priority:'normal',status:'open',deleted:false,revision:2,updatedAt:iso('2027-01-09','09:00'),milestones:[],...extra});
 const finished=(id,extra)=>row(id,{status:'complete',updatedAt:iso('2027-01-10','11:00'),...extra});
 const items=[...['a','b','c','d','e','f'].map(id=>row(id)),row('timed',{due:iso('2027-01-10','09:00')}),row('old',{due:endOf('2027-01-08')}),finished('done'),finished('later',{due:endOf('2027-01-12')}),finished('undated',{due:null}),finished('before',{updatedAt:iso('2027-01-09','23:59')}),finished('gone',{deleted:true})];
 const first=projectDailyPriorities(items,now),second=projectDailyPriorities(items,now,2),dayRows=(...args)=>dueGroups(...args).today.rows;
 assert.deepEqual(Object.keys(first),['mode','observedAt','horizonDays','overdue','today','upcoming','milestones']);assert.ok(first.today.items.every(x=>!('revision' in x)),'an open older tab still reads the first form');
 for(const form of [first,second])assert.deepEqual(decodeDailyPriorities(JSON.parse(JSON.stringify(form))),form);
 assert.equal(decodeDailyPriorities({...first,done:second.done}),null);assert.equal(decodeDailyPriorities({...second,mode:first.mode}),null);
 assert.equal(second.carried,1,'an item due earlier today is not carried over');assert.deepEqual(second.done.items.map(x=>x.id).sort(),['done','later','undated']);
 assert.deepEqual(dayRows(second,[],now).map(x=>[x.id,x.doneAt!==null]),[['old',false],['timed',false],['a',false],['b',false],['c',false],['d',false],['done',true]]);assert.equal(dueGroups(second,[],now).today.unlisted,2);
 assert.deepEqual(dayTotals(second,[],now),{carried:1,open:8,done:1,cleared:false});assert.equal(dayTotals(first,[],now).cleared,false);
 const cleared=extra=>dayTotals(projectDailyPriorities([finished('done'),...extra],now,2),[],now).cleared;
 assert.equal(cleared([]),true);assert.equal(cleared([row('goal',{kind:'goal'})]),false,'a goal due today is still open');assert.equal(cleared([row('next',{due:endOf('2027-01-11')})]),true);
 // A change shows in its place before the summary is read again.
 const task={id:'b',title:'b',due:endOf('2027-01-10'),priority:'normal',revision:3},result=state=>[{task,state,at:now,next:null,settled:false}];
 assert.deepEqual(dayRows(second,result('done'),now).map(x=>x.id),dayRows(second,[],now).map(x=>x.id));assert.ok(!dayRows(second,result('gone'),now).some(x=>x.id==='b'));
});

test('what is due is grouped by the day in India, complete, and with no open item twice',()=>{
 const row=(id,due,extra)=>({id,kind:'task',title:id,due,priority:'normal',status:'open',deleted:false,revision:1,updatedAt:iso('2027-01-09','09:00'),milestones:[],...extra});
 const items=[row('carried',iso('2027-01-09','23:59')),row('first-minute',iso('2027-01-10','00:00')),row('last-minute',endOf('2027-01-10')),row('tomorrow',iso('2027-01-11','00:00')),row('tomorrow-night',endOf('2027-01-11')),
  row('goal',iso('2027-01-12','00:00'),{kind:'goal',milestones:[{id:'m',title:'Sample step',done:false}]}),row('seventh-day',endOf('2027-01-17')),row('eighth-day',iso('2027-01-18','00:00')),row('undated',null)];
 const grouped=(rows,at,results=[])=>{const reply=projectDailyPriorities(rows,at,3);assert.deepEqual(decodeDailyPriorities(JSON.parse(JSON.stringify(reply))),reply);return dueGroups(reply,results,at);},ids=({today,tomorrow,week})=>[today,tomorrow,week].map(group=>group.rows.map(x=>x.id));
 const expected=[['carried','first-minute','last-minute'],['tomorrow','tomorrow-night'],['goal','seventh-day']];
 for(const time of ['00:00','16:00','23:59'])assert.deepEqual(ids(grouped(items,ist('2027-01-10',time))),expected,time);
 assert.deepEqual(ids(grouped(items,ist('2027-01-11','00:00'))),[['carried','first-minute','last-minute','tomorrow','tomorrow-night'],['goal'],['seventh-day','eighth-day']]);
 assert.deepEqual(grouped(items,now).week.rows[0].step,{title:'Sample step',remaining:1});
 // The reply names the first step of a task in the same list as that of a goal.
 const task=row('packing',endOf('2027-01-10')),reply=projectDailyPriorities([task],now,3);
 assert.deepEqual(dueGroups({...reply,milestones:{total:1,items:[{goalId:'packing',goalTitle:'packing',goalDue:task.due,milestoneId:'m',title:'Sample step',remaining:2}]}},[],now).today.rows[0].step,{title:'Sample step',remaining:2});
 // Nothing is cut from the reply. A long group holds rows back, but not only what is due today.
 const many=[...Array.from({length:20},(_,i)=>row('old'+i,endOf('2027-01-08'))),...Array.from({length:20},(_,i)=>row('new'+i,endOf('2027-01-10')))],{today}=grouped(many,now),shown=today.rows.filter(x=>!x.extra);
 assert.deepEqual([today.rows.length,today.unlisted,shown.length,shown.filter(x=>x.id.startsWith('new')).length],[40,0,5,3]);
 // A repeat ticked today is finished today and open on its next date.
 const daily=row('daily',endOf('2027-01-10'),{repeat:'day/1///2026-12-01'}),result=settled=>[{task:{id:'daily',title:'daily',due:daily.due,priority:'normal',revision:2,repeat:daily.repeat},state:'done',at:now,next:endOf('2027-01-11'),settled}];
 assert.deepEqual(ids(grouped([daily],now,result(false))),[['daily'],[],[]]);
 const after=grouped([{...daily,due:endOf('2027-01-11'),revision:2}],now,result(true));assert.deepEqual([after.today,after.tomorrow].map(group=>group.rows.map(x=>x.doneAt!==null)),[[true],[false]]);
 // A second tick would replace that finished row, its Undo and its count, so the next date waits until tomorrow.
 assert.deepEqual([after.today,after.tomorrow].map(group=>group.rows[0].later===true),[false,true]);
 const next=grouped([{...daily,due:endOf('2027-01-11'),revision:2}],ist('2027-01-11','09:00'),result(true)).today.rows;assert.deepEqual(next.map(x=>[x.doneAt,x.later===true]),[[null,false]]);
 // An older server's reply that ends inside Tomorrow says so there too, and not when a later item is listed.
 const older=days=>{const {tomorrow,week}=dueGroups(projectDailyPriorities(days.map((day,i)=>row('t'+i,endOf('2027-01-'+day))),now),[],now);return [tomorrow,week].map(group=>[group.unlisted,group.cut]);};
 assert.deepEqual(older([11,11,11,11,11,12]),[[2,true],[2,true]]);assert.deepEqual(older([11,11,11,12,12]),[[0,false],[1,false]]);assert.deepEqual(older([11,11,11,11]),[[0,false],[0,false]]);
});

test('calendar events, later repeats and festivals stand on their own day, once, and none is hidden without being counted',()=>{
 const row=(id,due,extra)=>({id,kind:'task',title:id,due,priority:'normal',status:'open',deleted:false,revision:1,updatedAt:iso('2027-01-09','09:00'),milestones:[],...extra});
 const event=(title,start,end,allDay=false)=>({title,start,end,allDay,location:null}),timed=(title,day,from,to)=>event(title,iso(day,from),iso(day,to));
 const due=(rows,also)=>dueGroups(rows&&projectDailyPriorities(rows,now,3),[],now,null,also),names=group=>group.rows.map(x=>x.kind==='event'?x.event.title:x.id);
 const events=[timed('lunch','2027-01-11','13:00','14:00'),event('trip','2027-01-08','2027-01-13',true),event('fair','2027-01-13','2027-01-15',true),timed('last','2027-01-17','23:00','23:59'),timed('beyond','2027-01-18','00:00','01:00'),timed('over','2027-01-09','10:00','11:00')];
 const tasks=[row('today',endOf('2027-01-10')),row('early',iso('2027-01-11','09:00')),row('any time',endOf('2027-01-11'))];
 for(const [rows,expected] of [[tasks,[['trip','today'],['early','lunch','any time'],['fair','last']]],[null,[['trip'],['lunch'],['fair','last']]]]){const {today,tomorrow,week}=due(rows,{events});assert.deepEqual([today,tomorrow,week].map(names),expected);}
 // A busy calendar takes no task's place, and what ended first is held back first.
 const busy=due(Array.from({length:9},(_,i)=>row('t'+i,endOf('2027-01-10'))),{events:Array.from({length:9},(_,i)=>timed('e'+i,'2027-01-10','1'+i+':00','1'+i+':30'))}).today;
 assert.deepEqual([busy.rows.length,names({rows:busy.rows.filter(x=>!x.extra)})],[18,['e5','e6','e7','e8','t0','t1','t2','t3','t4']]);
 // Each repeat once, on its next date after the open one, and only within the seven days.
 const repeats=due([row('daily',iso('2027-01-10','19:00'),{repeat:'day/1///2026-12-01'}),row('late',endOf('2027-01-08'),{repeat:'week/1/15//2026-12-28'}),row('monthly',endOf('2027-01-10'),{repeat:'month/1///2027-01-10'}),row('ends',endOf('2027-01-10'),{repeat:'day/1//2027-01-10/2027-01-01'})],{});
 assert.deepEqual([repeats.today,repeats.tomorrow,repeats.week].map(group=>group.repeats.map(x=>[x.id,x.due])),[[],[['daily',iso('2027-01-11','19:00')],['late',endOf('2027-01-11')]],[]]);assert.equal(repeats.week.again,true,'the days after tomorrow are not called free');
 // Minor reviewed dates as much as major festivals, and a date listed twice under one name once.
 const named=due([],{festivals:[{id:'republic-day',title:'Republic Day',date:'2027-01-16'},{id:'datta-jayanti',title:'Datta Jayanti',date:'2027-01-11'},{id:'x',title:'Sample day',date:'2027-01-11'},{id:'y',title:'Sample day',date:'2027-01-11'},{id:'z',title:'Later',date:'2027-01-18'}]});
 assert.deepEqual([named.today,named.tomorrow,named.week].map(group=>group.festivals.length),[0,2,1]);
});
