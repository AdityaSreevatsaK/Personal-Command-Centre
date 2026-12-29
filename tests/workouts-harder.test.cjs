const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {decodePlanInput,nextVersions}=require('../.build/apps/api/src/modules/health/workouts');
const {EMPTY_STEP,grownTemplate,readStepOf}=require('../.build/apps/api/src/modules/health/workout-step');
const rules=require('../.build/apps/web/src/modules/health/workout-harder'),model=require('../.build/apps/web/src/modules/health/workout-model');
const {addDays}=require('../.build/apps/web/src/modules/health/wellness-series');
// Synthetic exercises and numbers only. 2 March 2026 is a Monday.
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),today='2026-03-30';
const target=(sets,low,high)=>({sets,low,high,loadG:null}),entry=(n,name,more)=>({id:uuid(n),revision:1,data:{name,muscles:'',equipment:'',unit:'reps',side:'',load:'body',target:target(3,8,10),pace:null,restS:null,video:'',level:'easy',how:'',safety:'',progression:'',...more}});
const line=(n,sets,low,high,more)=>({exerciseId:uuid(n),name:'Sample '+n,unit:'reps',side:'',load:'body',target:target(sets,low,high),section:'main',pace:null,restS:null,circuit:null,note:'',...more});
const walk=line(9,1,60,60,{unit:'seconds',section:'warm-up'}),stairs=line(8,1,3,3,{unit:'climbs',section:'stairs'}),stretch=line(7,1,30,30,{unit:'seconds',section:'stretch'});
const template=(id,lines,more)=>({id,name:'Sample '+id,lines,circuits:[],steady:false,...more}),A=template('a',[walk,line(1,3,8,10),line(2,2,12,15),stairs,stretch]),B=template('b',[walk,line(3,3,8,12),line(4,5,15,15)]);
const planOf=(more,since='2026-03-02')=>{const input={templates:[A,B],week:['a',null,'b',null,'a',null,'rest'],buildUp:null,...more};return {...input,versions:nextVersions(null,input,since)};};
const spare=(n,group,part,quieterOf=null)=>({exerciseId:uuid(n),group,part,quieterOf}),SPARES=[spare(20,'cardio','whole'),spare(21,'cardio','whole',uuid(20)),spare(22,'strength','back'),spare(23,'strength','back'),spare(24,'strength','legs'),spare(25,'balance','legs'),spare(26,'mobility','hips'),spare(1,'strength','legs')];
const library=[1,2,3,4,7,8,9,20,21,22,23,24,25,26].map(n=>entry(n,'Sample '+n)),step=(more,plan=null)=>readStepOf(1,{...EMPTY_STEP,spares:SPARES,...more},plan);
// Every planned day from the first Monday on, done as planned unless `skip` or `change` says otherwise.
function history(plan,{from='2026-03-02',to=addDays(today,-1),skip=[],change=x=>x}={}){
 const all=[];for(let day=from,n=100;day<=to;day=addDays(day,1),n++){const own=model.plannedTemplate(plan,day);if(own&&!skip.includes(day))all.push({id:uuid(n),revision:1,data:change(model.completeSession(own,day,[]),all.length)});}
 return all;
}
const known=(more={},sessions)=>{const plan=more.plan??planOf();return {plan,library,step:step(),today,extras:[],sessions:sessions??history(plan),...more};};
const item=(session,at,more)=>({...session,items:session.items.map((x,i)=>i===at?{...x,...more}:x)}),last=(more,ago=0)=>(session,at)=>at===11-ago?more(session):session;
test('the question comes after enough time and workouts, and stays away whenever something speaks against it',()=>{
 const plan=planOf(),ask=(options,more,begun=false)=>rules.askNow(known({plan,...more},history(plan,options)),begun);a.equal(history(plan).length,12);
 a.deepEqual(ask(),{days:28,weeks:4});
 // Not long enough, or not often enough.
 a.equal(ask({from:'2026-03-18'}),null);a.ok(ask({from:'2026-03-16'}));a.equal(rules.askNow(known({plan},history(plan).filter((_,i)=>[0,3,6,9,11].includes(i))),false),null);
 // One of the last two in part, a planned day in four left out, a break, and one that is long ago.
 const half=session=>item(session,1,{sets:session.items[1].sets.map((set,i)=>i?{...set,state:'skipped',value:null}:set)});for(const ago of [0,1])a.equal(ask({change:last(half,ago)}),null);a.ok(ask({change:last(half,2)}));
 a.equal(ask({skip:['2026-03-04','2026-03-09','2026-03-13']}),null);a.ok(ask({skip:['2026-03-04','2026-03-13']}));a.equal(ask({to:'2026-03-20'}),null);
 // Twelve weeks with one gap in them: most days were kept, but only four workouts came after a gap of ten days or more.
 const long=planOf({},'2026-01-05'),gap=skip=>rules.askNow(known({plan:long},history(long,{from:'2026-01-05',skip})),false);a.ok(gap(['2026-03-11','2026-03-13','2026-03-16']));a.equal(gap(['2026-03-11','2026-03-13','2026-03-16','2026-03-18']),null,'a break');
 // Something open, in the list or not stored yet.
 a.equal(ask({change:(session,at)=>at===3?{...session,status:'open'}:session}),null);a.equal(ask({},{},true),null);
 // Pain, "Hard" or an early stop of the last two weeks. A tired muscle is no pain, and a swap is no stop.
 const felt=(kind,more)=>session=>item(session,1,{discomfort:[{kind,place:'Knee',severity:'mild',lasted:'',resolved:'yes',action:'carried-on',...more}]});
 for(const more of [felt('pain'),felt('joint'),felt('soreness',{severity:'strong'}),felt('joint',{resolved:'unknown'}),session=>({...session,effort:'hard'}),session=>item(session,1,{effort:'hard'}),session=>item(session,1,{ended:'stopped'})]){a.equal(ask({change:last(more,3)}),null);a.ok(ask({change:last(more,8)}));}
 a.ok(ask({change:last(felt('fatigue'),3)}));
 // Quiet after "Not now" or a step, a build-up that goes on, another plan than the one that was done, and nothing left to offer.
 a.equal(ask({},{step:step({quietUntil:'2026-03-31'})}),null);a.ok(ask({},{step:step({quietUntil:today})}));
 // Pain that was said but could not be stored.
 const said=day=>rules.askNow(known({plan},history(plan)),false,day);a.equal(said(today),null);a.equal(said(addDays(today,-13)),null);a.ok(said(addDays(today,-14)));
 const stage=(weeks,mainSets)=>({weeks,mainSets,rounds:null,climbs:null,note:''}),built=weeks=>planOf({buildUp:{from:'2026-02-02',stages:[stage(weeks,3),stage(null,3)]}});a.ok(rules.askNow(known({plan:built(1)}),false));a.equal(rules.askNow(known({plan:built(40)}),false),null);
 a.equal(ask({},{plan:planOf({templates:[template('a',[line(1,4,8,10)]),template('b',[line(3,4,8,12)])]})}),null);
 const top=planOf({templates:[template('a',[line(1,5,15,15)]),template('b',[line(3,5,15,15)])]});a.equal(rules.askNow(known({plan:top,step:null}),false),null);a.ok(rules.askNow(known({plan:top}),false));
});
test('pain that is still there keeps the question away until it is marked as gone, however old it is',()=>{
 const plan=planOf(),felt=(resolved,place='Left knee')=>session=>item(session,1,{discomfort:[{kind:'joint',place,severity:'mild',lasted:'',resolved,action:'carried-on'}]}),all=changes=>history(plan,{change:(session,at)=>changes[at]?.(session)??session}),ask=changes=>rules.askNow(known({plan},all(changes)),false),shown=changes=>rules.forgottenPain({sessions:all(changes),today})?.entry.data.date??null;
 // The first of twelve workouts, four weeks ago. Without an answer the two weeks are enough.
 a.equal(ask({0:felt('no')}),null);a.ok(ask({0:felt('unknown')}));a.ok(ask({0:felt('yes')}));
 // A later day clears the same place only, and neither an earlier one nor "Other" clears anything.
 a.ok(ask({0:felt('no'),2:felt('yes',' left KNEE ')}));for(const other of [{0:felt('no'),2:felt('yes','Right knee')},{0:felt('yes'),2:felt('no')},{0:felt('no','Other'),2:felt('yes','Other')}])a.equal(ask(other),null);
 // Named on the Plan tab once it is older than two weeks, the newest first. Marking that one also ends the older one of the same place.
 a.equal(shown({0:felt('no'),2:felt('no')}),'2026-03-06');a.equal(shown({10:felt('no')}),null);a.equal(shown({0:felt('unknown')}),null);
 const sessions=all({0:felt('no'),2:felt('no')}),found=rules.forgottenPain({sessions,today}),gone=rules.painGone(found.entry.data,found),after=sessions.map(x=>x.id===found.entry.id?{...x,data:gone}:x);
 a.equal(gone.items[1].discomfort[0].resolved,'yes');a.deepEqual({...gone,items:gone.items.map(x=>({...x,discomfort:[]}))},{...found.entry.data,items:found.entry.data.items.map(x=>({...x,discomfort:[]}))});a.deepEqual(rules.openPain(after),[]);a.ok(rules.askNow(known({plan},after),false));
});
test('a harder plan is one the server accepts, grows a week by no more than its limit and leaves everything else alone',()=>{
 const setup=known(),weekly=rules.weeklySets(setup.plan),harder=(kinds,take=()=>true,own=setup)=>{const changes=rules.changesFor(own,kinds),picks=rules.firstPicks(own),offers=kinds.includes('new')?rules.slotsFor(own,changes).flatMap(slot=>{const offer=rules.offerFor(own,[],picks,slot);return offer&&take(slot)?[offer]:[];}):[];return {changes,offers,plan:rules.harderPlan(own,changes,offers)};};
 a.equal(weekly,2*5+8);
 for(const kinds of [['reps'],['sets'],['new'],['reps','sets'],['sets','new'],['reps','sets','new']]){
  const {changes,offers,plan}=harder(kinds,slot=>!slot.extra);a.ok(changes.length+offers.length>0,kinds.join());a.ok(decodePlanInput(plan),kinds.join());a.ok(rules.weeklySets(plan)<=weekly*1.3,kinds.join()+' '+rules.weeklySets(plan));
  a.equal(new Set(changes.map(({templateId,at})=>templateId+at)).size,changes.length,'never more reps and a set on one line');
  // Warm-up, stairs and stretching stay, and so does the plan that it was made from.
  for(const [i,own] of plan.templates.entries())a.deepEqual(own.lines.filter(x=>x.section!=='main'),setup.plan.templates[i].lines.filter(x=>x.section!=='main'));
 }
 a.deepEqual(setup.plan,planOf());a.deepEqual(harder(['reps']).changes.map(({line:{name},to})=>[name,to.low,to.high]),[['Sample 1',10,12],['Sample 3',10,14]]);a.deepEqual(rules.moreReps(line(1,2,20,55,{unit:'seconds'})),target(2,25,60));a.equal(rules.moreReps(line(1,2,56,56,{unit:'seconds'})),null);
 a.ok(harder(['sets']).changes.every(({line,to})=>to.sets===line.target.sets+1&&to.sets<=5));a.deepEqual(rules.harderPlan(setup,[],[]).templates,setup.plan.templates);
 // A small plan has no room for more sets at all.
 a.deepEqual(harder(['sets','new'],undefined,known({plan:planOf({templates:[template('a',[line(1,1,8,10)]),B],week:['a',null,null,null,null,null,null]})})).changes,[]);
 // The numbers of a finished build-up become those of the plan, so that the sets on the screen really rise.
 const buildUp={from:'2026-01-05',stages:[{weeks:2,mainSets:2,rounds:null,climbs:null,note:''},{weeks:null,mainSets:4,rounds:null,climbs:{low:6,high:6},note:''}]},plan=planOf({buildUp}),made=harder(['sets'],undefined,known({plan})).plan,shown=(own,day)=>model.templateOn(own,own.templates[0],day,[]).lines.map(({target})=>[target.sets,target.low]);
 a.equal(made.buildUp,null);a.deepEqual(shown(plan,today),[[1,60],[4,8],[4,12],[1,6],[1,30]]);a.deepEqual(shown(made,today).map(([sets])=>sets).reduce((x,y)=>x+y),shown(plan,today).map(([sets])=>sets).reduce((x,y)=>x+y)+1+(harder(['sets'],undefined,known({plan})).changes.filter(x=>x.templateId==='a').length-1));a.equal(shown(made,today)[3][1],6);
});
test('another exercise comes from the same group and part first, and a refused one never comes back',()=>{
 const setup=known(),picks=rules.firstPicks(setup),slots=rules.slotsFor(setup,[]),[work]=slots.filter(x=>!x.extra),names=[];
 // What the plan holds is no spare exercise, a quiet version stands behind the one with jumps, and nothing is offered twice.
 a.equal(new Set(Object.values(picks)).size,Object.values(picks).length);a.ok(!Object.values(picks).includes(uuid(1))&&!Object.values(picks).includes(uuid(21)));
 for(const {key,extra} of slots)a.equal([uuid(25),uuid(26)].includes(picks[key]),extra);
 let refused=[],now={[work.key]:uuid(22)};for(;now[work.key];){names.push(now[work.key]);refused=[...refused,now[work.key]];now={...now,[work.key]:rules.nextPick(setup,refused,now,work)};a.ok(!refused.includes(now[work.key]));}
 a.deepEqual(names,[23,24,20,21].reduce((all,n)=>[...all,uuid(n)],[uuid(22)]));a.equal(rules.offerFor(setup,refused,now,work),null);
 const again=known({step:step({refused:[uuid(22),uuid(20)]})});a.ok(!Object.values(rules.firstPicks(again)).some(id=>[uuid(22),uuid(20)].includes(id)));
 a.equal(rules.offerFor(setup,[],{[work.key]:uuid(20)},work).twin.entry.id,uuid(21));a.equal(rules.offerFor(setup,[uuid(21)],{[work.key]:uuid(20)},work).twin,null);
 // At most one calm extra for a workout, and it is never counted as work.
 const [extra]=slots.filter(x=>x.extra),plan=rules.harderPlan(setup,[],[rules.offerFor(setup,[],picks,extra)]),with1=known({plan:{...setup.plan,...plan}});a.equal(rules.weeklySets(plan),rules.weeklySets(setup.plan));a.ok(!rules.slotsFor(with1,[]).some(({key})=>key===extra.key));a.ok(decodePlanInput(plan));
});
test('the way back stands until the next workout begins, and later only while the plan is the same',()=>{
 // The step changed workout a and left b alone. A build-up that ended before it counts with the numbers it had.
 const before={templates:[template('a',[walk,line(1,2,8,10),line(2,2,12,15),stairs,stretch]),B],week:planOf().week,buildUp:null},back={changedOn:'2026-03-29',planRevision:4,plan:before},plan=planOf(),at=(more,sessions,begun=false)=>rules.canUndo({...known({step:step({back},plan),...more},sessions),planRevision:4,...more},begun),done=(day,own=plan.templates[0])=>({id:uuid(500),revision:1,data:model.completeSession(own,day,[])});
 a.equal(at({},history(plan,{to:'2026-03-28'})),true);a.equal(at({},[done(today)]),false);a.equal(at({},[],true),false);a.equal(at({planRevision:5},[]),false);
 const ended={from:'2026-01-05',stages:[{weeks:null,mainSets:5,rounds:null,climbs:null,note:''}]};a.deepEqual([before,{...before,templates:[A,template('b',[walk,line(3,2,8,12),line(4,2,15,15)])],buildUp:ended}].map(old=>step({back:{...back,plan:old}},old===before?plan:planOf({templates:[A,template('b',[walk,line(3,5,8,12),line(4,5,15,15)])]})).back.workouts),[['a'],['a']]);
 // One of the same day counts only when it was done by the new plan, and never when the step left that workout alone.
 a.equal(at({},[done('2026-03-29',B)]),true);a.equal(at({},[done('2026-03-30',B)]),false);
 a.equal(at({},[done('2026-03-29')]),false);a.equal(at({},[done('2026-03-29',template('a',[line(1,1,8,10)]))]),true);
});
test('a warm-up line gets longer by the week up to its cap, and a workout that was started never does',()=>{
 const grows=[{exerciseId:uuid(9),from:'2026-03-02',addS:15,everyWeeks:2,capS:100}],plan=planOf(),on=(day,own=A)=>grownTemplate(own,grows,day).lines[0].target;
 a.deepEqual([['2026-02-01'],['2026-03-02'],['2026-03-15'],['2026-03-16'],['2026-03-30'],['2026-04-13'],['2027-03-01']].map(([day])=>on(day).low),[60,60,60,75,90,100,100]);
 a.equal(on('2027-03-01',template('a',[{...walk,target:target(1,120,150)}])).low,120,'never shorter than the plan');a.equal(grownTemplate(template('a',[{...walk,section:'main'}]),grows,'2027-03-01').lines[0].target.low,60);a.equal(grownTemplate(A,[],today),A);
 const first=model.completeSession(model.plannedTemplate(plan,'2026-03-13',grows),'2026-03-13',[]),kept=JSON.stringify(first),next=model.startSession(model.plannedTemplate(plan,'2026-03-16',grows),'2026-03-16',null,[]),sessions=[{id:uuid(1),revision:1,data:first}];
 a.equal(rules.longerBy(next.items[0],next.date,sessions,grows),15);a.equal(rules.longerBy(next.items[1],next.date,sessions,grows),null);a.equal(rules.longerBy(next.items[0],next.date,[{...sessions[0],data:{...next,date:'2026-03-15'}}],grows),null);a.equal(JSON.stringify(first),kept);
 // Today passes on the workout as it shows it, so the time must not be added again at the start.
 const shown=model.plannedTemplate(plan,'2026-03-16',grows);a.deepEqual(model.templateOn(plan,shown,'2026-03-16',grows),shown);a.equal(shown.lines[0].target.low,75);
 // The longer time does not count as another plan.
 const grown=history(plan,{change:session=>({...session,items:model.completeSession(model.plannedTemplate(plan,session.date,grows),session.date,[]).items})});a.ok(rules.askNow(known({plan,step:step({grows})},grown),false));
});
test('pain is stored when it is said and only once, and a harder plan keeps what another device refused',()=>{
 const React=require('react'),ts=require('typescript'),{renderToStaticMarkup}=require('react-dom/server'),built='../.build/apps/web/src/modules/health/';
 const source=fs.readFileSync(path.join(__dirname,'../apps/web/src/modules/health/WorkoutHarder.tsx'),'utf8'),{outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}});
 const data={...known(),planRevision:3,grows:[]},sent=[],hurt=[],none=()=>null,client={write:async command=>{sent.push(command);return null;}};
 // The sheet stands open at one stage with these answers and refusals, and what its buttons do is kept.
 function open(stage,step,answers={}){
  const press={},create=(type,props,...children)=>{if(type==='button')press[children.join('')]=props.onClick;if(type===Sheet)press.leave=props.onClose;return React.createElement(type,props,...children);},Sheet=({children})=>children;let texts=0,lists=0;
  const useState=initial=>React.useState(initial===false?true:initial==='question'?stage:initial===''?++texts===3?answers.hurts??'':'':Array.isArray(initial)&&!initial.length?++lists===3?answers.here:[]:initial),loaded={exports:{}};
  const stubs={react:{...React,default:{...React,createElement:create},createElement:create,useState,useEffect:run=>{run();}},'./WellnessForms':{blocked:()=>false,ConfirmDelete:none,WriteNotice:none,useCheckedSave:({write})=>write},'./ExercisePicture':{ExercisePicture:none},'./WorkoutParts':{Choices:none},'./WorkoutSaving':{SaveChoice:none,SaveLine:none},'./use-reading':{useReading:none},'./WorkoutSheet':{Sheet}};
  new Function('require','module','exports',outputText)(name=>name.endsWith('.css')?{}:stubs[name]??require(built+name),loaded,loaded.exports);
  renderToStaticMarkup(React.createElement(loaded.exports.HarderPlan,{data:{...data,step},profileId:'one',client,write:{phase:'idle',notice:''},fresh:true,workouts:{hurt:(...x)=>hurt.push(x),hurtOn:none,past:none,unsaved:()=>[]}}));return press;
 }
 open('question',step(),{hurts:'yes'})['Go on']();a.deepEqual([sent,hurt],[[{command:'rest-workout-step',profileId:'one',why:'hurts',expected:1}],[['one',today]]]);
 open('hurts',step()).leave();a.equal(sent.length,1);
 // Both ways out of the sheet send what is stored by now, and beside it what was refused here.
 const now=step({refused:[uuid(24)]}),refused=[uuid(24),uuid(22)];open('choose',now,{here:[uuid(22)]})['Use this plan']();a.deepEqual([sent[1].command,sent[1].refused],['raise-workout-plan',refused]);
 open('choose',now,{here:[uuid(22)]}).leave();a.deepEqual(sent[2],{command:'save-workout-refused',profileId:'one',refused,expected:1});open('choose',now,{here:[]}).leave();a.equal(sent.length,3);
});
test('the workout for every day is never asked about, never changed and never counted, but pain in it is heard',()=>{
 const own=template('x',[line(4,5,10,10)]),plan=planOf({templates:[A,B,own]}),extras=[{templateId:'x',minutes:20,from:'2026-03-02',to:null}],usual=history(plan);
 const daily=change=>Array.from({length:28},(_,i)=>({id:uuid(500+i),revision:1,data:change(model.completeSession(own,addDays('2026-03-02',i),[],20))})),all=(change=x=>x,kept=usual)=>[...kept,...daily(change)].sort((x,y)=>x.data.date<y.data.date?-1:1);
 const ask=(...args)=>rules.askNow(known({plan,extras},all(...args)),false),alone=rules.askNow(known({},history(planOf())),false);a.ok(alone);a.deepEqual(ask(),alone);
 // Done every day, it stands neither for a planned day that was left out nor for the two workouts that have to be whole.
 const skip=['2026-03-04','2026-03-09','2026-03-13'];a.equal(ask(undefined,history(plan,{skip})),null);a.equal(rules.askNow(known({plan,extras},daily(x=>x)),false),null);
 // Neither "Hard" nor an early stop in it says something about the plan. Pain does.
 a.deepEqual(ask(session=>({...item(session,0,{ended:'stopped'}),effort:'hard'})),alone);
 a.equal(ask(session=>item(session,0,{discomfort:[{kind:'pain',place:'Knee',severity:'mild',lasted:'',resolved:'yes',action:'carried-on'}]})),null);
 // What is proposed is the same as without it, and it comes out of a harder plan as it went in.
 const setup=known({plan,extras}),changes=rules.changesFor(setup,['reps','sets']);a.deepEqual(changes,rules.changesFor(known(),['reps','sets']));a.ok(changes.length);
 a.deepEqual(rules.harderPlan(setup,changes,[]).templates.find(({id})=>id==='x'),own);
});
