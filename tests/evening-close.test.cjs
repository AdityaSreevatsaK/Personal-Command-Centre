// Closing the day: only chosen tasks change, one at a time, and an uncertain change stops the rest.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createEveningClose,parseEvening,dayClosed,eveningOffered,waitingChoices}=require('../.build/apps/web/src/modules/workspace/evening-close.js');
const {createTaskActions}=require('../.build/apps/web/src/modules/productivity/task-actions.js');
const {closedGroups,dueGroups,firstInReply}=require('../.build/apps/web/src/modules/workspace/home-day.js');
const ist=(day,time)=>Date.parse(day+'T'+time+':00+05:30'),iso=(day,time)=>new Date(ist(day,time)).toISOString(),endOf=day=>day+'T18:29:59.999Z';
const today='2027-01-10',now=ist(today,'21:00');
const item=(id,extra)=>({id,kind:'task',title:'Synthetic '+id,due:endOf(today),priority:'normal',category:null,status:'open',revision:1,milestones:[],...extra});
// A planner that applies what it is sent, so an untouched record can be compared whole.
function planner(items){
 const db=new Map(items.map(x=>[x.id,x])),sent=[],kept={value:null};let lose=null,found=false;
 const apply=(id,revision,change)=>{const old=db.get(id);assert.equal(old.revision,revision);db.set(id,{...old,...change,revision:revision+1});};
 const write=(op,target,change,onSend)=>{onSend();sent.push(target.id);assert.equal(target.kind,db.get(target.id).kind,'the kind it is stored with');const uncertain=lose===target.id;if(!uncertain||found)apply(target.id,target.revision,change);if(uncertain)throw Error('lost');return {id:target.id,kind:target.kind,revision:target.revision+1};};
 const actions=createTaskActions(onSend=>({
  list:async kind=>({items:[...db.values()].filter(x=>x.kind===kind&&!x.deleted),nextCursor:null}),
  change:async(target,{op,...fields})=>write(op,target,op==='edit'?fields:op==='restore'?{deleted:false}:{},onSend),remove:async target=>write('delete',target,{deleted:true},onSend),
  reconcile:async()=>{if(!found)throw Error('unknown');return {};}}),()=>'key-'+sent.length,()=>now);
 const storage=()=>({getItem:()=>kept.value,setItem:(_key,value)=>{kept.value=value;}});
 return {db,sent,kept,actions,evening:createEveningClose(actions,storage,()=>now),again:()=>createEveningClose(actions,storage,()=>now),lose:(id,saved)=>{lose=id;found=saved;}};
}
// A title with formatting marks must come back exactly as it was stored.
const marked='**Water** the `fern_1` [plan](https://example.com/a_b)';
const all=()=>[item('move',{due:iso(today,'17:00'),category:'Home',priority:'high'}),item('later',{category:'Errands'}),item('drop'),item('left',{due:endOf('2027-01-08'),category:'Post'}),item('monthly',{repeat:'month/1///'+today}),item('daily',{title:marked,repeat:'day/1///2027-01-01',category:'Home'}),item('ahead',{due:endOf('2027-01-11')}),item('goal',{kind:'goal'}),item('undated',{due:null}),item('done',{status:'complete'})];

test('the close changes chosen tasks only, and every field but the date is kept',async()=>{
 const p=planner(all()),before=new Map(p.db),{evening}=p,state=evening.getSnapshot;await evening.open();
 assert.deepEqual(state().left.map(x=>x.id),['left','move','goal','daily','drop','later','monthly']);assert.deepEqual(state().ahead.map(x=>x.id),['ahead']);
 for(const [id,choice] of [['move','tomorrow'],['later','later'],['drop','drop'],['goal','tomorrow'],['daily','2027-01-12'],['monthly','2027-01-12']])evening.choose(id,choice);
 assert.equal(p.sent.length,0,'nothing is sent before saving');assert.deepEqual(waitingChoices(state()).map(x=>x.id),['move','goal','daily','drop','later'],'a move that would change later repeats is not offered');
 evening.first('left');await evening.save();
 assert.deepEqual(p.sent,['move','goal','daily','drop','later']);assert.equal(p.actions.getSnapshot().changed,1,'one reread for the whole run');
 for(const id of ['left','monthly','ahead','undated','done'])assert.equal(p.db.get(id),before.get(id),id+' was not chosen');
 for(const [id,due] of [['move',iso('2027-01-11','17:00')],['later',null],['goal',endOf('2027-01-11')],['daily',endOf('2027-01-12')]])assert.deepEqual(p.db.get(id),{...before.get(id),due,revision:2},id);
 assert.equal(p.db.get('daily').title,marked);
 await evening.restore('drop');assert.deepEqual(p.db.get('drop'),{...before.get('drop'),deleted:false,revision:3});assert.ok(state().left.some(x=>x.id==='drop'));
 // Only ids, dates and choices are kept, and the first task leads the next morning.
 assert.ok(!p.kept.value.includes('Synthetic'));const morning=parseEvening(p.kept.value,'2027-01-11');assert.deepEqual([morning.state,morning.choices,morning.firsts],['open',{},{'2027-01-11':'left'}]);
 const row=(id,due)=>({id,kind:'task',title:id,due,priority:'normal',revision:1}),group=items=>({total:items.length,items});
 const data={overdue:group([row('a',endOf('2027-01-07')),row('left',endOf('2027-01-08'))]),today:group([]),upcoming:group([]),milestones:group([]),done:group([])},first={id:'left',item:null};
 assert.deepEqual(dueGroups(data,[],ist('2027-01-11','07:00'),first).today.rows.map(x=>[x.id,x.first===true]),[['left',true],['a',false]]);
 const ahead=dueGroups({...data,overdue:group([row('a',endOf('2027-01-07'))]),upcoming:group([row('left',endOf('2027-01-13'))])},[],ist('2027-01-11','07:00'),first);
 assert.deepEqual([ahead.today,ahead.week].map(({rows})=>rows.map(x=>[x.id,x.first===true])),[[['a',false]],[['left',false]]],'a first task moved to a later day no longer leads');
 // An older server's reply is cut to four of each group, so it may leave the first task out.
 const many=(total,...ids)=>({total,items:ids.map(id=>row(id,endOf(today)))}),full={overdue:many(4,'a','b','c','d'),today:many(4,'e','f','g','left'),upcoming:many(0),done:group([])};
 assert.equal(firstInReply(full,'left').id,'left');assert.equal(firstInReply(full,'elsewhere'),null);assert.equal(firstInReply({...full,today:{...full.today,total:9}},'elsewhere'),undefined);
});

