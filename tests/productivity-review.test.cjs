const test=require('node:test'),a=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {loadWorkloadReview}=require('../.build/apps/api/src/modules/productivity/review');
const now=Date.parse('2026-12-16T00:00:00.000Z'),day=86400000,signal=()=>new AbortController().signal;
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('CREATE TABLE item(kind TEXT,id TEXT,payload TEXT,PRIMARY KEY(kind,id))');
 const put=(kind,id,status='open',due=null,milestones=[],priority='normal')=>db.prepare('INSERT INTO item VALUES(?,?,?)').run(kind,id,JSON.stringify({kind,id,status,due,priority,revision:1,milestones,title:'private synthetic title'}));
 const reader={async list(kind,cursor){const rows=db.prepare('SELECT payload FROM item WHERE kind=? AND id>? ORDER BY id LIMIT 26').all(kind,cursor?.split('.')[0]??'').map(r=>JSON.parse(r.payload));return {items:rows.slice(0,25),nextCursor:rows.length>25?rows[24].id+'.'+'a'.repeat(64):null};}};
 return {db,put,reader};
}
test('reads more than one page of stored tasks, goal milestones, exact due boundaries; never emits private text or IDs',async t=>{
 const f=fixture(t);for(let i=0;i<26;i++)f.put('task','task-'+String(i).padStart(2,'0'));
 f.put('task','overdue','open',new Date(now-1).toISOString());f.put('task','today','open',new Date(now).toISOString());f.put('task','week','open',new Date(now+7*day).toISOString());f.put('task','month','open',new Date(now+30*day).toISOString());f.put('task','done','complete',new Date(now-1).toISOString());
 f.put('goal','goal-1','open',null,[{id:'m1',done:true},{id:'m2',done:false}]);f.put('goal','goal-2','complete',null,[{id:'m3',done:true}]);
 const week=await loadWorkloadReview(f.reader,7,signal(),now),month=await loadWorkloadReview(f.reader,30,signal(),now);
 a.deepEqual(week.tasks,{open:30,complete:1,overdue:1,dueWithin:1,dueLater:2,undated:26,openHigh:0,openNormal:30,openLow:0,highOverdue:0});a.equal(month.tasks.dueWithin,2);a.equal(month.tasks.dueLater,1);a.deepEqual(week.goals,{open:1,complete:1,overdue:0,dueWithin:0,dueLater:0,undated:1,openHigh:0,openNormal:1,openLow:0,highOverdue:0});a.deepEqual(week.milestones,{complete:2,total:3,percent:66.7});a.doesNotMatch(JSON.stringify(week),/private synthetic title|goal-1|task-00|m1/);
 console.log('Observed synthetic weekly review:',JSON.stringify(week));
});
test('empty stored inventory has zero counts and no invented milestone percentage',async t=>{const f=fixture(t);const v=await loadWorkloadReview(f.reader,7,signal(),now);a.equal(v.tasks.open,0);a.equal(v.tasks.dueLater,0);a.equal(v.goals.dueLater,0);a.deepEqual(v.milestones,{complete:0,total:0,percent:null});});
test('capacity overflow is unavailable rather than a silently partial report',async t=>{const f=fixture(t);for(let i=0;i<201;i++)f.put('task','task-'+String(i).padStart(3,'0'));await a.rejects(loadWorkloadReview(f.reader,7,signal(),now),/REVIEW_UNAVAILABLE/);});
test('malformed row, duplicate ID and cancelled load do not return aggregates',async t=>{const f=fixture(t);f.put('task','a','open','2026-02-30T00:00:00.000Z');await a.rejects(loadWorkloadReview(f.reader,7,signal(),now));const c=new AbortController();c.abort();await a.rejects(loadWorkloadReview(f.reader,7,c.signal,now));const row={id:'a',kind:'task',status:'open',priority:'normal',due:null,revision:1,milestones:[]};await a.rejects(loadWorkloadReview({list:async()=>({items:[row,row],nextCursor:null})},7,signal(),now));});

for(const days of [7,30])test('new deadline partition at '+days+' day horizon',async t=>{
 const f=fixture(t),stamp=n=>new Date(now+n).toISOString();for(const kind of ['task','goal']){
  f.put(kind,'a','open',stamp(-1));f.put(kind,'b','open',stamp(0));f.put(kind,'c','open',stamp(days*day-1));f.put(kind,'d','open',stamp(days*day));f.put(kind,'e','open',stamp(days*day+1));f.put(kind,'f','open',null);f.put(kind,'g','complete',stamp(days*day+1));
 }
 const v=await loadWorkloadReview(f.reader,days,signal(),now);
 for(const c of [v.tasks,v.goals]){a.deepEqual(c,{open:6,complete:1,overdue:1,dueWithin:2,dueLater:2,undated:1,openHigh:0,openNormal:6,openLow:0,highOverdue:0});a.equal(c.open,c.overdue+c.dueWithin+c.dueLater+c.undated);}
});
test('new later deadlines counted across reader pages',async t=>{
 const f=fixture(t);for(let i=0;i<26;i++)f.put('task','task-'+String(i).padStart(2,'0'),'open',new Date(now+31*day).toISOString());
 const v=await loadWorkloadReview(f.reader,30,signal(),now);a.equal(v.tasks.open,26);a.equal(v.tasks.dueLater,26);a.equal(v.goals.dueLater,0);
});

test('priority review partitions both kinds and counts only open overdue high-priority items',async t=>{
 const f=fixture(t),stamp=n=>new Date(now+n).toISOString();for(const kind of ['task','goal']){
  f.put(kind,'a','open',stamp(-1),[],'high');f.put(kind,'b','open',stamp(0),[],'high');f.put(kind,'c','open',null,[],'normal');f.put(kind,'d','open',stamp(-1),[],'low');f.put(kind,'e','complete',stamp(-1),[],'high');f.put(kind,'f','open',stamp(31*day),[],'high');
 }
 const v=await loadWorkloadReview(f.reader,7,signal(),now);
 for(const c of [v.tasks,v.goals]){a.deepEqual(c,{open:5,complete:1,overdue:2,dueWithin:1,dueLater:1,undated:1,openHigh:3,openNormal:1,openLow:1,highOverdue:1});a.equal(c.open,c.openHigh+c.openNormal+c.openLow);}
});
test('priority review across page boundary with empty goal inventory',async t=>{
 const f=fixture(t);for(let i=0;i<26;i++)f.put('task','task-'+String(i).padStart(2,'0'),'open',new Date(now-1).toISOString(),[],i===25?'high':'low');
 const v=await loadWorkloadReview(f.reader,30,signal(),now);a.equal(v.tasks.openHigh,1);a.equal(v.tasks.openLow,25);a.equal(v.tasks.highOverdue,1);a.equal(v.goals.openHigh+v.goals.openNormal+v.goals.openLow+v.goals.highOverdue,0);
});
test('priority review rejects missing or malformed priority without partial totals',async t=>{
 const f=fixture(t);f.put('task','a','open',null,[],'normal');f.put('goal','b','open',null,[],'urgent');await a.rejects(loadWorkloadReview(f.reader,7,signal(),now),/REVIEW_UNAVAILABLE/);
 const row={id:'a',kind:'task',status:'complete',due:null,revision:1,milestones:[]};await a.rejects(loadWorkloadReview({list:async()=>({items:[row],nextCursor:null})},7,signal(),now),/REVIEW_UNAVAILABLE/);
});
