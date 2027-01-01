import {looksLikeCardNumber} from '../../../../../packages/shared-core/bills';
import {istDate} from '../../../../../packages/shared-core/recurrence';
import {contentSize,decodeExpensesPage,decodeExpensesStamp,EXPENSE_LIMITS,expenseContent,expensesPath,EXPENSES_PATH,fitsId,holdsCardNumber,isMonth,monthId,SETTINGS_ID,settingsOf,START_LISTS,type ExpenseCategory,type ExpenseContent,type ExpenseLists,type ExpenseSettings,type ExpensesPage} from '../../../../../packages/shared-core/expenses';
import {noAnswer,ReadError} from '../../core/scoped-read';
import {onWake} from '../../core/settle-write';
import type {ExpensesPort} from '../../offline/expenses-copy';
import {createQueue} from '../../offline/expenses-queue';
import {added,finished,marked,refused,sameName,without,type CopiedItem,type Queue,type Queued} from '../../offline/expenses-waiting';
import {featureTransport,object,readData,type FeatureSession} from '../workspace/feature-read';
import {createResilientRead,createStore,type ResilientRead,type Store} from '../workspace/resilient-read';
import {applied,categoryName,entryNamed,expenseCount,expensesOf,isFilled,isMove,isVisible,mergedSettings,monthContent,monthOf,monthYear,newName,nextMonth,overlaid,sameExpense,shiftMonth,startingSettings,withNames,type Change,type Chosen,type Expense,type NewName,type Owned,type RowText} from './expenses-model';
// A row that is being typed, or that was left before it could be saved. base: the saved expense it started from,
// or null for a new one. left: the person went on, so what is missing is pointed out. asked: the question about a
// bill was answered. chosen: what a known place does not change.
export type Draft=Readonly<{id:string;month:string;base:Expense|null;text:RowText;chosen:Chosen;left:boolean;asked:boolean}>;
// stopped: nothing is sent until the next change or "Try again". Everything that waits is still here. kept: what waits
// is on the device, and goes out by itself once the server can be reached.
export type Saving=Readonly<{phase:'idle'|'waiting'|'sending'|'kept'}>|Readonly<{phase:'stopped';text:string}>;
// The expense was changed on another device while mine waited. there: what is saved now. Null when
// it is gone from its month and not in those around it either: deleted, or moved further away. unsure: mine was sent
// without an answer and may have been saved, and the month was changed elsewhere since.
export type Clash=Readonly<{id:string;mine:Expense|null;there:Expense|null;unsure?:true}>;
// entries: with what waits to be saved. locked: the month exists, but this release can't open it. partial: the month
// was never loaded here, so the entries are only those with a change that waits.
export type MonthView=Readonly<{entries:readonly Expense[];locked:boolean;partial:boolean}>;
// What is on this device. known: it has said what waits. changes: how many expenses wait to be sent. removed: those that
// wait to be deleted. empty: no month is known here. copiedAtMs: what is shown comes from the copy of that time.
export type OnDevice=Readonly<{known:boolean;changes:number;removed:readonly Expense[];empty:boolean;copiedAtMs:number|null}>;
export type ExpensesState=Readonly<{month:string;here:MonthView|null;before:MonthView|null;categories:readonly ExpenseCategory[];settingsLocked:boolean;
 // lists: with the names that wait to be saved, which newNames has. namesProblem: why they are not saved yet.
 lists:ExpenseLists;newNames:readonly NewName[];namesProblem:string|null;
 device:OnDevice|null;saving:Saving;waiting:ReadonlySet<string>;saved:ReadonlySet<string>;clashes:readonly Clash[];
 // One expense in two months, after a move that was interrupted or that met a change from another device.
 twins:readonly Readonly<{id:string;copies:readonly Expense[]}>[];
 // fresh: rows of this month without a saved expense. elsewhere: other months with unfinished rows.
 fresh:readonly string[];elsewhere:readonly Readonly<{month:string;rows:number}>[]}>;
