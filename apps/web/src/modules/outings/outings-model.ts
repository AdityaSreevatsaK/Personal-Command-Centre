import {daysBetween,isFullDate,isOutingDate,OUTING_LIMITS,outingContent,parseQuantity,type MoneyRow,type Outing,type OutingAgain,type OutingItem,type OutingKind,type OutingPlace} from '../../../../../packages/shared-core/outings';
import {addDays} from '../../../../../packages/shared-core/bills';
import {parseAmount,plural,rupees} from '../bills/bills-model';
import type {ShownOuting} from '../../offline/outings-waiting';
// What the Outings page works out from the saved outings, and its form. No request is made here.
export const KINDS:Readonly<Record<OutingKind,string>>={day:'Day out',trip:'Trip',meal:'Meal',show:'Film or show',visit:'Visit',other:'Other'};
export const AGAIN:Readonly<Record<OutingAgain,string>>={yes:'Yes',maybe:'Maybe',no:'No'};
export const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'] as const;
export const SUGGESTED=['Stayed at','Travelled by','Ate at','Booked with','Distance'] as const;
// Offered beside a quantity. Any other can be typed.
export const UNITS=['g','kg','ml','litre','piece','packet','plate','night','hour','km'] as const;
export const quantityText=({quantity,unit}:Readonly<{quantity:number|string|null;unit:string}>)=>[quantity,unit].filter(Boolean).join(' ');
export type SavedOuting=ShownOuting&Readonly<{content:Outing}>;
export const isReadable=(item:ShownOuting):item is SavedOuting=>item.content!==null;

const dates=(options:Intl.DateTimeFormatOptions)=>{const format=new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'});return (date:string)=>format.format(new Date(date+'T00:00:00Z'));};
export const weekday=dates({weekday:'short'}),longDate=dates({weekday:'short',day:'numeric',month:'short',year:'numeric'});
// When a copy on this device was saved, such as "30 Dec, 18:40". The time is the one in India, as everywhere here.
const savedDay=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'numeric',month:'short'}),savedTime=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const savedText=(at:number)=>savedDay.format(at)+', '+savedTime.format(at);
export const yearOf=(date:string)=>date.slice(0,4);
export const monthOf=(date:string)=>date.length>4?Number(date.slice(5,7)):null;
export const dayOf=(date:string)=>String(Number(date.slice(8)));
const monthName=(date:string)=>MONTHS[Number(date.slice(5,7))-1]!;
export const shortMonth=(date:string)=>monthName(date).slice(0,3);
// Only ever says what is known.
export const dateText=(date:string)=>isFullDate(date)?longDate(date):date.length>4?monthName(date)+' '+yearOf(date):date;
export const spanText=({date,end}:Pick<Outing,'date'|'end'>)=>dateText(date)+(end?' to '+longDate(end):'');
export const lengthOf=({date,end}:Pick<Outing,'date'|'end'>)=>end?daysBetween(date,end)+1:1;
// A month or year still running is not ahead: it may already have happened.
export const isAhead=(date:string,today:string)=>date>today.slice(0,date.length);
export const isOnNow=({date,end}:Pick<Outing,'date'|'end'>,today:string)=>end!==null&&date<=today&&end>=today;
export const agoText=(days:number)=>days===0?'today':days===1?'yesterday':days+' days ago';
export const untilText=(date:string,today:string)=>{if(!isFullDate(date))return 'Some time in '+dateText(date);const days=daysBetween(today,date);return days===1?'tomorrow':'in '+days+' days';};

