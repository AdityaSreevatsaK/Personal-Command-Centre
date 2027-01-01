import {istDate} from '../../../../../packages/shared-core/recurrence';
import {contentSize,decodeExpensesPage,decodeExpensesStamp,EXPENSE_LIMITS,expenseContent,expensesPath,EXPENSES_PATH,fitsId,holdsCardNumber,isMonth,monthId,SETTINGS_ID,type ExpenseCategory,type ExpenseContent,type ExpensesPage} from '../../../../../packages/shared-core/expenses';
import {noAnswer,ReadError} from '../../core/scoped-read';
import {onWake} from '../../core/settle-write';
import {featureTransport,object,readData,type FeatureSession} from '../workspace/feature-read';
import {createResilientRead,createStore,type ResilientRead,type Store} from '../workspace/resilient-read';
import {applied,categoryName,expenseCount,expensesOf,isFilled,isMove,mergedCategories,monthContent,monthOf,monthYear,nextMonth,overlaid,sameExpense,shiftMonth,startingCategories,type Change,type Chosen,type Expense,type RowText} from './expenses-model';
// A row that is being typed, or that was left before it could be saved. base: the saved expense it started from,
// or null for a new one. left: the person went on, so what is missing is pointed out. asked: the question about a
// bill was answered. chosen: what a known place does not change.
export type Draft=Readonly<{id:string;month:string;base:Expense|null;text:RowText;chosen:Chosen;left:boolean;asked:boolean}>;
// stopped: nothing is sent until the next change or "Try again". Everything that waits is still here.
export type Saving=Readonly<{phase:'idle'|'waiting'|'sending'}>|Readonly<{phase:'stopped';text:string}>;
// The expense was changed on another device while mine waited. there: what is saved now. Null when
// it is gone from its month and not in those around it either: deleted, or moved further away.
export type Clash=Readonly<{id:string;mine:Expense|null;there:Expense|null}>;
// entries: with what waits to be saved. locked: the month exists, but this release can't open it.
export type MonthView=Readonly<{entries:readonly Expense[];locked:boolean}>;
export type ExpensesState=Readonly<{month:string;here:MonthView|null;before:MonthView|null;categories:readonly ExpenseCategory[];settingsLocked:boolean;
 saving:Saving;waiting:ReadonlySet<string>;saved:ReadonlySet<string>;clashes:readonly Clash[];
 // One expense in two months, after a move that was interrupted or that met a change from another device.
 twins:readonly Readonly<{id:string;copies:readonly Expense[]}>[];
 // fresh: rows of this month without a saved expense. elsewhere: other months with unfinished rows.
 fresh:readonly string[];elsewhere:readonly Readonly<{month:string;rows:number}>[]}>;
export type Drafts=Readonly<{get:(id:string)=>Draft|null;subscribe:(id:string,listener:()=>void)=>()=>void;put:(draft:Draft)=>void;drop:(id:string)=>void}>;
export type SettingsResult='saved'|'same'|'changed'|'failed'|'invalid';
export type ExpensesClient=Readonly<{reading:ResilientRead<Readonly<{available:boolean}>>;state:Store<ExpensesState>;drafts:Drafts;
 show:(month:string)=>void;
 // Goes on to the new month when one has begun, unless another month was chosen or a row is filled in.
 follow:(today:string)=>void;
 // Null once the changes wait to be saved, or what is wrong. Nothing was taken over then.
 commit:(changes:readonly Change[])=>string|null;retry:()=>void;
 resolve:(id:string,how:'mine'|'there')=>void;keepIn:(id:string,date:string)=>void;
 saveCategories:(opened:readonly ExpenseCategory[],typed:readonly ExpenseCategory[],insist:boolean)=>Promise<SettingsResult>;today:()=>string}>;
