const {test}=require('node:test');const assert=require('node:assert/strict');
const {watchDismiss}=require('../.build/apps/web/src/core/dismiss.js');
const c=require('../.build/apps/web/src/core/clock-time.js');
const f=require('../.build/apps/web/src/modules/productivity/planner-fields.js');
// A popover with one node inside it and everything else outside.
function popover(){
 const listeners={},inner={},elsewhere={},reasons=[];let open=true;
 const stop=watchDismiss({addEventListener:(type,handler)=>{listeners[type]=handler;},removeEventListener:type=>{delete listeners[type];}},()=>open,()=>[{contains:node=>node===inner},null],reason=>{reasons.push(reason);open=false;});
 const send=(type,target,extra={})=>listeners[type]?.({target,preventDefault(){},...extra});
 return {send,stop,inner,elsewhere,reasons,reopen:()=>{open=true;}};
}
test('outside click, Escape and focus leaving dismiss; inside use, drags and scrolls do not',()=>{
 const p=popover(),{send,inner,elsewhere,reasons}=p;
 send('pointerdown',inner);send('focusin',inner);send('click',inner);
 send('pointerdown',inner);send('click',elsewhere);// text selection dragged outside
 send('pointerdown',elsewhere);send('pointercancel',elsewhere);// scroll
 assert.deepEqual(reasons,[]);
 send('pointerdown',elsewhere);send('focusin',elsewhere);
 assert.deepEqual(reasons,[],'closes on the click, after the tapped control keeps its place');
 send('click',elsewhere);assert.deepEqual(reasons,['outside']);
 send('click',elsewhere);assert.equal(reasons.length,1,'a closed popover is left alone');
 p.reopen();send('keydown',elsewhere,{key:'Tab'});send('focusin',elsewhere);
 p.reopen();send('keydown',elsewhere,{key:'Escape'});
 assert.deepEqual(reasons,['outside','outside','escape']);
 p.reopen();p.stop();send('click',elsewhere);assert.equal(reasons.length,3);
});
test('a time is optional: without one the date is due by the end of the IST day',()=>{
 const date='2027-01-01',allDay=f.updatePlannerDue(null,date,null);
 assert.equal(allDay,'2027-01-01T18:29:59.999Z');
 const timed=c.withHour('',5);
 assert.equal(timed,'17:00');
 assert.equal(c.withClock(timed,{period:'AM'}),'05:00');
 assert.equal(c.withClock('17:00',{minute:'30'}),'17:30');
 assert.deepEqual(f.splitPlannerDue(f.updatePlannerDue(allDay,date,'17:30')),{date,time:'17:30'});
 assert.equal(f.updatePlannerDue(f.plannerDue(date,'17:30'),date,null),allDay);
});
test('a typed time is read as written, and a part that is not changed is never rounded',()=>{
 for(const [text,time] of [['1507','15:07'],['15:07','15:07'],['3:07 pm','15:07'],['3.07 P.M.','15:07'],['0307','03:07'],['12:07 am','00:07'],['1107','11:07'],['3:07','15:07'],['9','09:00'],['0','00:00'],['15','15:00']])assert.equal(c.readClock(text,'hour',''),time,text);
 // The hour, AM and PM leave 07 as it is, and each minute can be typed.
 assert.equal(c.showClock('15:07'),'3:07 PM');
 assert.equal(c.withHour('15:07',4),'16:07');assert.equal(c.readClock('4','hour','15:07'),'16:07');assert.equal(c.withClock('15:07',{period:'AM'}),'03:07');
 for(let minute=0;minute<60;minute++)assert.equal(c.readClock(String(minute),'minute','15:07'),'15:'+String(minute).padStart(2,'0'));
 for(const [text,box] of [['60','minute'],['','minute'],['x','minute'],['24','hour'],['2460','hour'],['1260','hour'],['15:07 pm','hour'],['3:','hour'],['','hour']])assert.equal(c.readClock(text,box,'15:07'),null,text);
 assert.equal(c.readClock('15','minute',''),null,'minutes need an hour first');
 // Showing 6:32 and choosing it again keeps the seconds of an old record.
 const old='2027-01-01T01:02:03.456Z';assert.equal(f.updatePlannerDue(old,'2027-01-01',c.withClock('06:32',{})),old);
});