export type Drafts=Readonly<{get:(id:string)=>Draft|null;subscribe:(id:string,listener:()=>void)=>()=>void;put:(draft:Draft)=>void;drop:(id:string)=>void}>;
// The id of the entry, or why there can't be one.
export type Named=Readonly<{id:string}>|Readonly<{problem:string}>;
export type SettingsResult='saved'|'same'|'changed'|'failed'|'invalid';
export type ExpensesClient=Readonly<{reading:ResilientRead<Readonly<{available:boolean}>>;
 // Reads again, or takes the copy on this device when there is no server to ask.
 load:()=>void;state:Store<ExpensesState>;drafts:Drafts;
 show:(month:string)=>void;
 // Goes on to the new month when one has begun, unless another month was chosen or a row is filled in.
 follow:(today:string)=>void;
 // Null once the changes wait to be saved, or what is wrong. Nothing was taken over then.
 commit:(changes:readonly Change[])=>string|null;retry:()=>void;
 resolve:(id:string,how:'mine'|'there')=>void;keepIn:(id:string,date:string)=>void;
 saveSettings:(opened:Owned,typed:Owned,insist:boolean)=>Promise<SettingsResult>;
 // Adds a name to a list and gives its id at once. It is saved by itself, and an expense never waits for that.
 name:(list:NewName['list'],typed:string,category?:string)=>Named;today:()=>string;
 // What the device may keep: this month, the one before and the categories.
 copy:()=>readonly CopiedItem[];dispose:()=>void}>;