// Whatever is less exact comes after everything known within the same month or year.
const newest=(a:SavedOuting,b:SavedOuting)=>b.content.date.padEnd(10,'-00').localeCompare(a.content.date.padEnd(10,'-00'))||a.content.title.localeCompare(b.content.title,'en',{numeric:true})||(a.id<b.id?-1:1);
const soonest=(a:SavedOuting,b:SavedOuting)=>a.content.date.padEnd(10,'-99').localeCompare(b.content.date.padEnd(10,'-99'))||a.content.title.localeCompare(b.content.title,'en',{numeric:true})||(a.id<b.id?-1:1);
export type Sorted=Readonly<{done:readonly SavedOuting[];ahead:readonly SavedOuting[];years:readonly string[]}>;
// years: newest first, and only those with an outing.
export function sortOutings(items:readonly OutingItem[],today:string):Sorted{
 const saved=items.filter(isReadable),done=saved.filter(x=>!isAhead(x.content.date,today)).sort(newest),ahead=saved.filter(x=>isAhead(x.content.date,today)).sort(soonest);
 return {done,ahead,years:[...new Set(done.map(x=>yearOf(x.content.date)))]};
}
// The chosen year, or the closest one that still has an outing.
export const shownYear=(years:readonly string[],chosen:string|null)=>chosen===null?years[0]??null:years.find(year=>year<=chosen)??years.at(-1)??null;
export function groupOutings(list:readonly SavedOuting[]):readonly Readonly<{key:string;items:readonly SavedOuting[]}>[]{
 const groups=new Map<string,SavedOuting[]>();
 for(const item of list){const key=item.content.date.slice(0,7),group=groups.get(key);if(group)group.push(item);else groups.set(key,[item]);}
 return [...groups].map(([key,items])=>({key,items}));
}
// The line at the top. A rough date that may be the later one is never passed over in silence.
export function summary({done}:Sorted,today:string):string{
 // The one that ended last, which is not always the one that started last.
 const rank=(date:string)=>date.padEnd(10,'-00'),last=done.map(x=>x.content.end??x.content.date).reduce((a,b)=>rank(b)>rank(a)?b:a,'');if(!last)return 'Nothing recorded yet.';
 const count=done.filter(x=>yearOf(x.content.date)===yearOf(today)).length;
 const counts=(count===done.length?plural(count,'outing')+' this year':plural(done.length,'outing')+', '+(count||'none')+' this year')+'. ';
 if(done.some(x=>isOnNow(x.content,today)))return counts+'You are on one now.';
 const unsure=done.some(x=>x.content.date.length<last.length&&last.startsWith(x.content.date));
 // Days are easy to picture for a while. After about three months the month says more.
 const days=isFullDate(last)?daysBetween(last,today):null,when=days!==null&&days<100?agoText(days):'in '+dateText(last.slice(0,7));
 return counts+'The last'+(!unsure?'':isFullDate(last)?' with a full date':' with a month')+' was '+when+'.';
}
const words=(text:string)=>text.toLocaleLowerCase('en').split(/\s+/).filter(Boolean);
export function matches({content:e}:SavedOuting,query:string):boolean{
 const text=[e.title,e.who,e.note,KINDS[e.kind],dateText(e.date),e.date.length>4?monthName(e.date):'',...e.places.flatMap(p=>[p.name,p.note]),...e.details.flatMap(d=>[d.label,d.value]),...e.money.flatMap(m=>[m.item,m.note])].join('\n').toLocaleLowerCase('en');
 return words(query).every(word=>text.includes(word));
}
// A closed row shows the place, detail or money row that was found, because nothing else on it would say why it is listed.
export function foundIn({content:e}:SavedOuting,query:string):string|null{
 const wanted=words(query),lines=[...e.places.map(p=>p.name+(p.note?', '+p.note:'')),...e.details.map(d=>d.label+': '+d.value),...e.money.map(m=>m.item+(m.note?', '+m.note:''))];
 return wanted.length===0?null:lines.find(line=>wanted.some(word=>line.toLocaleLowerCase('en').includes(word)))??null;
}

// paise: the known amounts added up, or null when there are none. unknown: rows still without one.
export type MoneyTotal=Readonly<{paise:number|null;unknown:number}>;
export function moneyTotal(rows:readonly Pick<MoneyRow,'paise'>[]):MoneyTotal{
 const known=rows.flatMap(({paise})=>paise===null?[]:[paise]);
 return {paise:known.length?known.reduce((sum,paise)=>sum+paise,0):null,unknown:rows.length-known.length};
}
// key: the date of a day, or the name of the part. date and day only belong to one day, and day counts
// from 1 within an outing with a full date.
export type MoneyGroup<T>=Readonly<{key:string;part:'before'|'day'|'after'|'undated';date:string|null;day:number|null;rows:readonly T[];total:MoneyTotal}>;
// In the order of the dates, and as entered within one date. Only groups with rows.
export function groupMoney<T extends Pick<MoneyRow,'date'|'paise'>>({date:from,end}:Pick<Outing,'date'|'end'>,rows:readonly T[]):readonly MoneyGroup<T>[]{
 const full=isFullDate(from),groups=new Map<string,Omit<MoneyGroup<T>,'rows'|'total'>&{rows:T[]}>();
 const placed=(date:string|null)=>date===null?{key:'undated',part:'undated',date,day:null} as const:full&&date<from?{key:'before',part:'before',date:null,day:null} as const:full&&date>(end??from)?{key:'after',part:'after',date:null,day:null} as const:{key:date,part:'day',date,day:full?daysBetween(from,date)+1:null} as const;
 const rank=({date}:T)=>date??'~';
 for(const row of [...rows].sort((a,b)=>rank(a)<rank(b)?-1:rank(a)>rank(b)?1:0)){const at=placed(row.date),group=groups.get(at.key);if(group)group.rows.push(row);else groups.set(at.key,{...at,rows:[row]});}
 return [...groups.values()].map(group=>({...group,total:moneyTotal(group.rows)}));
}

