// Notices for to-dos that come due: once for each time, never for an earlier day, and with few questions to the server.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createDueNotices,dueTasks,markDue,nextDueMoment,parseDue,snoozeDue}=require('../.build/apps/web/src/modules/productivity/due-notices.js');
const {createTaskActions}=require('../.build/apps/web/src/modules/productivity/task-actions.js');
const {tellSaved}=require('../.build/apps/web/src/modules/productivity/planner-saves.js');
const {createStore}=require('../.build/apps/web/src/modules/workspace/resilient-read.js');
const day='2027-01-02',ist=(time,on=day)=>Date.parse(on+'T'+time+':00+05:30'),iso=(time,on=day)=>new Date(ist(time,on)).toISOString(),MINUTE=60000;
const task=(id,due,extra)=>({id,kind:'task',title:'Synthetic '+id,due,priority:'normal',revision:1,...extra});
const ids=(tasks,memory,at,channel='shown')=>dueTasks(tasks,memory,at,channel).map(x=>x.id);

test('due now, slept through, an earlier day, no time, a goal and a changed time',()=>{
 const call=task('call',iso('12:45'));
 assert.deepEqual(ids([call],{},ist('12:45')-1),[]);assert.equal(nextDueMoment([call],{},ist('12:00')),ist('12:45'));
 assert.deepEqual(ids([call],{},ist('12:45')),['call']);assert.deepEqual(ids([call],{},ist('23:59')),['call'],'slept through');
 assert.deepEqual(ids([call],{},ist('00:00','2027-01-03')),[],'an earlier day');
 const quiet=[task('undated',day+'T18:29:59.999Z'),task('goal',iso('12:00'),{kind:'goal'})];
 assert.deepEqual(ids(quiet,{},ist('23:59')+59999),[]);assert.equal(nextDueMoment(quiet,{},ist('10:00')),Infinity);
 const told=markDue({},[call],'shown');assert.deepEqual(ids([call],told,ist('13:00')),[],'once');
 const moved=task('call',iso('13:00'));assert.deepEqual(ids([moved],told,ist('12:59')),[]);assert.deepEqual(ids([moved],told,ist('13:00')),['call'],'a new time is a new notice');
 // Shown in the app, it needs no browser notification. Rung in the background, it is still shown on return.
 assert.deepEqual(ids([call],told,ist('13:00'),'rung'),[]);const rung=markDue({},[call],'rung');assert.deepEqual([ids([call],rung,ist('13:00'),'rung'),ids([call],rung,ist('13:00'))],[[],['call']]);
});

test('a snooze lasts ten minutes, also over midnight, and the device keeps no title',()=>{
 const late=task('late',iso('23:55')),notes=snoozeDue(markDue({},[late],'shown'),late,ist('23:56')),next='2027-01-03';
 assert.deepEqual(ids([late],notes,ist('00:05',next)),[]);assert.deepEqual(ids([late],notes,ist('00:06',next)),['late']);assert.deepEqual(ids([late],notes,ist('00:06',next),'rung'),['late']);
 const raw=JSON.stringify(markDue(notes,[late],'shown'));assert.ok(!raw.includes('Synthetic'));
 assert.deepEqual(Object.keys(parseDue(raw,ist('12:00',next))),['late']);assert.deepEqual(parseDue(raw,ist('12:00','2027-01-04')),{});
 for(const damaged of [null,'{','[]','{"a b":{"due":"x","at":1}}','{"x":null}'])assert.deepEqual(parseDue(damaged,ist('12:00')),{});
});

// Tabs of one browser: they share the storage, and each has its own summary and page.
const turn=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
function browser(t,planner){
 t.mock.timers.enable({apis:['setTimeout','Date'],now:ist('12:44')});
 const shared={raw:null},tabs=[],rang=[],f={planner,rang,shared,allowed:false,online:true,full:false,reads:0,seen:[]};
 f.tab=(visible,actions)=>{
  const answer=()=>{const now=Date.now(),group=items=>({total:items.length,items}),open=f.planner.filter(x=>!x.gone);return {askedAt:now,observedAt:new Date(now).toISOString(),overdue:group(open.filter(x=>Date.parse(x.due)<now)),today:group(open.filter(x=>Date.parse(x.due)>=now)),upcoming:group([])};};
  const store=createStore({data:f.empty?null:answer(),pending:!!f.empty,failure:null}),port={getSnapshot:store.getSnapshot,subscribe:store.subscribe,cancel(){},accept(){},load(){f.reads++;store.set({...store.getSnapshot(),pending:true,failure:null});const reply=()=>store.set({data:answer(),pending:false,failure:null});if(f.slow)setTimeout(reply,2000);else queueMicrotask(reply);}};
  const tab={visible,changed:null};tabs.push(tab);
  tab.notices=createDueNotices(port,actions,{storage:()=>({getItem:()=>shared.raw,setItem:(_key,value)=>{if(f.full)throw Error('full');shared.raw=value;}}),clock:Date.now,online:()=>f.online,visible:()=>tab.visible,elsewhere:async()=>tabs.some(x=>x!==tab&&x.visible),exclusive:async run=>run(),canRing:()=>f.allowed,ring:tasks=>{rang.push(...tasks.map(x=>x.id));},hush(){},tell(){},watch:changed=>{tab.changed=changed;return()=>{};}});
  tab.cards=()=>tab.notices.getSnapshot().cards.map(x=>x.id);tab.show=async on=>{tab.visible=on;tab.changed(on);await turn();};tab.notices.subscribe(()=>f.seen.push(...tab.cards()));t.after(tab.notices.start());return tab;
 };
 f.pass=async minutes=>{for(let i=0;i<minutes*2;i++){t.mock.timers.tick(MINUTE/2);await turn();}};
 return f;
}

