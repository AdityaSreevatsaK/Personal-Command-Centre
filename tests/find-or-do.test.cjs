const {test}=require('node:test');const assert=require('node:assert/strict');
const {readDate,istNow}=require('../.build/apps/web/src/modules/productivity/date-reader.js');
const {quickAddCommand}=require('../.build/apps/web/src/modules/productivity/quick-add.js');
const {typedTask,typedTaskCommand,keepChoice,addedMessage,NO_CHOICE}=require('../.build/apps/web/src/modules/productivity/typed-task.js');
// Thursday 24 December 2026, 11:10 am in India.
const noon=Date.parse('2026-12-24T11:10:00+05:30'),now=istNow(noon);
const says=text=>{const r=readDate(text,now);return [r.title,r.date,r.minute,r.sure];};
test('reads the day and time out of a typed task',()=>{for(const [text,title,date,minute] of [
 ['dentist Friday 5pm','dentist','2026-12-25',1020],
 ['call mum tomorrow evening','call mum','2026-12-25',1080],
 ['pay rent by 1 Jan','pay rent','2027-01-01',null],
 ['submit form on 28/12 at 10:30 am','submit form','2026-12-28',630],
 ['book car service next Friday','book car service','2027-01-01',null],
 ['Dec 31 party shopping','party shopping','2026-12-31',null],
 ['water the plants in 3 days','water the plants','2026-12-27',null],
 ['ring the bank 3pm','ring the bank','2026-12-24',900],
 ['ring the bank 9am','ring the bank','2026-12-25',540],
 ['lunch sat 1pm','lunch','2026-12-26',780],
 ['meet the tutor at 5 on Monday','meet the tutor','2026-12-28',1020],
 ['take medicine tonight','take medicine','2026-12-24',1200],
 ['weekly review friday','weekly review','2026-12-25',null],
 ['check oven in 30 minutes','check oven','2026-12-24',700],
 ['renew passport 5 March 2028','renew passport','2028-03-05',null],
 ['buy milk day after tomorrow','buy milk','2026-12-26',null],
 ['pay fee on the 5th','pay fee','2027-01-05',null],
 ['pay rent by Friday','pay rent','2026-12-25',null]
])assert.deepEqual(says(text),[title,date,minute,true],text);});
test('leaves ordinary words, repeats and past times as text',()=>{for(const text of [
 'monthly report','daily standup notes','may call the plumber','march past practice','1 may be enough','buy sun cream','1/2 cup sugar for cake','every Friday gym','last Friday meeting notes','notes from Monday','read John 3:16','fix 16:9 monitor','top 5 books','Friday’s slides','move Friday meeting to Monday','run march 10 km','31 February plan','order version 2.30 pm2 module','where he sat down','today 6am run'
])assert.deepEqual(says(text),[text,null,null,false],text);});
test('an unsure day is offered and used only once accepted',()=>{
 for(const text of ['Friday playlist','agenda for Monday','plan next week','tan in the sun']){
  const task=typedTask(text,NO_CHOICE,noon);assert.equal(task.when,null,text);assert.ok(task.offer,text);
  assert.deepEqual(typedTaskCommand(task,noon),{title:text,due:null,priority:'normal',category:null});
 }
 assert.deepEqual(typedTask('Friday playlist',{refused:null,accepted:'Friday'},noon).when,{date:'2026-12-25',minute:null});
});
test('the day is the Indian day, and month ends stay in their month',()=>{
 assert.deepEqual(istNow(Date.parse('2026-12-23T19:00:00Z')),{date:'2026-12-24',minute:30});
 // "Tomorrow" pressed at 23:59 and sent at 00:01 is still the day that was meant.
 assert.equal(quickAddCommand('pack','tomorrow','',Date.parse('2026-12-25T00:01:00+05:30'),null,Date.parse('2026-12-24T23:59:00+05:30')).due,'2026-12-25T18:29:59.999Z');
 assert.equal(readDate('review in 1 month',{date:'2027-01-31',minute:0}).date,'2027-02-28');
});
test('what is sent is the date shown, and never one that was taken off or has passed',()=>{
 const text='dentist Friday 5pm',task=typedTask(text,NO_CHOICE,noon),refused={refused:task.phrase,accepted:null};
 assert.deepEqual(typedTaskCommand(task,noon),{title:'dentist',due:'2026-12-25T11:30:00.000Z',priority:'normal',category:null});
 assert.equal(typedTaskCommand(typedTask('pay rent tomorrow',NO_CHOICE,noon),noon).due,'2026-12-25T18:29:59.999Z');
 assert.deepEqual(typedTaskCommand(typedTask(text,refused,noon),noon),{title:text,due:null,priority:'normal',category:null});
 // Taking a date off lasts while its words stay, and not for a new date.
 assert.equal(keepChoice(refused,'dentist visit Friday 5pm',noon),refused);assert.equal(keepChoice(refused,'dentist Friday 6pm',noon),NO_CHOICE);
 assert.equal(typedTaskCommand(task,Date.parse('2026-12-25T17:00:00+05:30')),null);
 assert.equal(typedTaskCommand(typedTask('tomorrow',NO_CHOICE,noon),noon),null,'a date alone is not a task');
});
test('a saved task is said to be under its homepage tab, and one without a date in the planner only',()=>{
 const message=text=>addedMessage(typedTaskCommand(typedTask(text,NO_CHOICE,noon),noon),noon);
 assert.equal(message('dentist Friday 5pm'),'Added “dentist”, due Fri 25 Dec, 5:00 pm. It is under Tomorrow on the homepage.');
 assert.equal(message('pay rent by 1 Jan'),'Added “pay rent”, due Fri 1 Jan 2027.');assert.match(message('dentist 31 Dec'),/ under Next 7 days on the homepage\.$/);
 assert.match(message('monthly report'),/planner only/);
});
const {findItems,find,findEntries,searchedText,sourceTrouble}=require('../.build/apps/web/src/modules/workspace/finder.js');
const {projectDailyPriorities}=require('../.build/packages/shared-core/daily-overview.js');
const page=(id,title)=>({id,title,icon:'overview',href:'/'+id,words:''});
const record=(id,title,due)=>({id,kind:'task',title,due,priority:'normal',status:'open',deleted:false,milestones:[]});
const event=(title,start,end)=>({title,start,end,allDay:false,location:null});
const items=findItems({pages:[page('productivity','Tasks and goals'),page('notes','Notes'),page('weather','Weather')],
 directory:{categories:[{id:'c',label:'Everyday',order:1,revision:1}],links:[{id:'l',categoryId:'c',label:'Sample Mail',url:'https://mail.example.invalid/',order:1,revision:1}]},
 festivals:[{id:'christmas-2026',title:'Christmas',date:'2026-12-25'},{id:'makara-sankranti',title:'Makara Sankranti',date:'2027-01-15'},{id:'christmas-eve-2026',title:'Christmas Eve',date:'2026-12-23'}],
 events:[event('Badminton','2026-12-26T01:30:00.000Z','2026-12-26T03:00:00.000Z'),event('Badminton','2027-01-02T01:30:00.000Z','2027-01-02T03:00:00.000Z')],
 priorities:projectDailyPriorities([record('t1','Dentist forms','2026-12-24T18:29:59.999Z')],noon)},noon);