// Where two versions of one outing differ, in words, so that a person can choose. Of the money only the rows that the other one lacks.
export type Difference=Readonly<{name:string;mine:string;saved:string}>;
export function differences(mine:Outing,saved:Outing):readonly Difference[]{
 const row=(m:MoneyRow)=>[m.date&&longDate(m.date),m.item,quantityText(m),m.paise===null?'amount missing':rupees(m.paise),m.note].filter(Boolean).join(', ');
 const facts=(e:Outing):Readonly<Record<string,string>>=>({Title:e.title,When:spanText(e),Kind:KINDS[e.kind],With:e.who,'Would do it again':e.again?AGAIN[e.again]:'',Note:e.note,'Places visited':e.places.map(p=>p.name+(p.note?' ('+p.note+')':'')).join('; '),Details:e.details.map(d=>d.label+': '+d.value).join('; ')});
 const a=facts(mine),b=facts(saved),mineRows=mine.money.map(row),savedRows=saved.money.map(row);
 const only=(rows:readonly string[],others:readonly string[])=>{const rest=[...others];return rows.filter(text=>{const at=rest.indexOf(text);if(at>=0)rest.splice(at,1);return at<0;}).join('; ');};
 const found=Object.keys(a).filter(name=>a[name]!==b[name]).map(name=>({name,mine:a[name]!,saved:b[name]!}));
 if(mineRows.join('\n')===savedRows.join('\n'))return found;
 const money={name:'Money rows',mine:only(mineRows,savedRows),saved:only(savedRows,mineRows)};
 return [...found,money.mine||money.saved?money:{name:'Order of the money rows',mine:mineRows.join('; '),saved:savedRows.join('; ')}];
}

export const missingText=({unknown}:MoneyTotal)=>plural(unknown,'amount')+' missing';
const dayMonth=dates({day:'numeric',month:'short'});
type Span=Pick<Outing,'date'|'end'>;
// The year is said only when it is not the one of the outing.
const withYear=(text:string,date:string,span:Span|null)=>span&&yearOf(date)===yearOf(span.date)?text:text+' '+yearOf(date);
export const rowDate=(date:string,span:Span|null)=>withYear(dayMonth(date),date,span);
// What the heading of a group says.
export function partText({part,date,day}:Pick<MoneyGroup<unknown>,'part'|'date'|'day'>,span:Span|null):Readonly<{title:string;date:string}>{
 const trip=span!==null&&lengthOf(span)>1;
 if(date===null)return {title:part==='undated'?'No date':(part==='before'?'Before':'After')+(trip?' the trip':' the outing'),date:''};
 const text=withYear(weekday(date)+' '+dayMonth(date),date,span);return trip?{title:'Day '+day,date:text}:{title:text,date:''};
}
// Days without a row, to offer a button for. A long trip has many, so then only the next few after the last one filled in.
export function emptyDays(span:Span,rows:readonly Pick<MoneyRow,'date'>[],most=3):readonly Readonly<{day:number;date:string}>[]{
 if(!isFullDate(span.date))return [];
 const used=new Set(rows.map(row=>row.date)),all=Array.from({length:Math.min(lengthOf(span),OUTING_LIMITS.days)},(_,i)=>({day:i+1,date:addDays(span.date,i)}));
 const empty=all.filter(({date})=>!used.has(date)),last=all.reduce((top,{day,date})=>used.has(date)?day:top,0),later=empty.filter(({day})=>day>last);
 return (empty.length>most&&later.length?later:empty).slice(0,most);
}