type Stored=Readonly<{revision:number|null;entries:readonly Expense[]|null}>;
type Written=number|'changed'|'refused'|'full'|'unreached'|'lost';
// Changes made within this time go out as one save.
const JOIN_MS=800,WRITE_TIMEOUT=20000,RETRY_MS=[3000,10000,30000] as const,MOST_TURNS=6;
const none:ReadonlySet<string>=new Set();
export const newId=()=>crypto.randomUUID().replaceAll('-','').slice(0,10);
// One per session. Expenses live only in this object, never in browser storage or an address, and end with it.
export function createExpenses(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch,clock:()=>number=Date.now,joinMs=JOIN_MS):ExpensesClient{
 const current=()=>session.canAccess(instanceKey,'notes'),today=()=>istDate(clock());
 const read=featureTransport(session,instanceKey,'notes',path=>path.startsWith(EXPENSES_PATH+'?'),transport);
 const months=new Map<string,Stored>(),typing=new Map<string,Draft>(),watching=new Map<string,Set<()=>void>>();
 let settings:Readonly<{revision:number|null;categories:readonly ExpenseCategory[]|null}>={revision:null,categories:startingCategories};
 let month=monthOf(today()),queue:readonly Change[]=[],clashes:readonly Clash[]=[],saved=none,saving:Saving={phase:'idle'},busy=false,tries=0,timer:ReturnType<typeof setTimeout>|undefined,stopWaking=()=>{},held=false,thisMonth=month;
 // What this person made of each expense last.
 const own=new Map<string,Expense|null>();
 // Sent at least once, so the server may have them. A later change is then kept apart and never joined to them.
 const sent=new WeakSet<Change>();

 const view=(at:string):MonthView|null=>{const stored=months.get(at);return stored?{entries:stored.entries?overlaid(stored.entries,at,queue):[],locked:stored.entries===null}:null;};
 function snapshot():ExpensesState{
  const copies=new Map<string,Expense[]>(),views=new Map([...months.keys()].map(at=>[at,view(at)!] as const));
  for(const {entries} of views.values())for(const e of entries)copies.set(e.id,[...(copies.get(e.id)??[]),e]);
  const here=views.get(month)??null,known=new Set(here?.entries.map(e=>e.id)),filled=[...typing.values()].filter(d=>isFilled(d.text)||d.base!==null),away=filled.filter(d=>d.month!==month);
  return {month,here,before:views.get(shiftMonth(month,-1))??null,categories:settings.categories??startingCategories,settingsLocked:settings.categories===null,saving,waiting:new Set(queue.map(c=>c.id)),saved,clashes,
   twins:[...copies].flatMap(([id,found])=>found.length>1?[{id,copies:[...found].sort((a,b)=>a.date<b.date?-1:1)}]:[]),
   fresh:filled.filter(d=>d.month===month&&!known.has(d.id)).map(d=>d.id),elsewhere:[...new Set(away.map(d=>d.month))].sort().map(at=>({month:at,rows:away.filter(d=>d.month===at).length}))};
 }
 const state=createStore<ExpensesState>(snapshot());
 // Closing the tab or signing out would lose what waits or is half filled in, so both ask first.
 const warn=(event:BeforeUnloadEvent)=>{if(current())event.preventDefault();};
 function hold(){
  const wanted=queue.length>0||clashes.length>0||[...typing.values()].some(d=>isFilled(d.text)||d.base!==null);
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
 const takeMonth=(at:string,revision:number|null,content:ExpenseContent|null)=>{
  const old=months.get(at);if(old&&(old.revision??0)>=(revision??0)&&old.entries)return;
  months.set(at,{revision,entries:revision===null?[]:content&&'month' in content?expensesOf(content):null});
 };
 async function fetchMonths(first:string,last:string,signal:AbortSignal):Promise<boolean>{
  const page=await fetchPage(monthId(shiftMonth(first,-1)),monthId(last),signal);if(!page.available)return false;
  for(let at=first;at<=last;at=shiftMonth(at,1)){const item=page.items.find(({id})=>id===monthId(at));takeMonth(at,item?.revision??null,item?.content??null);}
  return true;
 }
 async function fetchSettings(signal:AbortSignal):Promise<void>{
  const page=await fetchPage('fffffffe-0000-4000-8000-000000000000',SETTINGS_ID,signal);if(!page.available)return;
  const item=page.items[0];if(settings.revision!==null&&settings.categories&&settings.revision>=(item?.revision??0))return;
  settings={revision:item?.revision??null,categories:!item?startingCategories:item.content&&'categories' in item.content?item.content.categories:null};
 }
 const reading=createResilientRead<Readonly<{available:boolean}>>(async signal=>{
  const wanted=month,[available]=await Promise.all([fetchMonths(shiftMonth(wanted,-1),wanted,signal),fetchSettings(signal)]);
  publish();return {available};
 },current);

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
 async function send(id:string,expected:number|null,content:ExpenseContent):Promise<Written>{
  const key=crypto.randomUUID(),next=(expected??0)+1;let gone=false;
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
   return found.saved===null?'changed':stamped(found.saved);
  }catch{return 'lost';}
 }

 const WHY:Readonly<Record<Exclude<Written,number>,string>>={refused:'The server did not take the last change.',full:'There is no room left for another month.',unreached:'The server could not be reached, so your last changes are not saved yet.',lost:'No answer came back, so your last changes may not be saved yet.',changed:'Your expenses keep changing on another device, so the last changes are not saved yet.'};
 function stop(reason:Exclude<Written,number>,text=WHY[reason]){
  saving={phase:'stopped',text:text+' They are kept here while the page is open.'};publish();
  if(reason==='refused'||reason==='full')return;
  const again=RETRY_MS[tries++];if(again!==undefined)timer=setTimeout(resume,again);
  stopWaking=onWake(resume);
 }
 function resume(){clearTimeout(timer);stopWaking();stopWaking=()=>{};if(queue.length&&current()&&!busy){saving={phase:'waiting'};void flush();}}
 // All changes of one expense that can't be applied become one question: mine, or what is there now.
 // Those in the batch can be, so they stay and are saved.
 function ask(id:string,there:Expense|null,batch:readonly Change[]){
  const mine=queue.filter(c=>c.id===id).at(-1)!.now;queue=queue.filter(c=>c.id!==id||batch.includes(c));
  clashes=[...clashes.filter(c=>c.id!==id),{id,mine,there}];
 }
 // What these changes did is saved. A move still has to leave its old month.
 function finish(done:readonly Change[]){
  queue=queue.flatMap(c=>!done.includes(c)?[c]:isMove(c)?[{id:c.id,was:c.was,now:null}]:[]);
  saved=new Set([...saved,...done.map(c=>c.id)]);
 }
 // The next month to save. An expense that waits for a month that was skipped keeps its later changes waiting too.
 function nextToSave(skipped:ReadonlyMap<string,unknown>):string|null{
  const behind=new Set<string>();
  for(const change of queue){const at=nextMonth(change);if(skipped.has(at))behind.add(change.id);else if(!behind.has(change.id))return at;}
  return null;
 }
 // An expense that is gone from its month may have been moved. Only the months next to it and the current one are
 // read, because looking through all of them would take a request for each.
 async function lookAround(at:string):Promise<void>{
  const near=new Set([shiftMonth(at,-1),shiftMonth(at,1),monthOf(today())].filter(m=>m!==at&&isMonth(m))),signal=AbortSignal.timeout(WRITE_TIMEOUT);
  await Promise.all([...near].map(m=>fetchMonths(m,m,signal)));
 }
 // One month at a time and one save at a time, with everything that waits for that month.
 async function flush(){
  if(busy)return;busy=true;clearTimeout(timer);
  // Months that can't be saved now, and why. The others go on.
  const skipped=new Map<string,Readonly<{reason:Exclude<Written,number>;text:string}>>(),looked=new Set<string>();
  const skip=(at:string,reason:Exclude<Written,number>,text=WHY[reason])=>{skipped.set(at,{reason,text});};
  try{
   for(let turns=0;queue.length&&current();){
    const at=nextToSave(skipped);
    if(at===null){const why=[...skipped.values()];stop(why.find(w=>w.reason==='unreached')?.reason??why[0]!.reason,[...new Set(why.map(w=>w.text))].join(' '));return;}
    if(!months.has(at)){try{if(!await fetchMonths(at,at,AbortSignal.timeout(WRITE_TIMEOUT))){stop('refused');return;}}catch{skip(at,'unreached');continue;}}
    const stored=months.get(at)!;
    if(!stored.entries){skip(at,'refused',monthYear(at)+' can’t be opened here, so nothing in it was changed.');continue;}
    let entries:readonly Expense[]=stored.entries,look=false;const batch:Change[]=[],blocked=new Set<string>();
    for(const change of queue){
     // The changes of one expense keep their order, also across months.
     if(nextMonth(change)!==at)blocked.add(change.id);
     if(blocked.has(change.id)||!queue.includes(change))continue;
     const next=applied(entries,at,change);
     if(next){entries=next;batch.push(change);continue;}
     // The old month of a move: the expense is in both now, and the page asks which one to keep.
     if(!change.now&&queue.every(c=>c.id!==change.id||c===change)&&elsewhere(change))queue=queue.filter(c=>c!==change);
     else{
      const there=entries.find(e=>e.id===change.id)??null;
      if(!there&&!looked.has(at)){look=true;break;}
      ask(change.id,there??elsewhere(change),batch);
     }
    }
    // Then this month is worked out again from the start.
    if(look){looked.add(at);try{await lookAround(at);}catch{looked.delete(at);skip(at,'unreached');}continue;}
    const ready=batch.filter(c=>queue.includes(c));
    if(entries===stored.entries){finish(ready);publish();continue;}
    const content=expenseContent(monthContent(at,entries));
    if(!content){skip(at,'full',monthYear(at)+' is full, so the last changes are not saved.');continue;}
    for(const change of ready)sent.add(change);
    saving={phase:'sending'};publish();
    const result=await write(monthId(at),stored.revision,content);
    if(!current())return;
    if(typeof result==='number'){months.set(at,{revision:result,entries});finish(ready);tries=turns=0;publish();}
    else if(result==='changed'&&++turns<MOST_TURNS){try{await fetchMonths(at,at,AbortSignal.timeout(WRITE_TIMEOUT));}catch{stop('unreached');return;}}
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
   const waits=queue.filter(c=>c.id===id).at(-1)?.now,now=waits??shown.find(e=>e.id===id)??null;
   return waits||own.has(id)&&sameExpense(own.get(id)!,now)?{...change,was:now}:change;
  });
 }
 function enqueue(changes:readonly Change[]){
  for(const change of changes){
   const last=queue.filter(c=>c.id===change.id).at(-1);
   if(last&&!sent.has(last)&&sameExpense(last.now,change.was)){
    const joined={id:change.id,was:last.was,now:change.now};
    queue=queue.flatMap(c=>c!==last?[c]:sameExpense(joined.was,joined.now)?[]:[joined]);
   }else if(!sameExpense(change.was,change.now))queue=[...queue,change];
  }
  if(!busy){
   if(saving.phase==='stopped'){clearTimeout(timer);stopWaking();}
   if(!queue.length){clearTimeout(timer);saving={phase:'idle'};}
   else if(saving.phase!=='waiting'){clearTimeout(timer);saving={phase:'waiting'};timer=setTimeout(()=>void flush(),joinMs);}
  }
  publish();
 }
 const drafts:Drafts=Object.freeze({
  get:(id:string)=>typing.get(id)??null,
  subscribe:(id:string,listener:()=>void)=>{const all=watching.get(id)??new Set();watching.set(id,all.add(listener));return()=>{all.delete(listener);if(!all.size)watching.delete(id);};},
  // The page is drawn again only when a row begins or ends, so that typing draws one row.
  put(draft:Draft){const old=typing.get(draft.id);typing.set(draft.id,draft);if(!old||old.left!==draft.left||isFilled(old.text)!==isFilled(draft.text))publish();watching.get(draft.id)?.forEach(seen=>seen());},
  drop(id:string){if(!typing.delete(id))return;publish();watching.get(id)?.forEach(seen=>seen());}
 });
 return Object.freeze({reading,state:Object.freeze({getSnapshot:state.getSnapshot,subscribe:state.subscribe}),drafts,today,
  show(next:string){if(next===month)return;month=next;saved=none;publish();reading.load();},
  follow(day:string){
   const now=monthOf(day),last=thisMonth;if(now===last)return;
   if(month===last&&[...typing.values()].some(d=>isFilled(d.text)||d.base!==null))return;
   thisMonth=now;if(month===last)this.show(now);
  },
  commit(asked:readonly Change[]){
   if(!current())return 'This session has ended.';
   const changes=onLatest(asked),later=[...queue,...changes],touched=new Set(changes.flatMap(c=>[c.was,c.now]).flatMap(e=>e?[monthOf(e.date)]:[]));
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
  retry(){tries=0;resume();},
  resolve(id:string,how:'mine'|'there'){
   const clash=clashes.find(c=>c.id===id);if(!clash)return;
   clashes=clashes.filter(c=>c!==clash);
   const there=[...months.keys()].flatMap(at=>view(at)!.entries).find(e=>e.id===id)??null;
   if(how==='mine')enqueue([{id,was:there,now:clash.mine}]);else publish();
  },
  keepIn(id:string,date:string){enqueue([...months.keys()].flatMap(at=>view(at)!.entries).filter(e=>e.id===id&&monthOf(e.date)!==monthOf(date)).map(was=>({id,was,now:null})));},
  async saveCategories(opened:readonly ExpenseCategory[],typed:readonly ExpenseCategory[],insist:boolean):Promise<SettingsResult>{
   for(let turn=0;turn<MOST_TURNS&&current();turn++){
    if(!settings.categories)return 'failed';
    const merged=mergedCategories(settings.categories,opened,typed,insist);if(!merged)return 'changed';
    const content=expenseContent({v:1,categories:merged});if(!content||!fitsId(SETTINGS_ID,content)||holdsCardNumber(content)||!('categories' in content))return 'invalid';
    if(JSON.stringify(content.categories)===JSON.stringify(settings.categories))return turn?'saved':'same';
    const result=await write(SETTINGS_ID,settings.revision,content);
    if(typeof result==='number'){settings={revision:result,categories:content.categories};publish();return 'saved';}
    if(result!=='changed')return 'failed';
    try{await fetchSettings(AbortSignal.timeout(WRITE_TIMEOUT));publish();}catch{return 'failed';}
   }
   return 'failed';
  }
 });
}
export const describe=(e:Expense,categories:readonly ExpenseCategory[])=>e.place||e.note||categoryName(categories,e.category);