test('two tabs give one message and one browser notification, and the planner is asked once as the time comes',async t=>{
 const f=browser(t,[task('call',iso('12:45')),task('gone',iso('12:45')),task('later',iso('12:50'))]);f.allowed=true;
 const a=f.tab(true),b=f.tab(false);await turn();assert.equal(f.reads,0);f.planner[1].gone=true;
 await f.pass(1);assert.deepEqual([a.cards(),b.cards(),f.rang,f.reads],[['call'],[],[],1],'finished elsewhere, so no notice');
 await b.show(true);assert.deepEqual(b.cards(),[]);
 // Nobody looks: one of them rings, and whichever is opened first shows it.
 await a.show(false);await b.show(false);await f.pass(5);assert.deepEqual(f.rang,['later']);
 await b.show(true);await a.show(true);assert.deepEqual([b.cards(),a.cards()],[['later'],['call']]);
 const reads=f.reads;await f.pass(20);assert.equal(f.reads,reads,'nothing is asked by the minute');
 a.notices.snooze('call');assert.deepEqual(a.cards(),[]);await f.pass(9);assert.deepEqual([...a.cards(),...b.cards()],['later']);await f.pass(1);assert.deepEqual([...a.cards(),...b.cards()].sort(),['call','later']);
});

test('a to-do saved on this page counts at once, and Done goes through the planner’s own write with its undo',async t=>{
 const sent=[],reply=(x,status)=>({id:x.id,kind:'task',title:'Synthetic call',due:iso('12:45'),priority:'normal',category:null,milestones:[],status,revision:x.revision+1});
 const actions=createTaskActions(onSend=>({change:async(x,{op},attempt)=>{onSend();if(sent.push(op)===1)throw Error('lost');const item=reply(x,op==='complete'?'complete':'open');attempt.saved(item);tellSaved({id:x.id,item});return {id:x.id,kind:'task',revision:x.revision+1};},reconcile:async()=>{throw Error('unknown');}}),()=>'key-'+sent.length);
 const f=browser(t,[]),a=f.tab(true,actions);await turn();f.online=false;
 tellSaved({id:'call',item:reply({id:'call',revision:0},'open')});await f.pass(1);assert.deepEqual([a.cards(),f.reads],[['call'],0]);
 let left=0;await a.notices.done('call',()=>{left++;});assert.deepEqual([a.cards(),left,actions.getSnapshot().phase,a.notices.getSnapshot().tried],[['call'],0,'unconfirmed','call'],'an unconfirmed Done keeps the message');
 await actions.check();await a.notices.done('call',()=>{left+=a.cards().length;});assert.deepEqual([a.cards(),left,sent],[[],1,['complete','complete']]);
 await actions.undo(actions.getSnapshot().last.task);await f.pass(1);assert.deepEqual([a.cards(),sent.at(-1)],[[],'reopen'],'put back, without a second message');
});

test('on return after a long time the answer is waited for, so one finished elsewhere never appears',async t=>{
 const f=browser(t,[task('call',iso('12:45')),task('gone',iso('12:45'))]),a=f.tab(true);await turn();
 await a.show(false);await f.pass(40);f.planner[1].gone=true;f.slow=true;await a.show(true);await f.pass(1);
 assert.deepEqual([a.cards(),f.seen.includes('gone'),f.reads],[['call'],false,1]);
});

test('a tab in view learns of a to-do saved in another tab, with one question for several saves',async t=>{
 const f=browser(t,[]),a=f.tab(true);await f.pass(1);f.planner.push(task('new',iso('12:46')));
 for(let i=0;i<3;i++)a.changed(false,'saved');await f.pass(1);assert.equal(f.reads,1);await f.pass(1);assert.deepEqual(a.cards(),['new']);
 // One out of view asks when it is opened.
 await a.show(false);const reads=f.reads;f.planner.push(task('next',iso('12:50')));a.changed(false,'saved');await f.pass(1);assert.equal(f.reads,reads);
 await a.show(true);assert.equal(f.reads,reads+1);await f.pass(4);assert.deepEqual(a.cards(),['new','next']);
});

test('signing out in another tab does not bring answered messages back, and leaves no notes behind',async t=>{
 const f=browser(t,[task('call',iso('12:45'))]);f.allowed=true;const a=f.tab(true);await turn();await f.pass(2);a.notices.close('call');
 await a.show(false);f.online=false;f.shared.raw=null;a.changed(false,'ended');await f.pass(5);
 assert.deepEqual([a.cards(),f.rang,f.shared.raw],[[],[],null]);
});

test('storage that refuses to save does not make a message repeat',async t=>{
 const f=browser(t,[task('call',iso('12:45'))]);f.full=true;const a=f.tab(true);await turn();await f.pass(1);assert.deepEqual(a.cards(),['call']);
 a.notices.close('call');const reads=f.reads;await f.pass(5);assert.deepEqual([a.cards(),f.reads],[[],reads]);
});

test('a page opened directly without a connection asks once it is back',async t=>{
 const f=browser(t,[task('call',iso('12:45'))]);f.online=false;f.empty=true;const a=f.tab(true);a.notices.setHome(false);await f.pass(2);assert.deepEqual([a.cards(),f.reads],[[],0]);
 f.online=true;await f.pass(1);assert.deepEqual([a.cards(),f.reads],[['call'],1]);
});
