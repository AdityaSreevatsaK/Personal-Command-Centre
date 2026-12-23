const {test}=require('node:test');const assert=require('node:assert/strict');
const {workspaceHref,resolveWorkspaceRoute,plainWorkspaceClick,historyDepth}=require('../.build/apps/web/src/modules/workspace/workspace-navigation.js');
const {focusPlan}=require('../.build/apps/web/src/modules/productivity/planner-focus.js');
const {todayPrioritySummary}=require('../.build/apps/web/src/modules/workspace/home-priorities.js');
const admitted=['intelligence','calendar','productivity','health','gateway','finance','automation','notes','prompts','github'];
const expected=['news','festivals','planner','wellness','applications','finance','notifications','notes','prompts','github'];
test('all named destinations round-trip as exact root fragment URLs',()=>{for(let i=0;i<admitted.length;i++){const href='/#/'+expected[i];assert.equal(workspaceHref(admitted[i]),href);assert.deepEqual(resolveWorkspaceRoute(href.slice(1),admitted),{id:admitted[i],href,replace:false});}assert.equal(workspaceHref(''),'/#/overview');});
test('root and canonical overview are accepted without replacing history',()=>{for(const hash of ['','#/overview'])assert.deepEqual(resolveWorkspaceRoute(hash,[]),{id:'',href:'/#/overview',replace:false});});
test('known routes cannot admit missing capabilities',()=>{for(const id of admitted){const hash=workspaceHref(id).slice(1);assert.deepEqual(resolveWorkspaceRoute(hash,admitted.filter(x=>x!==id)),{id:'',href:'/#/overview',replace:true});}});
test('unknown, malformed, encoded and external fragments fail closed',()=>{for(const hash of ['#/unknown','#/Planner','#/planner?token=x','#/planner/','#/%70lanner','#//example.com','https://example.com','#workspace-main','#/constructor','#/__proto__','#/notes/record-id'])assert.deepEqual(resolveWorkspaceRoute(hash,[...admitted,'constructor','__proto__','toString']),{id:'',href:'/#/overview',replace:true});for(const id of ['constructor','__proto__','toString','https://example.com','planner?x=1'])assert.equal(workspaceHref(id),null);});
test('focused views carry only ids, dates and desk names, and anything else is refused',()=>{
 for(const [id,focus,href] of [['productivity',{view:'today'},'/#/planner/today'],['productivity',{view:'day',date:'2027-01-15'},'/#/planner/day/2027-01-15'],['productivity',{view:'task',id:'a1_B-2'},'/#/planner/task/a1_B-2'],['productivity',{view:'goal',id:'g1'},'/#/planner/goal/g1'],['calendar',{view:'day',date:'2027-01-15'},'/#/festivals/day/2027-01-15'],['intelligence',{view:'desk',desk:'ai_ml'},'/#/news/desk/ai_ml']]){
  assert.equal(workspaceHref(id,focus),href);assert.deepEqual(resolveWorkspaceRoute(href.slice(1),admitted),{id,href,replace:false,focus});
  assert.equal(resolveWorkspaceRoute(href.slice(1),admitted.filter(x=>x!==id)).replace,true);
 }
 for(const hash of ['#/planner/today/x','#/planner/task/','#/planner/task/a%20b','#/planner/task/a?x=1','#/planner/day/2027-02-30','#/planner/day/today','#/festivals/today','#/news/desk/__proto__','#/news/desk/other','#/wellness/task/a','#/planner/task//example.com'])assert.deepEqual(resolveWorkspaceRoute(hash,admitted),{id:'',href:'/#/overview',replace:true},hash);
 assert.equal(workspaceHref('productivity',{view:'task',id:'Call the bank'}),null);assert.equal(workspaceHref('gateway',{view:'today'}),null);
});
test('a linked item is shown with the open work it belongs to, or alone once finished',()=>{
 const now=Date.parse('2027-01-10T09:00:00+05:30'),row=(id,due,status='open')=>({id,kind:'task',status,due:due&&due+'T18:29:59.999Z'});
 const rows=[row('late','2027-01-08'),row('today','2027-01-10'),row('friday','2027-01-15'),row('done','2027-01-10','complete'),row('undated',null)];
 const plan=focus=>{const x=focusPlan(rows,focus,now);return [x.scope.view,x.rows.map(r=>r.id),x.missing];},task=id=>plan({view:'task',id});
 assert.deepEqual(plan({view:'today'}),['today',['late','today'],false]);
 assert.deepEqual(task('late'),['today',['late','today'],false]);
 assert.deepEqual(task('friday'),['day',['friday'],false]);
 assert.deepEqual(task('done'),['item',['done'],false]);
 assert.deepEqual(task('undated'),['item',['undated'],false]);
 assert.deepEqual(task('gone'),['item',[],true]);
 assert.deepEqual(plan({view:'goal',id:'late'}),['item',[],true]);
});
test('only an unmodified primary click is classified as ordinary navigation',()=>{const event={button:0,ctrlKey:false,metaKey:false,shiftKey:false,altKey:false,defaultPrevented:false};assert.equal(plainWorkspaceClick(event),true);for(const key of ['ctrlKey','metaKey','shiftKey','altKey','defaultPrevented'])assert.equal(plainWorkspaceClick({...event,[key]:true}),false);for(const button of [1,2])assert.equal(plainWorkspaceClick({...event,button}),false);});
test('unavailable overview never fabricates zero counts',()=>{assert.equal(todayPrioritySummary(null),null);});
test('verified empty overview displays real zero counts',()=>{assert.deepEqual(todayPrioritySummary({overdue:{total:0,items:[]},today:{total:0,items:[]}}),{overdue:0,today:0,items:[],hidden:0});});
test('counts reflect full bounded summary, overdue rows first, maximum five shown',()=>{const data={overdue:{total:9,items:['o1','o2','o3','o4']},today:{total:7,items:['t1','t2','t3','t4']}};const before=JSON.stringify(data);assert.deepEqual(todayPrioritySummary(data),{overdue:9,today:7,items:['o1','o2','o3','o4','t1'],hidden:11});assert.equal(JSON.stringify(data),before);});
test('hidden count includes omitted upstream rows even when fewer than five shown',()=>{assert.deepEqual(todayPrioritySummary({overdue:{total:7,items:['a','b','c','d']},today:{total:0,items:[]}}),{overdue:7,today:0,items:['a','b','c','d'],hidden:3});});
test('Back counts only in-app entries, so a directly opened page goes home instead of leaving',()=>{const first=historyDepth(null,null,'#/news');assert.equal(first,0);const next=historyDepth(null,{depth:first,hash:'#/news'},'#/notes');assert.equal(next,1);assert.equal(historyDepth(null,{depth:next,hash:'#/notes'},'#/notes'),1);assert.equal(historyDepth({pccDepth:0},{depth:next,hash:'#/notes'},'#/news'),0);for(const state of [{pccDepth:-1},{pccDepth:'9'},{}])assert.equal(historyDepth(state,null,'#/news'),0);});
