const {test}=require('node:test');const assert=require('node:assert/strict');
const {festivalList,workspaceHref,resolveWorkspaceRoute,plainWorkspaceClick,historyMark,stepsToPreviousScreen,profileSlugs}=require('../.build/apps/web/src/modules/workspace/workspace-navigation.js');
const {isAppPath}=require('../.build/packages/shared-core/app-paths.js');
const {FIRST_PAGE,focusPlan,loadPage}=require('../.build/apps/web/src/modules/productivity/planner-focus.js');
const {dayTurn,plannerLine}=require('../.build/apps/web/src/modules/workspace/home-priorities.js');
const {indiaDateKey}=require('../.build/packages/shared-core/daily-overview.js');
const {newsLines}=require('../.build/apps/web/src/modules/workspace/home-briefing.js');
const admitted=['intelligence','calendar','google-calendar','productivity','health','health-medical','health-entries','health-setup','health-doctor','health-workouts','gateway','finance','automation','notes','prompts','bills','outings','expenses','learning','github'];
const expected=['news','festivals','calendar','planner','wellness','wellness-medical','wellness-entries','wellness-setup','wellness-doctor','wellness-workouts','applications','finance','notifications','notes','prompts','bills','outings','expenses','learning','github'];
const at=address=>{const [pathname,fragment]=address.split('#');return {pathname:pathname||'/',hash:fragment===undefined?'':'#'+fragment};};
const resolve=(address,ids=admitted)=>resolveWorkspaceRoute(at(address),ids);
const home=replace=>({id:'',href:'/',replace});
test('every page is a real path, and the overview is the root',()=>{for(let i=0;i<admitted.length;i++){const href='/'+expected[i];assert.equal(workspaceHref(admitted[i]),href);assert.deepEqual(resolve(href),{id:admitted[i],href,replace:false});assert.equal(isAppPath(href),true);}assert.equal(workspaceHref(''),'/');assert.deepEqual(resolve('/',[]),home(false));assert.deepEqual(resolve('/overview'),home(true));});
test('old fragment links are followed once and rewritten as paths',()=>{
 for(const [old,href] of [['/#/overview','/'],['/#/news','/news'],['/#/planner/today','/planner/today'],['/#/planner/task/a1','/planner/task/a1'],['/#/news/desk/ai_ml','/news/ai-ml'],['/#/festivals/day/2027-01-15','/festivals/day/2027-01-15'],['/#/wellness-medical','/wellness-medical'],['/#/notes','/notes'],['/news#/applications','/applications']]){const route=resolve(old);assert.deepEqual([route.href,route.replace],[href,true],old);}
});
test('every view and selection has its own path that resolves back to it',()=>{
 for(const [id,focus,href] of [['productivity',{view:'today'},'/planner/today'],['productivity',{view:'day',date:'2027-01-15'},'/planner/day/2027-01-15'],['productivity',{view:'task',id:'a1_B-2'},'/planner/task/a1_B-2'],['productivity',{view:'goal',id:'g1'},'/planner/goal/g1'],['productivity',{view:'list',status:'all'},'/planner/tasks'],['productivity',{view:'list',status:'complete'},'/planner/tasks/complete'],
  ['calendar',{view:'day',date:'2027-01-15'},'/festivals/day/2027-01-15'],['calendar',{view:'day',date:'2027-01-26',filter:'holiday'},'/festivals/holidays/day/2027-01-26'],['calendar',{view:'filter',filter:'major'},'/festivals/major'],['calendar',{view:'filter',filter:'hindu'},'/festivals/hindu'],['calendar',{view:'filter',filter:'other'},'/festivals/other'],['calendar',{view:'filter',filter:'holiday'},'/festivals/holidays'],['calendar',{view:'filter',filter:'all'},'/festivals/all'],
  ['intelligence',{view:'desk',desk:'ai_ml'},'/news/ai-ml'],['intelligence',{view:'desk',desk:'sport'},'/news/sport'],['gateway',{view:'apps',tab:'favourites',category:null},'/applications/favourites'],['gateway',{view:'apps',tab:'all',category:'c1'},'/applications/category/c1'],['gateway',{view:'apps',tab:'recent',category:'c1'},'/applications/recent/category/c1'],
  ['prompts',{view:'record',id:'00000000-0000-4000-8000-000000000001',editing:false},'/prompts/00000000-0000-4000-8000-000000000001'],['prompts',{view:'record',id:'00000000-0000-4000-8000-000000000001',editing:true},'/prompts/00000000-0000-4000-8000-000000000001/edit'],['prompts',{view:'new-record'},'/prompts/new'],
  ['notes',{view:'record',id:'00000000-0000-4000-8000-000000000001',editing:false},'/notes/00000000-0000-4000-8000-000000000001'],['notes',{view:'record',id:'00000000-0000-4000-8000-000000000001',editing:true},'/notes/00000000-0000-4000-8000-000000000001/edit'],['notes',{view:'new-record'},'/notes/new'],['learning',{view:'practice'},'/learning/practice'],
  // Not a record's id, but still the library's page, which says that it was not found.
  ['prompts',{view:'record',id:'a%20b',editing:false},'/prompts/a%20b'],['notes',{view:'record',id:'a%20b',editing:false},'/notes/a%20b'],
  ['health',{view:'profile',slug:'sample-person',range:'all'},'/wellness/sample-person/all-time'],['health',{view:'profile',slug:'sample-person',range:30},'/wellness/sample-person/30-days'],['health-medical',{view:'profile',slug:'sample-person',range:'all'},'/wellness/sample-person/medical'],['health-entries',{view:'profile',slug:'sample-person',range:'all'},'/wellness/sample-person/entries'],['health-entries',{view:'profile',slug:'entries',range:90},'/wellness/entries/entries/90-days'],['health-setup',{view:'profile',slug:'sample-person',range:'all'},'/wellness/sample-person/setup'],['health-workouts',{view:'profile',slug:'sample-person',range:'all'},'/wellness/sample-person/workouts'],['health-workouts',{view:'profile',slug:'sample-person',range:'all',tab:'week'},'/wellness/sample-person/workouts/week'],['health-workouts',{view:'profile',slug:'workouts',range:'all',tab:'log'},'/wellness/workouts/workouts/log'],['health',{view:'profile',slug:'medical',range:'all'},'/wellness/medical/all-time'],['health',{view:'profile',slug:'setup',range:7},'/wellness/setup/7-days'],['health',{view:'profile',slug:'परीक्षण',range:'all'},'/wellness/'+encodeURIComponent('परीक्षण')+'/all-time']]){
  assert.equal(workspaceHref(id,focus),href);assert.deepEqual(resolve(href),{id,href,replace:false,focus},href);assert.equal(isAppPath(href),true,href);
  assert.deepEqual(resolve(href,admitted.filter(x=>x!==id)),home(true));
 }
 for(const id of ['weather','credits'])assert.equal(resolve('/'+id,[id]).id,id);
});
test('Festivals opens on the Hindu list unless the address names a list or a day',()=>{
 for(const [address,list] of [['/festivals','hindu'],['/#/festivals','hindu'],['/festivals/hindu','hindu'],['/festivals/major','major'],['/festivals/holidays','holiday'],['/festivals/hindu/day/2027-01-15','hindu'],['/festivals/day/2027-01-15','all']])assert.equal(festivalList(resolve(address).focus),list,address);
});
// A bookmark from before the period was always named opens the last 30 days. All entries still lists everything.
test('a Wellness address without a period is rewritten to 30 days, and the pages that list everything keep all time',()=>{
 for(const [id,href,range,written] of [['health','/wellness/sample',30,'/wellness/sample/30-days'],['health','/#/wellness/sample',30,'/wellness/sample/30-days'],['health-entries','/wellness/sample/entries','all','/wellness/sample/entries'],['health-entries','/wellness/sample/entries/all-time','all','/wellness/sample/entries'],['health-medical','/wellness/sample/medical','all','/wellness/sample/medical'],['health-setup','/wellness/sample/setup','all','/wellness/sample/setup']])
  assert.deepEqual(resolve(href),{id,href:written,replace:href!==written,focus:{view:'profile',slug:'sample',range}},href);
});
test('a Wellness address names a month or own dates, and a wrong one opens the usual period',()=>{
 for(const [end,range,written] of [['2026-12','2026-12'],['2026-12-05-to-2027-01-02','2026-12-05-to-2027-01-02'],['2027-01-02-to-2026-12-05','2026-12-05-to-2027-01-02'],['2026-13',30,'30-days'],['2026-02-30-to-2026-03-02',30,'30-days'],['0001-01-01-to-2026-03-02',30,'30-days'],['2026-12-05',30,'30-days']]){
  const href='/wellness/sample/'+end,to='/wellness/sample/'+(written??range);assert.deepEqual(resolve(href),{id:'health',href:to,replace:href!==to,focus:{view:'profile',slug:'sample',range}},href);assert.equal(isAppPath(href),true,href);
 }
 assert.equal(workspaceHref('health-entries',{view:'profile',slug:'sample',range:'2026-12'}),'/wellness/sample/entries/2026-12');assert.equal(resolve('/wellness/sample/entries/2026-13').href,'/wellness/sample/entries');
});
test('unknown, malformed and unavailable addresses go home',()=>{
 for(const address of ['/unknown','/Planner','/planner/','/%70lanner','//example.com','/constructor','/__proto__','/notes/','/notes/new/edit','/notes/a1/delete','/notes/a1/edit/x','/notes/a.b','/prompts/','/prompts/new/edit','/prompts/a1/delete','/prompts/a1/edit/x','/prompts/a.b','/bills/rent','/outings/2009','/expenses/2027-01','/learning/a1','/learning/practice/a1','/planner/today/x','/planner/task/','/planner/task/a%20b','/planner/day/2027-02-30','/planner/day/today','/planner/tasks/late','/festivals/today','/festivals/hindu/2027-01-15','/festivals/hindu/day','/festivals/hindu/day/2027-02-30','/festivals/late/day/2027-01-15','/festivals/constructor','/calendar/day/2027-01-15','/news/__proto__','/news/other','/news/desk/ai_ml','/wellness/%','/wellness/a.b','/wellness/a%2Fb','/wellness/a/b','/wellness/a/medical/7-days','/wellness/a/setup/all-time','/wellness/a/all','/wellness/a/all-days','/wellness/a/setup/7-days','/wellness/a/entries/today','/wellness/a/7-days/entries','/wellness/a/workouts/today','/wellness/a/workouts/7-days','/wellness/a/workouts/week/x','/wellness/a/week','/wellness/a/medical/week','/workouts/a','/wellness-workouts/a','/wellness/a/constructor','/wellness/a/entries/constructor','/wellness-doctor/sample-person','/applications/unknown','/finance/x','/#/unknown','/#/planner?token=x','/#//example.com','/#/%70lanner'])assert.deepEqual(resolve(address,[...admitted,'constructor','__proto__','toString']),home(true),address);
 for(const id of ['constructor','__proto__','toString','https://example.com','planner?x=1'])assert.equal(workspaceHref(id),null);
 assert.equal(workspaceHref('productivity',{view:'task',id:'Call the bank'}),null);assert.equal(workspaceHref('gateway',{view:'today'}),null);for(const id of ['notes','prompts'])assert.equal(workspaceHref(id,{view:'record',id:'A private title',editing:false}),null);
 for(const path of ['/api/v1/me','/assets/main.js','/_worker.js','/_routes.json','/.well-known/oauth-cimd','/news/../api','/planner/a/b/c/d'])assert.equal(isAppPath(path),false,path);
});
test('profile slugs stay readable and distinct',()=>{
 const slugs=rows=>[...profileSlugs(rows.map((name,i)=>({id:'p'+i,name,slot:i+1}))).values()];
 assert.deepEqual(slugs(['Sample Person',' Other. O\'Name ']),['sample-person','other-o-name']);
 assert.deepEqual(slugs(['Sample','sample!']),['sample-1','sample-2']);assert.deepEqual(slugs(['...']),['profile']);
});
test('a link to a goal list from before goals became tasks opens the task list with the same status',()=>{
 for(const [old,href,status] of [['/planner/goals','/planner/tasks','all'],['/planner/goals/open','/planner/tasks/open','open'],['/planner/goals/complete','/planner/tasks/complete','complete'],['/#/planner/goals/open','/planner/tasks/open','open']])assert.deepEqual(resolve(old),{id:'productivity',href,replace:true,focus:{view:'list',status}},old);
});
test('each page of the planner holds a page of both kinds, and only a kind that has more is read again',async()=>{
 const pages={task:{'':[['c','e'],'t2'],t2:[['g'],'t3'],t3:[['k'],null]},goal:{'':[['a','d'],'g2'],g2:[['b'],null]}},asked=[];
 const client={list:async(kind,cursor)=>{asked.push(kind+':'+(cursor??''));const [ids,nextCursor]=pages[kind][cursor??''];return {items:ids.map(id=>({id,kind})),nextCursor};}};
 const shown=[];for(let place=FIRST_PAGE;place;){const page=await loadPage(client,place,new AbortController().signal);shown.push(page.items.map(x=>x.id));place=page.next;}
 assert.deepEqual(shown,[['a','c','d','e'],['b','g'],['k']]);assert.deepEqual(asked,['task:','goal:','task:t2','goal:g2','task:t3']);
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
test('a prompt and its form belong to one stay in the library',()=>{assert.equal(stepsToPreviousScreen(visit(['/','/prompts','/prompts/a1','/prompts/a1/edit']).at(-1)),3);});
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
test('the status line of What’s due stays silent during routine checks and never hides a failure',()=>{
 const said=(reading,options={})=>plannerLine({data:{},pending:false,failure:null,...reading},{expired:false,troubled:false,asOf:'10:16 AM IST',...options}).text;
 const normal='Open tasks · As of 10:16 AM IST',trouble={troubled:true};
 assert.equal(said({}),normal);
 for(const failure of [null,'declined'])assert.equal(said({pending:true,failure}),normal,'a held value reads as normal during a routine check');
 for(const [data,expired] of [[null,false],[{},true]]){
  assert.equal(said({data,pending:true},{expired}),'','no answer for today yet');
  assert.match(said({data,pending:true,failure:'declined'},{expired,...trouble}),/^Still trying to reach your planner/);
  assert.match(said({data,failure:'timeout'},{expired,...trouble}),/couldn’t be loaded: the server took too long/);
 }
 assert.equal(said({},{expired:true}),'Your planner summary couldn’t be loaded.','yesterday’s list is never shown as today’s');
 assert.match(said({pending:true,failure:'declined'},trouble),/^Showing 10:16 AM IST data. Still trying to update/);
 assert.match(said({failure:'declined'},trouble),/^Showing 10:16 AM IST data. Couldn’t update: the server declined/);
});
test('an open page asks once for a new day, whatever the clocks say and whether or not the answer arrives',()=>{
 const HOUR=3600000,evening=Date.parse('2027-01-10T22:00:00+05:30'),midnight=evening+2*HOUR;
 // Two nights on one page. `off`: how far the computer's clock is ahead of the server's. Times are the computer's.
 const night=({off=0,answers=true})=>{
  const reply=now=>({observedAt:new Date(now-off).toISOString(),askedAt:now}),asks=[];
  let summary=reply(evening),asked=indiaDateKey(evening);
  for(let now=evening;now<evening+30*HOUR;now+=1000){
   const turn=dayTurn(summary,asked,now,.5);
   if(now>=midnight&&now<midnight+HOUR&&!asks.length)assert.equal(turn.expired,true,'yesterday’s list is out at midnight');
   if(!turn.turning||turn.wait>0)continue;
   asks.push(now-midnight);asked=indiaDateKey(now);if(answers)summary=reply(now);
  }
  return {asks,left:dayTurn(summary,asked,evening+30*HOUR,.5)};
 };
 assert.deepEqual(night({}).asks,[6000,24*HOUR+6000],'once each day, a few seconds after midnight');
 assert.deepEqual(night({answers:false}).asks,[6000,24*HOUR+6000],'a failed read is left to its button');
 for(const off of [5000,-5000,26*HOUR,-26*HOUR]){const {asks,left}=night({off});assert.ok(asks.length<=2,off+': '+asks);assert.equal(left.expired,false,'an answer to a question of today is taken');}
 assert.ok(night({off:30000}).asks[0]>30000,'waits until the server’s day has turned too');
 // Seen again in the morning: at once.
 assert.equal(dayTurn({observedAt:new Date(evening).toISOString(),askedAt:evening},'2027-01-10',midnight+8*HOUR,1).wait,0);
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
