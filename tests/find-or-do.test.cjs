const {test}=require('node:test');const assert=require('node:assert/strict');
const {readDate,istNow}=require('../.build/apps/web/src/modules/productivity/date-reader.js');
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
test('a task without a date is said to be in the planner only',()=>{
 const message=text=>addedMessage(typedTaskCommand(typedTask(text,NO_CHOICE,noon),noon),noon);
 assert.equal(message('dentist Friday 5pm'),'Added “dentist”, due Fri 25 Dec, 5:00 pm.');
 assert.equal(message('pay rent by 1 Jan'),'Added “pay rent”, due Fri 1 Jan 2027.');
 assert.match(message('monthly report'),/planner only/);
});
