const {test}=require('node:test');const assert=require('node:assert/strict');
const {watchDismiss}=require('../.build/apps/web/src/core/dismiss.js');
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
 const timed=f.changePlannerClock(null,'hour','05');
 assert.equal(timed,'05:00');
 assert.equal(f.changePlannerClock(timed,'period','PM'),'17:00');
 assert.equal(f.changePlannerClock('17:00','minute','30'),'17:30');
 assert.deepEqual(f.splitPlannerDue(f.updatePlannerDue(allDay,date,'17:30')),{date,time:'17:30'});
 assert.equal(f.updatePlannerDue(f.plannerDue(date,'17:30'),date,f.changePlannerClock('17:30','hour','')),allDay);
});
