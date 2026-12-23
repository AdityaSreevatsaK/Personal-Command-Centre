const {test}=require('node:test');const assert=require('node:assert/strict');
const {createTaskActions}=require('../.build/apps/web/src/modules/productivity/task-actions.js');
const {projectDailyPriorities,decodeDailyPriorities}=require('../.build/packages/shared-core/daily-overview.js');
const {dayTimeline,timelinePlace,daysUntil,weekendDays,paletteResults}=require('../.build/apps/web/src/modules/workspace/home-board.js');
const ist=(day,time)=>Date.parse(day+'T'+time+':00+05:30'),iso=(day,time)=>new Date(ist(day,time)).toISOString();

test('a homepage tick sends the shown revision once, never an older one, and never replays',async()=>{
 const sent=[],checks=[];let fail='',found=false;
 const actions=createTaskActions(onSend=>({change:async(item,action,{key})=>{if(fail==='before')throw Error('gate');onSend();sent.push([item.id,item.revision,action.op,key]);if(fail)throw Error('lost');return {id:item.id,kind:'task',revision:item.revision+1};},
  reconcile:async original=>{checks.push([original.key,original.expectedRevision]);if(!found)throw Error('unknown');return {};}}),()=>'key-'+sent.length);
 const run=async action=>{action();await new Promise(done=>setImmediate(done));return actions.getSnapshot();};
 const target={id:'t',title:'Water plants',revision:3};
 let state=await run(()=>actions.tick(target,true));assert.equal(state.changed,1);assert.deepEqual(state.last,{id:'t',title:'Water plants',done:true,revision:4});
 await run(()=>actions.tick(target,true));assert.equal(sent.length,1,'a row still showing revision 3 sends nothing');
 await run(()=>actions.tick(state.last,false));assert.deepEqual(sent[1],['t',4,'reopen','key-1'],'undo acts on the revision just written');
 fail='before';state=await run(()=>actions.tick({...target,revision:5},true));assert.equal(state.phase,'refused');assert.equal(state.changed,2);
 fail='after';state=await run(()=>actions.tick({...target,revision:5},true));assert.equal(state.phase,'unconfirmed');assert.equal(state.changed,3,'the list is reread');
 await run(()=>actions.tick({...target,id:'other'},true));assert.equal(sent.length,3,'nothing else is sent while one write is unconfirmed');
 state=await run(actions.check);assert.equal(state.phase,'idle');assert.equal(state.unknown,true);assert.deepEqual(checks,[['key-2',6]]);assert.equal(sent.length,3);
 state=await run(()=>actions.tick({...target,revision:5},true));found=true;state=await run(actions.check);assert.equal(state.phase,'idle');assert.equal(state.last.revision,6);
});

test('the summary carries done tasks, goal progress and countdowns that survive its own decoder',()=>{
 const now=ist('2027-01-10','10:00'),row=(id,extra)=>({id,kind:'task',title:id,due:null,priority:'normal',category:null,status:'open',deleted:false,revision:2,updatedAt:iso('2027-01-09','09:00'),milestones:[],...extra});
 const data=projectDailyPriorities([
  row('timed',{due:iso('2027-01-10','17:30')}),row('dated',{due:'2027-01-10T18:29:59.999Z'}),
  row('done-today',{status:'complete',updatedAt:iso('2027-01-10','00:10'),due:iso('2027-01-10','08:00')}),row('done-before',{status:'complete'}),row('gone',{status:'complete',deleted:true,updatedAt:iso('2027-01-10','09:00')}),
  row('goal',{kind:'goal',milestones:[{id:'a',title:'a',done:true},{id:'b',title:'b',done:false}]}),
  row('trip',{category:' Countdown ',due:iso('2027-01-16','09:00')}),row('past-trip',{category:'countdown',due:iso('2027-01-09','09:00')})
 ],now);
 assert.deepEqual(decodeDailyPriorities(data),data);
 assert.deepEqual(data.done.items.map(x=>x.id),['done-today']);assert.deepEqual(data.goals.items,[{id:'goal',title:'goal',due:null,done:1,total:2}]);
 assert.deepEqual(data.countdowns.items.map(x=>x.id),['trip']);assert.equal(daysUntil(data.countdowns.items[0].due,now),6);assert.equal(data.today.items[0].revision,2);
 assert.equal(decodeDailyPriorities({...data,done:{total:1,items:[{...data.done.items[0],revision:0}]}}),null);
 assert.deepEqual(dayTimeline(data,now).map(x=>[x.key,x.minute,x.done]),[['done-today',480,true],['timed',1050,false]]);
 assert.deepEqual([timelinePlace(0,400),timelinePlace(890,400),timelinePlace(1439,400)],[0,50,100]);
});

test('weekend chips and palette order',()=>{
 assert.deepEqual(weekendDays({start:'2027-01-23',end:'2027-01-26',days:4,leave:'2027-01-25',holidays:[{date:'2027-01-26'}]}).map(d=>d.kind),['off','off','leave','holiday']);
 const commands=[{key:'a',label:'Planner'},{key:'b',label:'Plan the trip'}],add={key:'add',label:'Add'},keys=(q,first,a=add)=>paletteResults(q,commands,a,first).map(c=>c.key);
 assert.deepEqual(keys('plan',false),['a','b','add']);assert.deepEqual(keys('plan',true),['add','a','b']);assert.deepEqual(keys('milk',false),['add']);assert.deepEqual(keys('',true),['a','b']);assert.deepEqual(keys('plan',false,null),['a','b']);
});
