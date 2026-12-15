// Compile model.ts into an isolated temp output, then pass its path via MODEL_JS.
const test = require('node:test');
const assert = require('node:assert/strict');
const { initialState, reduce, selectNotices, unreadCount, MAX_HISTORY, MAX_NOTICES } = require(process.env.MODEL_JS);
test('read/unread and combined filters are actual state changes', () => {
 const start = initialState(); assert.equal(unreadCount(start),2);
 const read = reduce(start,{type:'toggle-read',id:'n1'}); assert.equal(unreadCount(read),1); assert.equal(unreadCount(start),2);
 assert.equal(selectNotices(read,'unread','Reminders','task').length,1);
 assert.equal(selectNotices(read,'unread','Briefing','').length,0);
 assert.equal(selectNotices(read,'read','all','BRIEFING').length,1);
 const unread = reduce(read,{type:'toggle-read',id:'n1'}); assert.equal(unreadCount(unread),2);
 assert.equal(unreadCount(reduce(unread,{type:'read-all'})),0);
});
test('explicit successful simulation adds a unique local run and unread notice', () => {
 const initial=initialState(); const first=reduce(initial,{type:'simulate',job:'briefing'}); const second=reduce(first,{type:'simulate',job:'briefing'});
 assert.equal(first.runs[0].result,'completed'); assert.equal(first.notices[0].read,false); assert.equal(unreadCount(first),3);
 assert.notEqual(first.runs[0].id,second.runs[0].id); assert.equal(initial.runs.length,0);
 assert.equal(selectNotices(second,'unread','Briefing','simulation').length,2);
});
test('backup simulation stays blocked and never claims backup completion', () => {
 const next=reduce(initialState(),{type:'simulate',job:'backup'}); assert.equal(next.runs[0].result,'blocked');
 assert.match(next.runs[0].detail,/No backup attempted/); assert.equal(next.notices[0].category,'Backup');
 assert.equal(selectNotices(next,'all','Backup','blocked').length,1);
});
test('retained preview history is bounded; reset restores fresh state', () => {
 let state=initialState();for(let i=0;i<50;i++)state=reduce(state,{type:'simulate',job:'report'});
 assert.equal(state.sequence,50); assert.equal(state.runs.length,MAX_HISTORY); assert.equal(state.notices.length,MAX_NOTICES);
 assert.deepEqual(reduce(state,{type:'reset'}),initialState());
});
