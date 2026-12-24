const {test}=require('node:test'),assert=require('node:assert/strict');
const brief=require('../.build/apps/web/src/modules/workspace/morning-brief.js');
const {projectDailyPriorities}=require('../.build/packages/shared-core/daily-overview.js');
const ist=(day,time)=>Date.parse(day+'T'+time+':00+05:30'),iso=(day,time)=>new Date(ist(day,time)).toISOString(),day='2027-01-10',now=ist(day,'07:00');
const done=data=>({data,pending:false,failure:null}),loading={data:null,pending:true,failure:null},failed={data:null,pending:false,failure:'failed'},still={running:false,automatic:false,result:null};
const endOf=date=>date+'T18:29:59.999Z',task=(id,due,priority='normal')=>({id,kind:'task',title:'Task '+id,due,priority,status:'open',deleted:false,milestones:[]});
const event=(title,start,end)=>({title,start:iso(day,start),end:iso(day,end),allDay:false,location:null}),calendar=(events,more={})=>({state:'ready',data:{connected:true,observedAt:iso(day,'06:30'),events,skipped:0,truncated:false,...more}});

test('the brief is offered from 5 am to noon in India and ends for that date only',()=>{
 for(const [time,shown] of [['00:00',null],['04:59',null],['05:00',day],['11:59',day],['12:00',null],['23:59',null]])assert.equal(brief.briefDay(ist(day,time)),shown,time);
 const kept=new Map(),storage=globalThis.localStorage;
 try{
  globalThis.localStorage={getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');}};
  assert.equal(brief.finishedBrief(),null);brief.finishBrief(day);assert.equal(brief.finishedBrief(),day,'still remembered for the visit without storage');
  globalThis.localStorage={getItem:key=>kept.get(key)??null,setItem:(key,value)=>kept.set(key,value)};
  brief.finishBrief(day);assert.deepEqual([...kept.values()],[day],'only the date is kept');
  assert.notEqual(brief.finishedBrief(),brief.briefDay(ist('2027-01-11','05:00')),'the next morning has its own brief');
 }finally{globalThis.localStorage=storage;}
});

test('missing parts are left out, late and failed ones say so, and none hides another',()=>{
 assert.deepEqual([brief.weatherFact(null,now),brief.eventFact({state:'none',data:null},now),brief.startFact(null,null,null,now)],[null,null,null]);
 for(const [reading,state,part] of [[loading,'loading','waiting'],[failed,'unavailable','failed']])assert.deepEqual([brief.weatherFact(reading,now),brief.eventFact({state,data:null},now),brief.startFact(reading,null,null,now),brief.headlinesPart(reading,still,now)],[part,part,part,part]);
 // An incomplete calendar is never called a free day.
 assert.equal(brief.eventFact(calendar([]),now).title,'No events today');assert.equal(brief.eventFact(calendar([],{skipped:1}),now).title,'No events to show');assert.equal(brief.eventFact({...calendar([]),state:'stale'},now).title,'No events to show');
 assert.deepEqual(brief.eventFact(calendar([event('Review','10:30','11:00'),event('Early call','06:00','06:30')]),now),{title:'10:30 am, Review',note:'Your next event'});
});

test('the day starts with last night’s choice while it is on today’s list, else the first priority',()=>{
 const items=[task('old',endOf('2027-01-08')),task('chosen',iso(day,'11:30')),task('later',endOf('2027-01-12'))],data=projectDailyPriorities(items,now),start=(id,rest)=>brief.startFact(done(data),data,id&&{id,item:null,...rest},now);
 assert.deepEqual(start('chosen'),{title:'Start with: Task chosen',note:'Chosen last night · Due at 11:30 am',item:{kind:'task',id:'chosen'}});
 for(const id of [null,'finished','later'])assert.deepEqual(start(id),{title:'Start with: Task old',note:'Carried over from Fri 8 Jan',item:{kind:'task',id:'old'}});
 // One the summary leaves out is used as the lookup returned it, and no other task is named before that.
 assert.equal(start('hidden',{asking:true}),'waiting');assert.deepEqual(start('hidden',{item:data.today.items[0]}).item,{kind:'task',id:data.today.items[0].id});
 const midnight=ist(day,'00:01'),fresh=projectDailyPriorities([task('today',endOf(day))],midnight);
 assert.equal(brief.startFact(done(fresh),fresh,null,midnight).note,'Due today');
 assert.equal(brief.startFact(done(data),null,null,now),'failed','a summary from another day is not used');
});

test('the forecast says only what is still ahead, and an old reading gives its time',()=>{
 const current={temperature:18.2,feelsLike:18,humidity:60,wind:5,code:2,day:true,uv:1},hours=[{at:iso(day,'07:00'),temperature:18,rain:0,code:2,day:true}],weather=(at,highAt)=>({label:'Sample town',observedAt:iso(day,at),current,hours,days:[{date:day,high:27.4,low:15,rain:0,code:2,uv:6,highAt:iso(day,highAt),lowAt:iso(day,'06:00')}],air:null});
 const title=(at,highAt)=>brief.weatherFact(done(weather(at,highAt)),now).title;
 assert.equal(title('06:50','14:00'),'18° now, 27° by 2 pm');assert.equal(title('06:50','06:00'),'18° now');assert.equal(title('05:10','14:00'),'18° at 5:10 am, 27° by 2 pm');
 assert.equal(brief.weatherFact(done(weather('06:50','14:00')),ist('2027-01-11','05:01')),'failed','yesterday’s reading is not this morning’s');
});