export type Precision='day'|'month'|'year';
export type PlaceField=OutingPlace&Readonly<{key:number}>;
export type DetailField=Readonly<{key:number;label:string;value:string}>;
export type MoneyField=Readonly<{key:number;date:string;item:string;quantity:string;unit:string;amount:string;note:string}>;
export type OutingForm=Readonly<{title:string;precision:Precision;date:string;month:string;year:string;kind:OutingKind;end:string;who:string;again:OutingAgain|'';note:string;places:readonly PlaceField[];details:readonly DetailField[];money:readonly MoneyField[]}>;
const pad=(month:number)=>String(month).padStart(2,'0');
const blank={title:'',kind:'day',end:'',who:'',again:'',note:'',places:[],details:[],money:[]} as const;
export const newForm=(today:string):OutingForm=>({...blank,precision:'day',date:today,month:today.slice(5,7),year:yearOf(today)});
// The next one of several: only what was said about the date stays.
export const followingForm=({precision,date,month,year}:OutingForm):OutingForm=>({...blank,precision,date,month,year});
export const formOf=(e:Outing):OutingForm=>({title:e.title,precision:isFullDate(e.date)?'day':e.date.length>4?'month':'year',date:isFullDate(e.date)?e.date:'',month:e.date.slice(5,7),year:yearOf(e.date),kind:e.kind,end:e.end??'',who:e.who,again:e.again??'',note:e.note,places:e.places.map((p,key)=>({...p,key})),details:e.details.map((d,key)=>({...d,key})),money:e.money.map(({date,item,quantity,unit,paise,note},key)=>({key,date:date??'',item,quantity:quantity===null?'':String(quantity),unit,amount:paise===null?'':rupees(paise).replace('₹',''),note}))});
export const nextKey=(rows:readonly Readonly<{key:number}>[])=>rows.reduce((top,{key})=>Math.max(top,key+1),0);
// Changing how much is known carries over what both forms share and leaves the rest to be chosen.
export function withPrecision(form:OutingForm,precision:Precision):OutingForm{
 if(precision===form.precision)return form;
 if(form.precision==='day')return isOutingDate(form.date)?{...form,precision,month:form.date.slice(5,7),year:yearOf(form.date)}:{...form,precision};
 if(precision!=='day')return {...form,precision};
 const same=form.date.startsWith(form.precision==='month'?form.year+'-'+form.month:form.year+'-');
 return {...form,precision,date:same?form.date:''};
}
// Null until it is a date the page can keep.
export function formDate({precision,date,month,year}:OutingForm):string|null{
 const typed=precision==='day'?date:precision==='month'?year.trim()+'-'+month:year.trim();
 return isOutingDate(typed)&&typed.length===(precision==='day'?10:precision==='month'?7:4)?typed:null;
}
// The days of the outing as typed, or null while there is no date.
export function formSpan(form:OutingForm):Span|null{
 const date=formDate(form);
 return date===null?null:{date,end:form.precision==='day'&&isOutingDate(form.end)&&isFullDate(form.end)&&form.end>date?form.end:null};
}
// Null when nothing was typed, and undefined when it is not an amount.
function amountOf(typed:string):number|null|undefined{
 const amount=typed.replace(/[₹,\s]/g,'');
 return amount===''?null:/^0+(?:\.0{1,2})?$/.test(amount)?0:parseAmount(amount)??undefined;
}
// The rows of the form as groupMoney and moneyTotal take them. What is not a date or an amount yet counts as not known.
export const typedMoney=(rows:readonly MoneyField[]):readonly (Omit<MoneyField,'date'>&Pick<MoneyRow,'date'|'paise'>)[]=>rows.map(row=>({...row,date:isOutingDate(row.date)&&isFullDate(row.date)?row.date:null,paise:amountOf(row.amount)??null}));
// A new row has its date filled in, so a row with only a date is still an empty one.
export const isFilled=({item,quantity,unit,amount,note}:Omit<MoneyField,'key'|'date'>)=>[item,quantity,unit,amount,note].some(text=>text.trim());
// The row to put in at this place. Its date is the one of the row before it, or else of the outing.
export function newMoneyRow(form:OutingForm,at=form.money.length):MoneyField{
 const date=form.money[at-1]?.date||(form.precision==='day'?formDate(form)??'':'');
 return {key:nextKey(form.money),date,item:'',quantity:'',unit:'',amount:'',note:''};
}
export function moveRow<T>(rows:readonly T[],from:number,to:number):readonly T[]{
 if(to<0||to>=rows.length)return rows;
 const next=[...rows],[row]=next.splice(from,1);next.splice(to,0,row!);return next;
}
// One place up or down among the rows of the same date. They can lie apart, because the form keeps all days in
// one list. at and of: where the row then is within its date, from 1.
export function moveMoney(rows:readonly MoneyField[],key:number,step:-1|1):Readonly<{money:readonly MoneyField[];at:number;of:number}>{
 const dated=typedMoney(rows),{date}=dated.find(row=>row.key===key)!,same=dated.flatMap((row,i)=>row.date===date?[i]:[]);
 const from=same.findIndex(i=>dated[i]!.key===key),to=Math.min(Math.max(from+step,0),same.length-1);
 return {money:moveRow(rows,same[from]!,same[to]!),at:to+1,of:same.length};
}
const line=(text:string)=>text.replace(/[\p{Cc}\p{Cs}\s]+/gu,' ').trim();
const lines=(text:string)=>text.replace(/\r\n?/g,'\n').replace(/[^\P{Cc}\n]|\p{Cs}/gu,' ').trim();
// Each problem is keyed by the id of its field, in the order of the form.
export type FormErrors=ReadonlyMap<string,string>;
export function readForm(form:OutingForm,today:string):Readonly<{outing:Outing|null;errors:FormErrors}>{
 const errors=new Map<string,string>(),date=formDate(form),title=line(form.title),{firstYear,lastYear}=OUTING_LIMITS;
 if(!title)errors.set('out-title','Enter a place or a title.');
 if(date===null&&form.precision==='day')errors.set('out-date','Choose a date from '+firstYear+' to '+lastYear+', or say that you only know the month or year.');
 if(form.precision==='month'&&!form.month)errors.set('out-month','Choose a month.');
 if(form.precision!=='day'&&formDate({...form,precision:'year'})===null)errors.set('out-year','Enter a year from '+firstYear+' to '+lastYear+'.');
 const end=form.precision==='day'&&form.end?form.end:null;
 if(end!==null&&date!==null&&(!isOutingDate(end)||end<date))errors.set('out-end','The last day can’t be before the date.');
 else if(end!==null&&date!==null&&daysBetween(date,end)>=OUTING_LIMITS.days)errors.set('out-end','An outing can last up to '+OUTING_LIMITS.days+' days.');
 const money=form.money.filter(isFilled).map(m=>({key:m.key,date:m.date||null,item:line(m.item),typed:line(m.quantity),unit:line(m.unit),paise:amountOf(m.amount),note:line(m.note)})).map(m=>({...m,quantity:parseQuantity(m.typed)}));
 for(const m of money){
  if(m.date!==null&&!(isOutingDate(m.date)&&isFullDate(m.date)))errors.set('out-money-date-'+m.key,'Choose a date from '+firstYear+' to '+lastYear+', or leave it empty.');
  if(!m.item)errors.set('out-money-item-'+m.key,'Say what this was for, or remove it.');
  if(m.typed&&m.quantity===null)errors.set('out-money-quantity-'+m.key,'Enter a number above 0, like 1.5.');
  if(m.paise===undefined)errors.set('out-money-amount-'+m.key,'Enter an amount, for example 1,250.');
 }
 const places=form.places.map(p=>({key:p.key,name:line(p.name),note:line(p.note)})).filter(p=>p.name||p.note);
 for(const p of places)if(!p.name)errors.set('out-place-'+p.key,'Name this place, or remove it.');
 const details=form.details.map(d=>({key:d.key,label:line(d.label),value:line(d.value)})).filter(d=>d.label||d.value);
 for(const d of details)if(!d.label)errors.set('out-label-'+d.key,'Say what this is, or remove it.');else if(!d.value)errors.set('out-value-'+d.key,'Fill this in, or remove it.');
 if(errors.size>0||date===null)return {outing:null,errors};
 const outing=outingContent({v:3,title,kind:form.kind,date,end:end!==null&&end>date?end:null,who:line(form.who),again:isAhead(date,today)?null:form.again||null,note:lines(form.note),places:places.map(({name,note})=>({name,note})),details:details.map(({label,value})=>({label,value})),money:money.map(({date,item,quantity,unit,paise,note})=>({date,item,quantity,unit,paise,note}))});
 if(!outing)errors.set('out-title','That can’t be saved. Check the details and try again.');
 else if(new TextEncoder().encode(JSON.stringify(outing)).length>OUTING_LIMITS.contentBytes){errors.set('out-title','This is more than one outing can hold. Shorten some notes, or remove some rows.');return {outing:null,errors};}
 return {outing,errors};
}
