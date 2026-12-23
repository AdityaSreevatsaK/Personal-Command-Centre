const {test}=require('node:test');const assert=require('node:assert/strict');
const {readCalendarFeed}=require('../.build/apps/api/src/modules/calendar/ics.js');
const {calendarAddress}=require('../.build/apps/api/src/modules/calendar/calendar-route.js');
const {decodeCalendar}=require('../.build/packages/shared-core/calendar.js');
// Made-up events only. Monday 4 January 2027 in India.
const today=Date.UTC(2027,0,4)/86400000;
const file=(...events)=>['BEGIN:VCALENDAR','VERSION:2.0','X-WR-TIMEZONE:Asia/Kolkata',...events.flatMap(lines=>['BEGIN:VEVENT',...lines,'END:VEVENT']),'END:VCALENDAR',''].join('\r\n');
const read=(...events)=>readCalendarFeed(file(...events),today,14);
const starts=result=>result.events.map(e=>e.title+' '+e.start);

test('only a Google secret iCal address is ever fetched',()=>{
 const at=calendar=>'https://calendar.google.com/calendar/ical/'+calendar+'/private-'+'0a'.repeat(16)+'/basic.ics',good=at('sample%40example.invalid'),[,rest]=good.split('//calendar.google.com');
 assert.equal(calendarAddress(good),good);
 for(const bad of [undefined,'','{}','http://calendar.google.com'+rest,'webcal://calendar.google.com'+rest,...['calendar.google.com.invalid','user@calendar.google.com','calendar.google.com:8443','127.0.0.1'].map(host=>'https://'+host+rest),
  at('%2e%2e'),at('a/../b'),good.split('private-').join('public-'),good+'?next=https://example.invalid',good+'#x',good+'\n'])assert.equal(calendarAddress(bad),null,String(bad));
});

test('text, folding, all-day, UTC and named zones are read in India time order, without guests or descriptions',()=>{
 const result=read(
  ['UID:a','DTSTART:20270105T043000Z','DTEND:20270105T053000Z','SUMMARY:Sample\\, folded',' title\\; <b>x</b>','LOCATION:Room 1\\nFloor 2','DESCRIPTION:hidden','ATTENDEE:mailto:hidden@example.invalid','BEGIN:VALARM','SUMMARY:alarm','END:VALARM'],
  ['UID:b','DTSTART;VALUE=DATE:20270104','DTEND;VALUE=DATE:20270106','SUMMARY:Two days'],
  ['UID:c','DTSTART;TZID=America/New_York:20270104T090000','DURATION:PT30M','SUMMARY:Abroad\u202e'],
  ['UID:old','DTSTART:20200105T043000Z','DTEND:20200105T053000Z','SUMMARY:Old'],
  ['UID:zone','DTSTART;TZID=Custom Zone:20270105T090000','SUMMARY:Unknown zone']);
 assert.deepEqual(result.events,[
  {title:'Two days',start:'2027-01-04',end:'2027-01-06',allDay:true,location:null},
  {title:'Abroad',start:'2027-01-04T14:00:00.000Z',end:'2027-01-04T14:30:00.000Z',allDay:false,location:null},
  {title:'Sample, foldedtitle; <b>x</b>',start:'2027-01-05T04:30:00.000Z',end:'2027-01-05T05:30:00.000Z',allDay:false,location:'Room 1 Floor 2'}]);
 assert.equal(result.skipped,1);
 const data={connected:true,observedAt:'2027-01-04T00:00:00.000Z',...result};assert.deepEqual(decodeCalendar(data),data);
});