test('an unconfirmed change stops the rest, and leaving halfway keeps the choices',async()=>{
 const p=planner(all()),{evening}=p,state=evening.getSnapshot;await evening.open();
 for(const id of ['left','move','later'])evening.choose(id,'tomorrow');p.lose('move',false);await evening.save();
 assert.deepEqual(p.sent,['left','move']);assert.deepEqual([state().stopped.title,state().stopped.reason],['Synthetic move','unconfirmed']);
 await evening.save();assert.deepEqual(p.sent,['left','move'],'nothing more is sent while it is unconfirmed');assert.equal(state().stopped.reason,'unconfirmed');
 await evening.check();assert.equal(state().stopped.reason,'lost');assert.deepEqual(waitingChoices(state()).map(x=>x.id),['move','later'],'the planner still has it unchanged, so its choice is kept');
 const reopened=p.again();await reopened.open();assert.deepEqual(waitingChoices(reopened.getSnapshot()).map(x=>x.id),['move','later']);
 p.lose('move',true);await evening.save();await evening.check();assert.equal(state().stopped,null);assert.deepEqual(state().saved.map(x=>x.task.id),['left','move']);assert.deepEqual(p.sent,['left','move','move']);
 p.lose(null,false);await evening.save();assert.deepEqual(waitingChoices(state()),[]);assert.equal(p.db.get('later').due,endOf('2027-01-11'));
});

test('the offer starts at 8 pm IST, and another day or a damaged note starts afresh',()=>{
 assert.deepEqual(['19:59','20:00','23:59'].map(time=>eveningOffered(ist(today,time))),[false,true,true]);assert.equal(eveningOffered(ist('2027-01-11','00:00')),false);
 const blank={date:today,state:'open',choices:{},firsts:{}};
 for(const raw of [null,'','[]','{"date":3}',JSON.stringify({date:'2027-01-09',state:'closed',choices:{a:'drop'},firsts:{'2027-01-09':'a'}})])assert.deepEqual(parseEvening(raw,today),blank);
 assert.deepEqual(parseEvening(JSON.stringify({date:today,state:'closed',choices:{a:'drop',b:'burn','c d':'later'},firsts:{'2027-01-11':'a',soon:'b'}}),today),{date:today,state:'closed',choices:{a:'drop'},firsts:{'2027-01-11':'a'}});
});

test('a closed day lists tomorrow and the days after it once each, and says what today still holds',()=>{
 const closed={...parseEvening(null,today),state:'closed'};assert.deepEqual([ist(today,'23:59'),ist('2027-01-11','00:00'),ist('2027-01-11','21:00')].map(at=>dayClosed(closed,at)),[true,false,false]);assert.equal(dayClosed({...closed,state:'open'},now),false);
 const row=(id,due,extra)=>({id,kind:'task',title:id,due,priority:'normal',revision:1,...extra}),group=(...items)=>({total:items.length,items});
 const reply={overdue:group(row('late',endOf('2027-01-08'))),today:group(row('now',endOf(today))),upcoming:group(row('weekly',endOf('2027-01-11'),{repeat:'day/2///2027-01-11'}),row('friday',endOf('2027-01-15'))),milestones:group(),done:group()};
 const all=dueGroups(reply,[],now),{tomorrow,week,left}=closedGroups(all),ids=({rows,repeats})=>[...rows,...repeats].map(x=>x.id);
 assert.deepEqual(ids(all.week),['friday','weekly']);assert.deepEqual([ids(tomorrow),ids(week),left],[['weekly'],['friday'],2]);assert.deepEqual([week.from,week.to],['2027-01-12','2027-01-17']);
});

test('only the server can say that a session is not the owner\'s own',()=>{
 const {decodeScope}=require('../.build/apps/web/src/modules/workspace/application-scope.js'),status={csrf:'c'.repeat(32),expiresAtMs:now+1000},read=extra=>decodeScope({ok:true,data:{...status,capabilities:['health'],...extra}},status,now);
 assert.equal(read({}).remembered,undefined);assert.equal(read({remembered:true}).remembered,true);assert.equal(read({remembered:false}),null);
});
