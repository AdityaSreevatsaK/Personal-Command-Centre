const {test}=require('node:test');const assert=require('node:assert/strict');
const {festivalList,workspaceHref,resolveWorkspaceRoute,plainWorkspaceClick,historyMark,stepsToPreviousScreen,profileSlugs}=require('../.build/apps/web/src/modules/workspace/workspace-navigation.js');
const {isAppPath}=require('../.build/packages/shared-core/app-paths.js');
const {focusPlan}=require('../.build/apps/web/src/modules/productivity/planner-focus.js');
const {plannerLines,todayPrioritySummary}=require('../.build/apps/web/src/modules/workspace/home-priorities.js');
const {newsLines}=require('../.build/apps/web/src/modules/workspace/home-briefing.js');
const {emptyDayLine,weekLine}=require('../.build/apps/web/src/modules/workspace/home-week.js');
const admitted=['intelligence','calendar','google-calendar','productivity','health','health-medical','health-entries','health-setup','health-doctor','health-workouts','gateway','finance','automation','notes','prompts','bills','github'];
const expected=['news','festivals','calendar','planner','wellness','wellness-medical','wellness-entries','wellness-setup','wellness-doctor','wellness-workouts','applications','finance','notifications','notes','prompts','bills','github'];
const at=address=>{const [pathname,fragment]=address.split('#');return {pathname:pathname||'/',hash:fragment===undefined?'':'#'+fragment};};
const resolve=(address,ids=admitted)=>resolveWorkspaceRoute(at(address),ids);
const home=replace=>({id:'',href:'/',replace});
test('every page is a real path, and the overview is the root',()=>{for(let i=0;i<admitted.length;i++){const href='/'+expected[i];assert.equal(workspaceHref(admitted[i]),href);assert.deepEqual(resolve(href),{id:admitted[i],href,replace:false});assert.equal(isAppPath(href),true);}assert.equal(workspaceHref(''),'/');assert.deepEqual(resolve('/',[]),home(false));assert.deepEqual(resolve('/overview'),home(true));});
test('old fragment links are followed once and rewritten as paths',()=>{
 for(const [old,href] of [['/#/overview','/'],['/#/news','/news'],['/#/planner/today','/planner/today'],['/#/planner/task/a1','/planner/task/a1'],['/#/news/desk/ai_ml','/news/ai-ml'],['/#/festivals/day/2027-01-15','/festivals/day/2027-01-15'],['/#/wellness-medical','/wellness-medical'],['/news#/applications','/applications']]){const route=resolve(old);assert.deepEqual([route.href,route.replace],[href,true],old);}
});
test('every view and selection has its own path that resolves back to it',()=>{
 for(const [id,focus,href] of [['productivity',{view:'today'},'/planner/today'],['productivity',{view:'day',date:'2027-01-15'},'/planner/day/2027-01-15'],['productivity',{view:'task',id:'a1_B-2'},'/planner/task/a1_B-2'],['productivity',{view:'goal',id:'g1'},'/planner/goal/g1'],['productivity',{view:'list',kind:'goal',status:'all'},'/planner/goals'],['productivity',{view:'list',kind:'task',status:'complete'},'/planner/tasks/complete'],
  ['calendar',{view:'day',date:'2027-01-15'},'/festivals/day/2027-01-15'],['calendar',{view:'filter',filter:'major'},'/festivals/major'],['calendar',{view:'filter',filter:'hindu'},'/festivals/hindu'],['calendar',{view:'filter',filter:'other'},'/festivals/other'],['calendar',{view:'filter',filter:'holiday'},'/festivals/holidays'],['calendar',{view:'filter',filter:'all'},'/festivals/all'],
  ['intelligence',{view:'desk',desk:'ai_ml'},'/news/ai-ml'],['intelligence',{view:'desk',desk:'sport'},'/news/sport'],['gateway',{view:'apps',tab:'favourites',category:null},'/applications/favourites'],['gateway',{view:'apps',tab:'all',category:'c1'},'/applications/category/c1'],['gateway',{view:'apps',tab:'recent',category:'c1'},'/applications/recent/category/c1'],
  ['health',{view:'profile',slug:'sample-person',range:'all'},'/wellness/sample-person'],['health',{view:'profile',slug:'sample-person',range:30},'/wellness/sample-person/30-days'],['health-medical',{view:'profile',slug:'sample-person',range:'all'},'/wellness/sample-person/medical'],['health-entries',{view:'profile',slug:'sample-person',range:'all'},'/wellness/sample-person/entries'],['health-entries',{view:'profile',slug:'entries',range:90},'/wellness/entries/entries/90-days'],['health-setup',{view:'profile',slug:'sample-person',range:'all'},'/wellness/sample-person/setup'],['health-workouts',{view:'profile',slug:'sample-person',range:'all'},'/wellness/sample-person/workouts'],['health-workouts',{view:'profile',slug:'sample-person',range:'all',tab:'week'},'/wellness/sample-person/workouts/week'],['health-workouts',{view:'profile',slug:'workouts',range:'all',tab:'log'},'/wellness/workouts/workouts/log'],['health',{view:'profile',slug:'medical',range:'all'},'/wellness/medical'],['health',{view:'profile',slug:'setup',range:7},'/wellness/setup/7-days'],['health',{view:'profile',slug:'परीक्षण',range:'all'},'/wellness/'+encodeURIComponent('परीक्षण')]]){
  assert.equal(workspaceHref(id,focus),href);assert.deepEqual(resolve(href),{id,href,replace:false,focus},href);assert.equal(isAppPath(href),true,href);
  assert.deepEqual(resolve(href,admitted.filter(x=>x!==id)),home(true));
 }
 for(const id of ['weather','credits'])assert.equal(resolve('/'+id,[id]).id,id);
});
test('Festivals opens on the Hindu list unless the address names a list or a day',()=>{
 for(const [address,list] of [['/festivals','hindu'],['/#/festivals','hindu'],['/festivals/hindu','hindu'],['/festivals/major','major'],['/festivals/holidays','holiday'],['/festivals/day/2027-01-15','all']])assert.equal(festivalList(resolve(address).focus),list,address);
});
test('unknown, malformed and unavailable addresses go home',()=>{
 for(const address of ['/unknown','/Planner','/planner/','/%70lanner','//example.com','/constructor','/__proto__','/notes/record-id','/bills/rent','/planner/today/x','/planner/task/','/planner/task/a%20b','/planner/day/2027-02-30','/planner/day/today','/planner/tasks/late','/festivals/today','/festivals/constructor','/calendar/day/2027-01-15','/news/__proto__','/news/other','/news/desk/ai_ml','/wellness/%','/wellness/a.b','/wellness/a%2Fb','/wellness/a/b','/wellness/a/medical/7-days','/wellness/a/setup/7-days','/wellness/a/entries/today','/wellness/a/7-days/entries','/wellness/a/workouts/today','/wellness/a/workouts/7-days','/wellness/a/workouts/week/x','/wellness/a/week','/wellness/a/medical/week','/workouts/a','/wellness-workouts/a','/wellness/a/constructor','/wellness/a/entries/constructor','/wellness-doctor/sample-person','/applications/unknown','/finance/x','/#/unknown','/#/planner?token=x','/#//example.com','/#/%70lanner'])assert.deepEqual(resolve(address,[...admitted,'constructor','__proto__','toString']),home(true),address);
 for(const id of ['constructor','__proto__','toString','https://example.com','planner?x=1'])assert.equal(workspaceHref(id),null);
 assert.equal(workspaceHref('productivity',{view:'task',id:'Call the bank'}),null);assert.equal(workspaceHref('gateway',{view:'today'}),null);
 for(const path of ['/api/v1/me','/assets/main.js','/_worker.js','/_routes.json','/.well-known/oauth-cimd','/news/../api','/planner/a/b/c/d'])assert.equal(isAppPath(path),false,path);
});
test('profile slugs stay readable and distinct',()=>{
 const slugs=rows=>[...profileSlugs(rows.map((name,i)=>({id:'p'+i,name,slot:i+1}))).values()];
 assert.deepEqual(slugs(['Sample Person',' Other. O\'Name ']),['sample-person','other-o-name']);
 assert.deepEqual(slugs(['Sample','sample!']),['sample-1','sample-2']);assert.deepEqual(slugs(['...']),['profile']);
});
test('a linked item is shown with the open work it belongs to, or alone once finished',()=>{
 const now=Date.parse('2027-01-10T09:00:00+05:30'),row=(id,due,status='open',repeat)=>({id,kind:'task',status,due:due&&due+'T18:29:59.999Z',...(repeat?{repeat}:{})});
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
test('completing the item opened from Today keeps the Today list, and a day lists its later repeats',()=>{
 const now=Date.parse('2027-01-10T09:00:00+05:30'),row=(id,due,status='open',repeat)=>({id,kind:'task',status,due:due+'T18:29:59.999Z',...(repeat?{repeat}:{})});
 const rows=[row('late','2027-01-08'),row('today','2027-01-10')],opened=focusPlan(rows,{view:'task',id:'today'},now);
 const after=focusPlan([rows[0],row('today','2027-01-10','complete')],{view:'task',id:'today'},now,opened.scope);
 assert.deepEqual([after.scope.view,after.rows.map(r=>r.id)],['today',['late','today']]);
 const day=focusPlan([row('daily','2027-01-10','open','day/1///2027-01-10'),...rows],{view:'day',date:'2027-01-12'},now);
 assert.deepEqual([day.rows.length,day.upcoming.map(r=>r.id)],[0,['daily']]);
});
test('only an unmodified primary click is classified as ordinary navigation',()=>{const event={button:0,ctrlKey:false,metaKey:false,shiftKey:false,altKey:false,defaultPrevented:false};assert.equal(plainWorkspaceClick(event),true);for(const key of ['ctrlKey','metaKey','shiftKey','altKey','defaultPrevented'])assert.equal(plainWorkspaceClick({...event,[key]:true}),false);for(const button of [1,2])assert.equal(plainWorkspaceClick({...event,button}),false);});
test('unavailable overview never fabricates zero counts',()=>{assert.equal(todayPrioritySummary(null),null);});
test('verified empty overview displays real zero counts',()=>{assert.deepEqual(todayPrioritySummary({overdue:{total:0,items:[]},today:{total:0,items:[]}}),{overdue:0,today:0,items:[],hidden:0});});
test('counts reflect full bounded summary, overdue rows first, maximum five shown',()=>{const data={overdue:{total:9,items:['o1','o2','o3','o4']},today:{total:7,items:['t1','t2','t3','t4']}};const before=JSON.stringify(data);assert.deepEqual(todayPrioritySummary(data),{overdue:9,today:7,items:['o1','o2','o3','o4','t1'],hidden:11});assert.equal(JSON.stringify(data),before);});
test('hidden count includes omitted upstream rows even when fewer than five shown',()=>{assert.deepEqual(todayPrioritySummary({overdue:{total:7,items:['a','b','c','d']},today:{total:0,items:[]}}),{overdue:7,today:0,items:['a','b','c','d'],hidden:3});});
// Follows addresses as the app does, keeping each entry's saved state.
const visit=(addresses,previous=null)=>addresses.map(address=>{previous=historyMark(null,previous,address,resolve(address).id);return {pccDepth:previous.depth,pccStart:previous.start};});
test('Back leaves the screen in one step, whatever was chosen on it',()=>{
 const steps=addresses=>stepsToPreviousScreen(visit(addresses).at(-1));
 assert.equal(steps(['/','/wellness']),1);
 assert.equal(steps(['/','/news/sport','/wellness','/wellness/sample','/wellness/sample/7-days','/wellness/other/7-days']),4);
 assert.equal(steps(['/','/planner','/planner/today','/planner/day/2026-12-25','/planner/task/a1']),4);
 // The medical and doctor pages are screens of their own, although one shares the Wellness address.
 assert.equal(steps(['/wellness/sample','/wellness/sample/7-days','/wellness/sample/medical']),1);
 assert.equal(steps(['/wellness/sample','/wellness-doctor']),1);
 // All entries is a screen of its own: its periods and people take no extra press, and Back opens Wellness.
 assert.equal(steps(['/wellness/sample','/wellness/sample/entries','/wellness/sample/entries/30-days','/wellness/other/entries/30-days']),3);
 assert.equal(steps(['/','/wellness/sample','/wellness/sample/medical','/wellness/other/medical']),2);
 // The browser's own Back lands inside a stay, and that entry still knows where the stay began.
 assert.equal(stepsToPreviousScreen(visit(['/','/news','/news/sport','/news/economy'])[2]),2);
});
test('Back goes home instead of leaving when the visitor arrived on this screen',()=>{
 assert.deepEqual(visit(['/news','/news/sport','/news/economy']).map(stepsToPreviousScreen),[0,0,0]);
 assert.deepEqual(visit(['#/news','/news','/notes']).map(stepsToPreviousScreen),[0,0,1]);
 for(const state of [null,{},{pccDepth:-1},{pccDepth:'9'},{pccStart:3}])assert.equal(stepsToPreviousScreen(state),0);
});
test('an entry keeps its saved numbers, and one saved without a start steps back once',()=>{
 const [,,saved]=visit(['/','/news','/news/sport']);
 assert.deepEqual(historyMark(saved,null,'/news/sport','intelligence'),{depth:2,start:1,address:'/news/sport',screen:'intelligence'});
 assert.equal(stepsToPreviousScreen({pccDepth:0}),0);assert.equal(stepsToPreviousScreen({pccDepth:4}),1);assert.equal(stepsToPreviousScreen({pccDepth:4,pccStart:9}),1);
 const older=historyMark({pccDepth:4},null,'/news/sport','intelligence');
 assert.equal(stepsToPreviousScreen(visit(['/news/economy'],older)[0]),2);
});
test('the planner lines stay silent during routine checks and never hide a failure',()=>{
 const none={overdue:{total:0},today:{total:0}},lines=(reading,options={})=>{const {banner,card}=plannerLines({data:none,pending:false,failure:null,...reading},{expired:false,troubled:false,asOf:'10:16 AM IST',...options});return [banner,card];};
 const normal=['Nothing due today.','Open tasks and goals · As of 10:16 AM IST'],trouble={troubled:true};
 assert.deepEqual(lines({}),normal);
 for(const failure of [null,'declined'])assert.deepEqual(lines({pending:true,failure}),normal,'a held value reads as normal during a routine check');
 for(const [data,expired] of [[null,false],[none,true]]){
  assert.deepEqual(lines({data,pending:true},{expired}),['',''],'no answer for today yet');
  assert.match(lines({data,pending:true,failure:'declined'},{expired,...trouble})[0],/^Still trying to reach your planner/);
  assert.match(lines({data,failure:'timeout'},{expired,...trouble})[0],/couldn’t be loaded: the server took too long/);
 }
 assert.match(lines({},{expired:true})[0],/^Today has changed/);
 for(const [reading,state] of [[{pending:true,failure:'declined'},/Still trying to update/],[{failure:'declined'},/Couldn’t update: the server declined/]]){const [banner,card]=lines(reading,trouble);assert.equal(banner,'Nothing due today. (as of 10:16 AM IST)');assert.match(card,state);}
});
test('the news card is silent through a routine load and first fetch, and explains a slow, requested or failed one',()=>{
 const now=Date.parse('2027-01-10T09:00:00+05:30'),view=data=>({briefing:{data,freshness:{observedAt:'2027-01-10T03:00:00Z'}},sources:[{source:'s',nextAttemptAt:null}]}),empty=view(null),saved=view({items:[]});
 const idle={running:false,automatic:false,result:null},fetching={running:true,automatic:true,result:null};
 const lines=(reading,refreshing=idle,options={})=>{const {waiting,note,stale}=newsLines({data:null,pending:false,failure:null,...reading},refreshing,{troubled:false,slow:false,...options},now);return [waiting,note,stale];};
 for(const failure of [null,'declined'])assert.deepEqual(lines({pending:true,failure}),[true,null,null],'first load');
 for(const reading of [{},{pending:true},{pending:true,failure:'declined'}])assert.deepEqual(lines({data:saved,...reading},fetching),[false,null,null],'held stories read as normal');
 assert.deepEqual(lines({data:empty}),[true,null,null],'an empty answer is not final while the first fetch is about to start');
 assert.deepEqual(lines({data:empty},fetching),[true,null,null]);
 assert.match(lines({data:empty},fetching,{slow:true})[1],/Fetching them now/);
 const failed=lines({data:empty},{running:false,automatic:true,result:{ok:false,failure:'timeout'}});assert.equal(failed[0],false);assert.match(failed[1],/^Couldn’t fetch headlines: the server took too long/);
 assert.match(lines({pending:true},idle,{troubled:true})[1],/^Still trying to load/);assert.match(lines({failure:'declined'},idle,{troubled:true})[1],/couldn’t be loaded: the server declined/);
 assert.match(lines({data:saved,failure:'declined'},idle,{troubled:true})[2],/^Couldn’t update: the server declined/);
});
test('the week never says nothing is due before every source has answered',()=>{
 const line=(state,week={})=>weekLine({beyond:0,empty:true,...week},{waiting:false,known:true,pending:false,complete:true,...state});
 assert.equal(line({waiting:true}),'');assert.equal(line({complete:false}),'Times in IST');assert.match(line({}),/^Nothing is due/);
 assert.match(line({known:false,pending:true}),/^Still trying/);assert.match(line({known:false}),/can’t be checked/);assert.equal(line({},{beyond:2,empty:false}),'2 more in your planner');
});
test('an empty day is called free only when nothing can be missing from it',()=>{
 const now=Date.parse('2027-01-10T06:30:00Z'),listed=[{kind:'task',id:'a',title:'a',due:'2027-01-12T18:29:59.999Z',priority:'normal'}];
 const line=(date,{overdue=0,carried=0,upcoming=1,complete=true}={})=>emptyDayLine({overdue:{total:overdue,items:[]},carried,upcoming:{total:upcoming,items:listed}},date,now,complete);
 assert.equal(line('2027-01-10'),'Nothing planned');assert.equal(line('2027-01-10',{overdue:2,carried:2}),'Nothing planned');assert.equal(line('2027-01-10',{overdue:2,carried:1}),'Nothing more today');
 assert.equal(line('2027-01-14'),'Nothing planned');assert.equal(line('2027-01-11',{upcoming:5}),'Nothing planned');assert.equal(line('2027-01-14',{upcoming:5}),'Nothing listed here');
 assert.equal(line('2027-01-11',{complete:false}),'Nothing listed here');assert.equal(emptyDayLine(null,'2027-01-11',now,true),'Nothing listed here');
});