test('repeating events honour their rule, exceptions, moved and cancelled occurrences',()=>{
 const at=(day,time='0900')=>'2027-01-'+day+'T'+(time==='0900'?'03:30':'05:30')+':00.000Z';
 const zone=';TZID=Asia/Kolkata:',weekly=['UID:w','DTSTART'+zone+'20261228T090000','DTEND'+zone+'20261228T100000','SUMMARY:W'];
 assert.deepEqual(starts(read([...weekly,'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=7','EXDATE'+zone+'20270106T090000'],
  ['UID:w','RECURRENCE-ID'+zone+'20270111T090000','DTSTART'+zone+'20270112T110000','SUMMARY:Moved'],
  ['UID:w','RECURRENCE-ID'+zone+'20270113T090000','DTSTART'+zone+'20270113T090000','STATUS:CANCELLED'])),
  ['W '+at('04'),'Moved '+at('12','1100')]);
 const only=(start,rrule)=>read(['UID:x','DTSTART;VALUE=DATE:'+start,'SUMMARY:x','RRULE:'+rrule]).events.map(e=>e.start.slice(5));
 assert.deepEqual(only('20270101','FREQ=DAILY;INTERVAL=3;UNTIL=20270110'),['01-04','01-07','01-10']);
 assert.deepEqual(only('20261201','FREQ=WEEKLY;INTERVAL=2;BYDAY=TU'),['01-12']);
 assert.deepEqual(only('20261112','FREQ=MONTHLY;BYDAY=2TH'),['01-14']);
 assert.deepEqual(only('20261030','FREQ=MONTHLY;BYDAY=-1FR;COUNT=3'),[]);
 assert.deepEqual(only('20261115','FREQ=MONTHLY;BYMONTHDAY=15'),['01-15']);
 assert.deepEqual(only('20000106','FREQ=YEARLY'),['01-06']);
 assert.deepEqual(only('20250111','FREQ=YEARLY;BYMONTH=1;BYDAY=2MO'),['01-11']);
 // Rules outside this reader are counted, never guessed; cancelled series vanish.
 const odd=read(['UID:y','DTSTART:20270105T000000Z','RRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1'],['UID:z','DTSTART:20270105T000000Z','STATUS:CANCELLED','SUMMARY:gone']);
 assert.deepEqual([odd.events.length,odd.skipped],[0,1]);
});

test('hostile repeating invitations cannot hide real ones or multiply work',()=>{
 const event=(uid,start,rrule)=>['UID:'+uid,'DTSTART;VALUE=DATE:'+start,'SUMMARY:'+uid,'RRULE:'+rrule];
 const hostile=Array.from({length:60},(_,i)=>event('h'+i,'19000101','FREQ=DAILY;BYDAY=MO;COUNT=5000'));
 const result=read(...hostile,event('huge','19000101','FREQ=DAILY;COUNT=999999'),event('old','19000101','FREQ=DAILY;COUNT=5000'),
  event('daily','20150105','FREQ=DAILY;COUNT=4385'),event('weekly','20150107','FREQ=WEEKLY;BYDAY=MO,WE;COUNT=1253'),event('monthly','20200115','FREQ=MONTHLY;COUNT=100'));
 // COUNT still ends each series on the right day after the earlier years are skipped.
 assert.deepEqual(starts(result),['daily 2027-01-04','weekly 2027-01-04','daily 2027-01-05','daily 2027-01-06','weekly 2027-01-06','monthly 2027-01-15']);
 assert.equal(result.skipped,61);
 const repeated=read(event('r','20270105','FREQ=YEARLY;BYMONTH=1,1,1;BYMONTHDAY=5,5'),event('w','20270106','FREQ=WEEKLY;BYDAY=WE,WE;COUNT=2'));
 assert.deepEqual(starts(repeated),['r 2027-01-05','w 2027-01-06','w 2027-01-13']);
 for(const rrule of ['FREQ=MONTHLY;BYDAY=99MO','FREQ=MONTHLY;BYDAY=0MO','FREQ=MONTHLY;BYDAY=-6FR','FREQ=YEARLY;BYMONTH=13'])assert.equal(read(event('x','20270105',rrule)).skipped,1,rrule);
});

test('a cut-off or foreign file is refused, never read as an empty calendar, and output is bounded',()=>{
 const whole=file(['UID:a','DTSTART:20270105T000000Z']);
 for(const bad of ['','<html></html>',whole.slice(0,-20),whole.replace('END:VEVENT\r\n','')])assert.throws(()=>readCalendarFeed(bad,today,14),/CALENDAR_CONTENT/);
 const many=read(...Array.from({length:300},(_,i)=>['UID:'+i,'DTSTART:20270105T000000Z','SUMMARY:'+'x'.repeat(400)]));
 assert.equal(many.events.length,200);assert.equal(many.truncated,true);assert.equal(many.events[0].title.length,200);
 assert.throws(()=>readCalendarFeed(file(...Array.from({length:5001},()=>['UID:a'])),today,14),/CALENDAR_CONTENT/);
});