// away: there is no server to send to now.
export type ExpensesDevice=Readonly<{port:ExpensesPort;away:()=>boolean}>;
// atMs: when the server last had it so.
type Stored=Readonly<{revision:number|null;entries:readonly Expense[]|null;atMs:number}>;
// changed: refused, because another device was first. unknown: it is not there, but it may have been or may still arrive.
type Written=number|'changed'|'unknown'|'refused'|'full'|'unreached'|'lost';
// Changes made within this time go out as one save.
const JOIN_MS=800,WRITE_TIMEOUT=20000,RETRY_MS=[3000,10000,30000] as const,MOST_TURNS=6;
// With the changes safe on the device it goes on trying. Another tab that has just made one sends it first.
const KEPT_RETRY_MS=60000,OTHER_TAB_MS=4000;
const none:ReadonlySet<string>=new Set();
export const newId=()=>crypto.randomUUID().replaceAll('-','').slice(0,10);
// One per session. Expenses live in this object, never in an address, and end with it. With a device, the changes that
// wait and a small copy are also kept there: see offline/expenses-copy.ts.
export function createExpenses(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch,clock:()=>number=Date.now,joinMs=JOIN_MS,device?:ExpensesDevice):ExpensesClient{
 const port=device?.port,away=()=>device?.away()??false;
 const current=()=>session.canAccess(instanceKey,'notes'),today=()=>istDate(clock());
 const read=featureTransport(session,instanceKey,'notes',path=>path.startsWith(EXPENSES_PATH+'?'),transport);
 const months=new Map<string,Stored>(),typing=new Map<string,Draft>(),watching=new Map<string,Set<()=>void>>();
 let settings:Readonly<{revision:number|null;owned:Owned|null;atMs:number|null}>={revision:null,owned:startingSettings,atMs:null};
 // What was added while entering and is not in the saved lists yet.
 let names:readonly NewName[]=[],namesProblem:string|null=null,naming=false,nameTries=0,nameTimer:ReturnType<typeof setTimeout>|undefined,over=false;
 // Those of them that the device has, by its last answer. It can refuse one, and then the name is only in memory.
 let namesKept:readonly NewName[]=[];
 let month=monthOf(today()),leaving:Queue=[],copiedAtMs:number|null=null,clashes:readonly Clash[]=[],saved=none,saving:Saving={phase:'idle'},busy=false,tries=0,timer:ReturnType<typeof setTimeout>|undefined,stopWaking=()=>{},held=false,thisMonth=month;
 // What this person made of each expense last.
 const own=new Map<string,Expense|null>();
 // The changes that a question is open about, by their expense. They wait until it is answered.
 const asked=new Map<string,ReadonlySet<string>>(),askedKeys=()=>new Set([...asked.values()].flatMap(keys=>[...keys]));
 // leaving: what another tab has sent or dropped. It is shown until the saved expenses are read again.
 const queue=createQueue(port,gone=>heard(gone)),live=():Queue=>{const held=askedKeys();return queue.list().filter(c=>!held.has(c.key));};

 // What a month that was not loaded is known to hold: the expenses as they were before the first change here.
 const guessed=(at:string,changes:Queue)=>changes.filter((c,i)=>changes.findIndex(x=>x.id===c.id)===i).flatMap(({was})=>was&&monthOf(was.date)===at?[was]:[]);
 const view=(at:string):MonthView|null=>{
  const stored=months.get(at),changes=[...leaving,...live()];
  if(!stored)return port?{entries:overlaid(guessed(at,changes),at,changes),locked:false,partial:true}:null;
  return {entries:stored.entries?overlaid(stored.entries,at,changes):[],locked:stored.entries===null,partial:false};
 };
 function onDevice():OnDevice|null{
  if(!port)return null;const last=new Map(live().map(c=>[c.id,c]));
  return {known:queue.known(),changes:new Set(queue.list().map(c=>c.id)).size,removed:[...last.values()].flatMap(({id,now})=>now===null?live().find(c=>c.id===id)!.was??[]:[]),empty:!months.size,copiedAtMs};
 }
 let listed:readonly [Owned|null,readonly NewName[],ExpenseLists]|null=null;
 // The same object as long as nothing in it changed.
 const listsNow=()=>{if(listed?.[0]!==settings.owned||listed[1]!==names)listed=[settings.owned,names,withNames((settings.owned??startingSettings).lists,names)];return listed[2];};
 function snapshot():ExpensesState{
  const copies=new Map<string,Expense[]>(),views=new Map([...months.keys()].map(at=>[at,view(at)!] as const));
  for(const {entries} of views.values())for(const e of entries)copies.set(e.id,[...(copies.get(e.id)??[]),e]);
  const here=view(month),before=view(shiftMonth(month,-1)),known=new Set(here?.entries.map(e=>e.id)),filled=[...typing.values()].filter(d=>isFilled(d)||d.base!==null),away=filled.filter(d=>d.month!==month);
  return {month,here,before:before?.partial?null:before,categories:(settings.owned??startingSettings).categories,settingsLocked:settings.owned===null,lists:listsNow(),newNames:names,namesProblem,device:onDevice(),saving,waiting:new Set(live().map(c=>c.id)),saved,clashes,
   twins:[...copies].flatMap(([id,found])=>found.length>1?[{id,copies:[...found].sort((a,b)=>a.date<b.date?-1:1)}]:[]),
   fresh:filled.filter(d=>d.month===month&&!known.has(d.id)).map(d=>d.id),elsewhere:[...new Set(away.map(d=>d.month))].sort().map(at=>({month:at,rows:away.filter(d=>d.month===at).length}))};
 }
 const state=createStore<ExpensesState>(snapshot());
 // Closing the tab or signing out would lose what waits in memory or is half filled in, so both ask first.
 const warn=(event:BeforeUnloadEvent)=>{if(current())event.preventDefault();};
 function hold(){
  const wanted=!queue.safe()&&queue.list().length>0||!port&&clashes.length>0||others(names,namesKept).length>0||[...typing.values()].some(d=>isFilled(d)||d.base!==null);
  if(wanted!==held&&typeof window!=='undefined'){held=wanted;window[wanted?'addEventListener':'removeEventListener']('beforeunload',warn);}
 }
 const publish=()=>{hold();state.set(snapshot());};

 // Exclusive start, inclusive end: the month before the last one is not part of the answer.
 async function fetchPage(after:string,until:string,signal:AbortSignal):Promise<ExpensesPage>{
  const found=decodeExpensesPage(await readData(read,EXPENSES_PATH+'?cursor='+after+'&until='+until,signal),after,until);
  if(!found||signal.aborted||!current())throw new ReadError('failed');
  return found;
 }
 // An answer that was on its way while something newer was saved is not taken.
 const takeMonth=(at:string,revision:number|null,content:ExpenseContent|null,atMs=clock())=>{
  const old=months.get(at);if(old&&(old.revision??0)>=(revision??0)&&old.entries){if(old.revision===revision&&atMs>old.atMs)months.set(at,{...old,atMs});return;}
  months.set(at,{revision,atMs,entries:revision===null?[]:content&&'month' in content?expensesOf(content):null});
 };
 async function fetchMonths(first:string,last:string,signal:AbortSignal):Promise<boolean>{
  const page=await fetchPage(monthId(shiftMonth(first,-1)),monthId(last),signal);if(!page.available)return false;
  for(let at=first;at<=last;at=shiftMonth(at,1)){const item=page.items.find(({id})=>id===monthId(at));takeMonth(at,item?.revision??null,item?.content??null);}
  return true;
 }
 const ownedOf=(content:ExpenseSettings):Owned=>({categories:content.categories,lists:content.v===2?content.lists:START_LISTS});
 const takeSettings=(revision:number|null,content:ExpenseContent|null,atMs=clock())=>{
  if(settings.revision!==null&&settings.owned&&settings.revision>=(revision??0)){if(settings.revision===revision)settings={...settings,atMs};return;}
  settings={revision,atMs,owned:revision===null?startingSettings:content&&'categories' in content?ownedOf(content):null};
 };
 async function fetchSettings(signal:AbortSignal):Promise<void>{
  const page=await fetchPage('fffffffe-0000-4000-8000-000000000000',SETTINGS_ID,signal);if(!page.available)return;
  const item=page.items[0];takeSettings(item?.revision??null,item?.content??null);
 }
 const reading=createResilientRead<Readonly<{available:boolean}>>(async signal=>{
  const wanted=month,gone=leaving,[available]=await Promise.all([fetchMonths(shiftMonth(wanted,-1),wanted,signal),fetchSettings(signal)]);
  leaving=leaving.filter(c=>!gone.includes(c));copiedAtMs=null;publish();if(available){queue.keep(copy());void sendNames();}return {available};
 },current);
 // What was not read here is named without content, so that what another tab has kept of it stays.
 function copy():readonly CopiedItem[]{
  const unread=(id:string):CopiedItem=>({id,revision:0,atMs:0,content:null});
  const last=monthOf(today()),kept=[shiftMonth(last,-1),last].filter(isMonth).map(at=>{const id=monthId(at),stored=months.get(at);return stored?{id,revision:stored.revision??0,atMs:stored.atMs,content:stored.entries&&monthContent(at,stored.entries)}:unread(id);});
  return [...kept,settings.atMs===null?unread(SETTINGS_ID):{id:SETTINGS_ID,revision:settings.revision??0,atMs:settings.atMs,content:settings.owned&&settingsOf(settings.owned.categories,settings.owned.lists)}];
 }
 // Without a server to ask, what this device has is all there is.
 async function takeCopy(){
  const gone=leaving,found=await port!.copy().catch(()=>null);
  for(const {id,revision,content,atMs} of found?.items??[]){const saved=revision||null;if(!content)continue;if('month' in content)takeMonth(content.month,saved,content,atMs);else if(id===SETTINGS_ID)takeSettings(saved,content,atMs);}
  leaving=leaving.filter(c=>!gone.includes(c));
  if(found)copiedAtMs=months.get(monthOf(today()))?.atMs??found.atMs;
  publish();if(months.size)reading.accept({available:true});
 }
 const load=()=>{if(away())void takeCopy();else reading.load();};

 async function request(target:string,method:string,headers:Readonly<Record<string,string>>,body:unknown,onSend:()=>void):Promise<Response>{
  const signal=AbortSignal.timeout(WRITE_TIMEOUT);
  if(!await session.verifyFeature(instanceKey,'notes',signal)||signal.aborted)throw new ReadError('ended');
  const csrf=session.csrfFor(instanceKey);if(!csrf)throw new ReadError('ended');
  onSend();
  const r=await transport(target,{method,headers:{...headers,'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'same-origin',cache:'no-store',redirect:'error',signal});
  if(r.status===401||r.status===403)session.invalidate(instanceKey);
  return r;
 }
 const data=async(r:Response):Promise<unknown>=>{const x:unknown=await r.json();if(!r.ok||!object(x)||x.ok!==true||!Object.hasOwn(x,'data'))throw new ReadError('failed');return x.data;};
 // The new revision, or why there is none. Each write names the revision it replaces, so one that arrives late can
 // never overwrite a newer one, and a change whose answer was lost can safely be worked out and sent again.
 let line:Promise<unknown>=Promise.resolve();
 const write=(...args:Parameters<typeof send>):Promise<Written>=>{const next=line.then(()=>send(...args));line=next;return next;};
 async function send(id:string,expected:number|null,content:ExpenseContent,key:string=crypto.randomUUID()):Promise<Written>{
  const next=(expected??0)+1;let gone=false;
  const stamped=(x:unknown)=>{const stamp=decodeExpensesStamp(x);if(stamp?.id!==id||stamp.revision!==next)throw new ReadError('failed');return next;};
  try{
   const headers={'Idempotency-Key':key,...(expected===null?{}:{'If-Match':'"'+expected+'"'})};
   const r=await request(expected===null?EXPENSES_PATH:expensesPath(id),expected===null?'POST':'PATCH',headers,expected===null?{id,content}:{content},()=>{gone=true;});
   if(r.status===412)return 'changed';if(r.status===409)return 'full';if(r.status>=400&&r.status<500)return 'refused';
   return stamped(await data(r));
  }catch(error){if(!gone)return noAnswer(error)?'unreached':'refused';}
  try{
   const found=await data(await request(expensesPath('reconcile'),'POST',{'Idempotency-Key':key},{id},()=>{}));
   if(!object(found)||!Object.hasOwn(found,'saved'))return 'lost';
   return found.saved===null?'unknown':stamped(found.saved);
  }catch{return 'lost';}
 }

 const WHY:Readonly<Record<Exclude<Written,number>,string>>={refused:'The server did not take the last change.',full:'There is no room left for another month.',unreached:'The server could not be reached, so your last changes are not saved yet.',lost:'No answer came back, so your last changes may not be saved yet.',unknown:'No answer came back, so your last changes may not be saved yet.',changed:'Your expenses keep changing on another device, so the last changes are not saved yet.'};
 const stillTrying=(reason:Exclude<Written,number>)=>reason!=='refused'&&reason!=='full';
 let why:Readonly<{reason:Exclude<Written,number>;text:string}>={reason:'unreached',text:''};
 // What is said while nothing is sent. On the device the changes are safe, so most reasons need no words.
 function resting(){
  const {reason,text}=why,held=port&&!queue.failing();
  saving=held&&stillTrying(reason)?{phase:'kept'}:{phase:'stopped',text:text+(held?' They are kept on this device.':port?' This device could not keep them either, so leave this page open.':' They are kept here while the page is open.')};
  publish();
 }
 function stop(reason:Exclude<Written,number>,text=WHY[reason]){
  why={reason,text};resting();clearTimeout(timer);stopWaking();
  if(!stillTrying(reason))return;
  const again=RETRY_MS[tries++]??(port?KEPT_RETRY_MS:undefined);if(again!==undefined)timer=setTimeout(resume,again);
  stopWaking=onWake(()=>{tries=0;resume();});
 }
 function resume(){clearTimeout(timer);stopWaking();stopWaking=()=>{};if(live().length&&current()&&!busy){if(away())return stop('unreached');saving={phase:'waiting'};void flush();}}
 // Sends what waits after a moment, so that changes that follow each other go out as one save.
 function soon(ms=joinMs){
  if(busy)return;
  if(saving.phase==='stopped'||saving.phase==='kept'){clearTimeout(timer);stopWaking();}
  if(!live().length){clearTimeout(timer);saving={phase:'idle'};}
  else if(away())stop('unreached');
  else if(saving.phase!=='waiting'){clearTimeout(timer);saving={phase:'waiting'};timer=setTimeout(()=>void flush(),ms);}
 }
 let met=false;
 // The list on the device may be another one now.
 function heard(gone:Queue){
  const there=new Set(queue.list().map(c=>c.key)),first=!met&&queue.known();met||=first;
  // Another tab has settled the question.
  if(port)for(const [id,keys] of asked)if(![...keys].some(key=>there.has(key))){asked.delete(id);clashes=clashes.filter(c=>c.id!==id);}
  if(gone.length&&months.size){
   leaving=[...leaving,...gone];
   // Only the month on screen and the one before it are read again. The others are read when they are needed.
   const shown=[month,shiftMonth(month,-1)];for(const {was,now} of gone)for(const e of [was,now])if(e&&!shown.includes(monthOf(e.date)))months.delete(monthOf(e.date));
   load();
  }
  if(!current())return;
  if(!busy&&(saving.phase==='kept'||saving.phase==='stopped')&&live().length)resting();
  else if(saving.phase==='idle'||!live().length)soon(first?joinMs:OTHER_TAB_MS);
  publish();
 }
 // All changes of one expense that can't be applied become one question: mine, or what is there now.
 // Those in the batch can be, so they stay and are saved.
 function ask(id:string,there:Expense|null,batch:Queue,unsure:boolean){
  const mine=live().filter(c=>c.id===id).at(-1)!.now,keys=new Set(live().filter(c=>c.id===id&&!batch.includes(c)).map(c=>c.key));
  // Both say the same, so there is nothing to ask.
  if(sameExpense(mine,there)){void queue.make(without(keys));return;}
  asked.set(id,new Set([...asked.get(id)??[],...keys]));
  clashes=[...clashes.filter(c=>c.id!==id),{id,mine,there,...(unsure?{unsure}:{})}];
 }
 // The next month to save. An expense that waits for a month that was skipped keeps its later changes waiting too.
 function nextToSave(skipped:ReadonlyMap<string,unknown>):string|null{
  const behind=new Set<string>();
  for(const change of live()){const at=nextMonth(change);if(skipped.has(at))behind.add(change.id);else if(!behind.has(change.id))return at;}
  return null;
 }
 // Before a question, the month is read again: another tab may have saved it, and this one not have read it since. An
 // expense that is gone from it may have been moved. Only the months next to it and the current one are read for that,
 // because looking through all of them would take a request for each.
 async function lookAround(at:string):Promise<void>{
  const near=new Set([at,shiftMonth(at,-1),shiftMonth(at,1),monthOf(today())].filter(isMonth)),signal=AbortSignal.timeout(WRITE_TIMEOUT);
  await Promise.all([...near].map(m=>fetchMonths(m,m,signal)));
 }
 // One month at a time and one save at a time, with everything that waits for that month.
 async function flush(){
  if(busy)return;if(away())return stop('unreached');
  busy=true;clearTimeout(timer);
  // Months that can't be saved now, and why. The others go on. looked: the month that was just read for a question.
  const skipped=new Map<string,Readonly<{reason:Exclude<Written,number>;text:string}>>();let looked:string|null=null;
  const skip=(at:string,reason:Exclude<Written,number>,text=WHY[reason])=>{skipped.set(at,{reason,text});};
  try{
   for(let turns=0;live().length&&current();){
    const at=nextToSave(skipped);
    if(at===null){const why=[...skipped.values()];stop(why.find(w=>w.reason==='unreached')?.reason??why[0]!.reason,[...new Set(why.map(w=>w.text))].join(' '));return;}
    if(!months.has(at)){try{if(!await fetchMonths(at,at,AbortSignal.timeout(WRITE_TIMEOUT))){stop('refused');return;}}catch{skip(at,'unreached');continue;}}
    const stored=months.get(at)!;
    if(!stored.entries){skip(at,'refused',monthYear(at)+' can’t be opened here, so nothing in it was changed.');continue;}
    let entries:readonly Expense[]=stored.entries,look=false;const over=stored.revision??0,batch:Queued[]=[],blocked=new Set<string>();
    for(const change of live()){
     // The changes of one expense keep their order, also across months.
     if(nextMonth(change)!==at)blocked.add(change.id);
     if(blocked.has(change.id)||!live().includes(change))continue;
     // An earlier try may have arrived, and the month was saved again since. What is missing may have been taken out there.
     const next=applied(entries,at,change),unsure=change.tried!==null&&over>change.tried.base+1;
     if(next&&(next===entries||!unsure)){entries=next;batch.push(change);continue;}
     // The old month of a move: the expense is in both now, and the page asks which one to keep.
     if(!change.now&&live().every(c=>c.id!==change.id||c===change)&&elsewhere(change))void queue.make(without(new Set([change.key])));
     else{
      if(looked!==at){look=true;break;}
      ask(change.id,entries.find(e=>e.id===change.id)??elsewhere(change),batch,unsure);
     }
    }
    // Then this month is worked out again from the start.
    if(look){try{await lookAround(at);looked=at;}catch{skip(at,'unreached');}continue;}
    const waits=new Set(live()),ready=batch.filter(c=>waits.has(c)),keys=new Set(ready.map(c=>c.key));
    const done=()=>{saved=new Set([...saved,...ready.map(c=>c.id)]);return finished(ready);};
    // A try over this very revision may still arrive. Saving the month once more, as it is, keeps it out.
    if(entries===stored.entries&&!ready.some(c=>c.tried&&c.tried.base>=over)){void queue.make(done());publish();continue;}
    const content=expenseContent(monthContent(at,entries));
    if(!content){skip(at,'full',monthYear(at)+' is full, so the last changes are not saved.');continue;}
    const key=crypto.randomUUID();saving={phase:'sending'};const noted=queue.make(marked(keys,{key,base:over}));publish();await noted;looked=null;
    if(!current())return;
    // Another tab has sent some of it meanwhile.
    const left=new Set(queue.list().map(c=>c.key));if([...keys].some(k=>!left.has(k)))continue;
    const result=await write(monthId(at),stored.revision,content,key);
    if(typeof result==='number'){months.set(at,{revision:result,entries,atMs:clock()});void queue.make(done(),copy());tries=turns=0;if(!current())return;publish();continue;}
    if(result!=='lost'&&result!=='unknown')void queue.make(refused(key));
    if(!current())return;
    if((result==='changed'||result==='unknown')&&++turns<MOST_TURNS){try{await fetchMonths(at,at,AbortSignal.timeout(WRITE_TIMEOUT));}catch{stop('unreached');return;}}
    else{stop(result);return;}
   }
   saving={phase:'idle'};publish();
  }finally{busy=false;}
 }
 const elsewhere=(change:Change)=>[...months].flatMap(([at,{entries}])=>at===nextMonth(change)?[]:entries??[]).find(e=>e.id===change.id)??null;
 // A change can start from what the expense was before this person changed it again, as Undo of an addition does.
 // It then starts from that later version. One from another device is never taken over like this.
 function onLatest(changes:readonly Change[]):readonly Change[]{
  const shown=[...months.keys()].flatMap(at=>view(at)!.entries);
  return changes.map(change=>{
   const {id,was}=change;if(!was||shown.some(e=>sameExpense(e,was)))return change;
   const waits=live().filter(c=>c.id===id).at(-1)?.now,now=waits??shown.find(e=>e.id===id)??null;
   return waits||own.has(id)&&sameExpense(own.get(id)!,now)?{...change,was:now}:change;
  });
 }
 const queued=(changes:readonly Change[]):Queue=>changes.map(({id,was,now})=>({id,was,now,key:crypto.randomUUID(),tried:null}));
 function enqueue(changes:readonly Change[]){void queue.make(added(queued(changes),askedKeys()));soon();publish();}
 const drafts:Drafts=Object.freeze({
  get:(id:string)=>typing.get(id)??null,
  subscribe:(id:string,listener:()=>void)=>{const all=watching.get(id)??new Set();watching.set(id,all.add(listener));return()=>{all.delete(listener);if(!all.size)watching.delete(id);};},
  // The page is drawn again only when a row begins or ends, so that typing draws one row.
  put(draft:Draft){const old=typing.get(draft.id);typing.set(draft.id,draft);if(!old||old.left!==draft.left||isFilled(old)!==isFilled(draft)||old.text.payer!==draft.text.payer)publish();watching.get(draft.id)?.forEach(seen=>seen());},
  drop(id:string){if(!typing.delete(id))return;publish();watching.get(id)?.forEach(seen=>seen());}
 });
 // The names go into the lists as they are on the server by now, whatever another device has done to them. Nothing else
 // waits for this, and it is tried again until it is done.
 async function sendNames():Promise<void>{
  if(naming||over||!names.length||away()||!current())return;
  naming=true;clearTimeout(nameTimer);let problem:string|null='They will be tried again.';
  try{
   for(let turn=0;turn<MOST_TURNS&&names.length&&current()&&!over;turn++){
    if(settings.atMs===null||turn)await fetchSettings(AbortSignal.timeout(WRITE_TIMEOUT));
    const going=names,owned=settings.owned;if(settings.atMs===null)break;
    if(!owned){problem='Your lists can’t be opened with this version of the app.';break;}
    const lists=withNames(owned.lists,going),content=expenseContent(settingsOf(owned.categories,lists));
    if(!content||!('categories' in content)){problem='There is no room left in that list. Rename an entry in Your lists that you no longer need.';break;}
    const result=JSON.stringify(lists)===JSON.stringify(owned.lists)?settings.revision:await write(SETTINGS_ID,settings.revision,content);
    if(typeof result==='number'||result===null){if(result!==settings.revision){settings={revision:result,owned:ownedOf(content),atMs:clock()};queue.keep(copy());}nameTries=0;await forget(going);continue;}
    if(result!=='changed'&&result!=='unknown'){if(result==='refused')problem='The server did not take them.';break;}
   }
  }catch{/* tried again below */}
  naming=false;namesProblem=names.length?problem:null;publish();
  if(names.length&&!over)nameTimer=setTimeout(()=>void sendNames(),RETRY_MS[nameTries++]??KEPT_RETRY_MS);
 }
 const others=(from:readonly NewName[],gone:readonly NewName[])=>from.filter(n=>!gone.some(g=>sameName(g,n)));
 async function forget(gone:readonly NewName[]){names=others(names,gone);publish();await keepNames([],gone);}
 // What the device says waits after this, or null when it could not do it.
 async function keepNames(add:readonly NewName[],drop:readonly NewName[]){
  const there=await port?.names(add,drop).catch(()=>undefined);if(there!==undefined)namesKept=there??[];
  hold();return there??null;
 }
 // What an earlier page or another tab has added. What the device could not take stays in memory.
 async function lookForNames(){const there=await keepNames(names,[]);if(over||!there?.length)return;const more=others(there,names);if(more.length){names=[...names,...more];publish();}void sendNames();}
 void queue.look();void lookForNames();
 return Object.freeze({reading,load,copy,dispose(){over=true;clearTimeout(nameTimer);queue.dispose();clearTimeout(timer);stopWaking();},state:Object.freeze({getSnapshot:state.getSnapshot,subscribe:state.subscribe}),drafts,today,
  show(next:string){if(next===month)return;month=next;saved=none;publish();load();},
  follow(day:string){
   const now=monthOf(day),last=thisMonth;if(now===last)return;
   if(month===last&&[...typing.values()].some(d=>isFilled(d)||d.base!==null))return;
   thisMonth=now;if(month===last)this.show(now);
  },
  commit(wanted:readonly Change[]){
   if(!current())return 'This session has ended.';
   const changes=onLatest(wanted),later=[...live(),...changes],touched=new Set(changes.flatMap(c=>[c.was,c.now]).flatMap(e=>e?[monthOf(e.date)]:[]));
   for(const at of touched){
    const stored=months.get(at);if(!stored)continue;
    if(!stored.entries)return monthYear(at)+' can’t be opened here, so nothing in it can be changed.';
    const entries=overlaid(stored.entries,at,later),content=monthContent(at,entries);
    if(contentSize(content)>EXPENSE_LIMITS.contentBytes)return 'There is no room for this in '+monthYear(at)+', which has '+expenseCount(entries.length)+'. Shorten some notes, or delete some.';
    if(!expenseContent(content))return 'That can’t be saved. Check the row and try again.';
   }
   for(const {id,now} of changes)own.set(id,now);
   enqueue(changes);return null;
  },
  retry(){tries=0;resume();void sendNames();},
  resolve(id:string,how:'mine'|'there'){
   const clash=clashes.find(c=>c.id===id);if(!clash)return;
   const there=[...months.keys()].flatMap(at=>view(at)!.entries).find(e=>e.id===id)??null,keys=asked.get(id)??none;
   asked.delete(id);clashes=clashes.filter(c=>c!==clash);
   const again=how==='mine'?queued([{id,was:there,now:clash.mine}]):[],held=askedKeys();
   void queue.make(list=>added(again,held)(without(keys)(list)));soon();publish();
  },
  keepIn(id:string,date:string){enqueue([...months.keys()].flatMap(at=>view(at)!.entries).filter(e=>e.id===id&&monthOf(e.date)!==monthOf(date)).map(was=>({id,was,now:null})));},
  name(list:NewName['list'],typed:string,category=''):Named{
   const lists=listsNow(),name=newName(lists,list,typed,category),there=entryNamed(list==='whats'?lists.whats.filter(w=>w.category===category):lists[list],typed);
   if(there&&!there.hidden)return {id:there.id};
   if(!isVisible(name.name))return {problem:'Type a name.'};
   if(looksLikeCardNumber(name.name))return {problem:'That looks like a card or account number. Please leave it out.'};
   if(!settings.owned)return {problem:'Your lists can’t be opened here, so nothing can be added to them.'};
   const added=there?{...name,id:there.id}:name;
   if(!expenseContent(settingsOf(settings.owned.categories,withNames(lists,[added]))))return {problem:'That list is full, or the name is too long.'};
   names=[...others(names,[added]),added];publish();void keepNames([added],[]);void sendNames();
   return {id:added.id};
  },
  async saveSettings(opened:Owned,typed:Owned,insist:boolean):Promise<SettingsResult>{
   for(let turn=0;turn<MOST_TURNS&&current();turn++){
    if(!settings.owned)return 'failed';
    const merged=mergedSettings(settings.owned,opened,typed,insist);if(!merged)return 'changed';
    const content=expenseContent(settingsOf(merged.categories,merged.lists));if(!content||!fitsId(SETTINGS_ID,content)||holdsCardNumber(content)||!('categories' in content))return 'invalid';
    if(JSON.stringify(ownedOf(content))===JSON.stringify(settings.owned))return turn?'saved':'same';
    const result=await write(SETTINGS_ID,settings.revision,content);
    if(typeof result==='number'){settings={revision:result,owned:ownedOf(content),atMs:clock()};queue.keep(copy());publish();return 'saved';}
    if(result!=='changed'&&result!=='unknown')return 'failed';
    try{await fetchSettings(AbortSignal.timeout(WRITE_TIMEOUT));publish();}catch{return 'failed';}
   }
   return 'failed';
  }
 });
}
export const describe=(e:Expense,categories:readonly ExpenseCategory[])=>[e.what,e.place].filter(Boolean).join(', ')||e.note||categoryName(categories,e.category);