test('the box finds each kind of thing by its words, and allows one slip',()=>{
 const first=text=>{const item=find(items,text)[0];return item&&[item.kind,item.title,item.detail,item.href];};
 assert.deepEqual(first('dentist'),['task','Dentist forms','Task, Thu 24 Dec','/planner/task/t1']);
 assert.deepEqual(first('mail'),['app','Sample Mail','Application','https://mail.example.invalid/']);
 for(const name of ['sankranthi','Makara Sankranti','ಸಂಕ್ರಾಂತಿ','ಮಕರಸಂಕ್ರಾಂತಿ'])assert.deepEqual(first(name),['festival','ಮಕರ ಸಂಕ್ರಾಂತಿ','Festival, Fri 15 Jan 2027','/festivals/hindu/day/2027-01-15'],name);
 assert.deepEqual(first('badminton'),['event','Badminton','Event, Sat 26 Dec, 7:00 am','/calendar']);
 assert.equal(find(items,'badminton').length,1,'a repeating event is listed once');assert.equal(first('christmas eve'),undefined,'a past festival is left out');
 const linked=findItems({pages:[],directory:null,festivals:[],events:[],priorities:projectDailyPriorities([record('t2','Order the [samples](https://shop.example.com/oak)','2026-12-24T18:29:59.999Z')],noon)},noon);
 assert.equal(find(linked,'shop.example.com')[0]?.title,'Order the samples','by the address inside its link');
 assert.deepEqual(first('wether'),['page','Weather','Page','/weather']);assert.equal(first('weather zzz'),undefined,'every word must match');
});
test('Enter never adds a task while what was typed may still be loading',()=>{
 const chosen=(text,task,options)=>{const {entries,first}=findEntries(items,text,task,{mode:'find',canAdd:true,loading:false,...options});return entries[first]?.key;};
 const plain=title=>({title,dated:false});
 assert.equal(chosen('mail',plain('mail')),'app:l');assert.equal(chosen('buy milk',plain('buy milk')),'add');
 assert.equal(chosen('buy milk',plain('buy milk'),{loading:true}),undefined);
 assert.equal(chosen('dentist friday',{title:'dentist',dated:true}),'add');assert.equal(chosen('notes',plain('notes'),{mode:'add'}),'add');
 assert.equal(chosen('buy milk',plain('buy milk'),{canAdd:false}),undefined);assert.equal(chosen('tomorrow',{title:'',dated:true}),undefined);
});
test('the box says what it searches and what it could not load',()=>{
 const sources=[{name:'pages',state:'ready'},{name:'applications',state:'loading'},{name:'festivals',state:'failed'},{name:'your calendar',state:'absent'}];
 assert.equal(searchedText(sources),'Searches pages and applications. Notes are encrypted, so they are not searched.');
 assert.equal(sourceTrouble(sources),'Still loading applications. Couldn’t load festivals, so nothing from there is shown.');
});
