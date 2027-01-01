import {daysBetween,looksLikeCardNumber,type BillsDocument} from '../../../../../packages/shared-core/bills';
import {COLOURS,daysIn,EXPENSE_LIMITS,isMonth,STARTERS,type Colour,type ExpenseCategory,type ExpenseEntry,type ExpensesMonth,type PayMethod,type SpendType} from '../../../../../packages/shared-core/expenses';
import {showClock,splitClock} from '../../core/clock-time';
import {dayMonth,typedAmount} from '../bills/bills-model';
// Expenses: everything the page works out, without a clock or storage.
export const TYPES:Readonly<Record<SpendType,string>>={need:'Need',want:'Want',saving:'Saving'};
export const METHODS:Readonly<Record<PayMethod,string>>={upi:'UPI',card:'Card',cash:'Cash',bank:'Bank transfer'};
export const TYPE_COLOURS:Readonly<Record<SpendType,Colour>>={need:'indigo',want:'ochre',saving:'green'};
// One expense on the page. Its date says which month holds it.
// time: HH:MM, or '' when it was not given.
export type Expense=Readonly<{id:string;date:string;time:string;paise:number;place:string;category:string;type:SpendType;method:PayMethod;note:string}>;
export const monthOf=(date:string)=>date.slice(0,7);
export const expensesOf=({month,entries}:ExpensesMonth):readonly Expense[]=>entries.map(([id,day,paise,place,category,type,method,note,time])=>({id,date:month+'-'+String(day).padStart(2,'0'),time,paise,place,category,type,method,note}));
export const monthContent=(month:string,list:readonly Expense[]):ExpensesMonth=>({v:1,month,entries:list.map((e):ExpenseEntry=>[e.id,Number(e.date.slice(8)),e.paise,e.place,e.category,e.type,e.method,e.note,e.time])});
export const sameExpense=(a:Expense|null,b:Expense|null)=>a===b||a!==null&&b!==null&&a.id===b.id&&a.date===b.date&&a.time===b.time&&a.paise===b.paise&&a.place===b.place&&a.category===b.category&&a.type===b.type&&a.method===b.method&&a.note===b.note;
export const clockText=(time:string)=>showClock(time).toLowerCase();
export const whenText=({date,time}:Expense)=>dayMonth(date)+(time&&', '+clockText(time));
export function shiftMonth(month:string,by:number):string{const at=Number(month.slice(0,4))*12+Number(month.slice(5))-1+by;return String(Math.floor(at/12)).padStart(4,'0')+'-'+String(at%12+1).padStart(2,'0');}
export const expenseCount=(n:number)=>n.toLocaleString('en-IN')+(n===1?' expense':' expenses');
const named=(options:Intl.DateTimeFormatOptions)=>{const format=new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'});return (date:string)=>format.format(new Date(date.slice(0,7)+'-01T00:00:00Z'));};
export const monthName=named({month:'long'}),monthYear=named({month:'long',year:'numeric'});

// One change to one expense. Nothing was: added. Nothing now: deleted. Two months: moved. Undo swaps the two.
export type Change=Readonly<{id:string;was:Expense|null;now:Expense|null}>;
export const undone=({id,was,now}:Change):Change=>({id,was:now,now:was});
const within=(e:Expense|null,month:string)=>e!==null&&monthOf(e.date)===month?e:null;
export const isMove=({was,now}:Change)=>was!==null&&now!==null&&monthOf(was.date)!==monthOf(now.date);
// The month that a change writes next. A move is added to its new month before it is taken out of the old one.
export const nextMonth=({was,now}:Change)=>monthOf((now??was)!.date);
function placed(list:readonly Expense[],id:string,want:Expense|null):readonly Expense[]{
 const at=list.findIndex(e=>e.id===id);
 return at<0?want?[...list,want]:list:want?list.map((e,i)=>i===at?want:e):list.filter((_,i)=>i!==at);
}
// Applies one change to a month as it was last read. Applying it twice does nothing the second time. Null when
// the expense was changed elsewhere meanwhile, so that only a person can decide.
export function applied(list:readonly Expense[],month:string,{id,was,now}:Change):readonly Expense[]|null{
 const found=list.find(e=>e.id===id)??null,want=within(now,month),had=within(was,month);
 if(sameExpense(found,want))return list;
 if(sameExpense(found,had))return placed(list,id,want);
 // An id is made for one expense only: one that is there was added by an earlier try and changed since.
 return !was||!want&&!found?list:null;
}
// The month as it will be once every waiting change is saved.
export const overlaid=(list:readonly Expense[],month:string,changes:readonly Change[])=>changes.reduce<readonly Expense[]>((now,change)=>applied(now,month,change)??now,list);

// What a row holds while it is typed. A choice or a date that was pasted and not understood stands behind a
// question mark, so that it is shown as it was and never taken for something else.
export type Column='date'|'time'|'amount'|'place'|'category'|'type'|'method'|'note';
export type RowText=Readonly<Record<Column,string>>;
export type RowErrors=Readonly<Partial<Record<Column,string>>>;
export const COLUMNS:readonly Column[]=['date','time','amount','place','category','type','method','note'];
// The cells of a row. The time stands in the cell of the date.
export type Cell=Exclude<Column,'time'>;
export const CELLS:readonly Cell[]=COLUMNS.filter((column):column is Cell=>column!=='time');
export const COLUMN_NAMES:Readonly<Record<Column,string>>={date:'Date',time:'Time',amount:'Amount',place:'Where',category:'Category',type:'Type',method:'Paid with',note:'Note'};
export const unknownText=(typed:string)=>'?'+typed;
export const isUnknown=(typed:string)=>typed.startsWith('?');
export const textOf=(e:Expense):RowText=>({date:e.date,time:e.time,amount:typedAmount(e.paise),place:e.place,category:e.category,type:e.type,method:e.method,note:e.note});
// A new row has its date and payment method filled in, so a row with only those is still an empty one.
export const isFilled=({date,time,amount,place,category,type,method,note}:RowText)=>[time,amount,place,category,note].some(text=>text.trim()!=='')||[date,type,method].some(isUnknown);
// Commas only between thousands, so that "1,5" is refused and never becomes 15.
export function readAmount(typed:string):number|null{
 const text=typed.trim().replace(/^(?:₹|rs\.?|inr)\s*/i,''),m=/^(\d{1,8}|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.(\d{1,2}))?$/.exec(text);if(!m)return null;
 const paise=Number(m[1]!.replaceAll(',',''))*100+Number((m[2]??'').padEnd(2,'0'));
 return paise>0&&paise<=EXPENSE_LIMITS.paise?paise:null;
}
export const isDate=(text:string)=>/^\d{4}-\d{2}-\d{2}$/.test(text)&&isMonth(monthOf(text))&&Number(text.slice(8))>=1&&Number(text.slice(8))<=daysIn(monthOf(text));
const has=<K extends string>(map:Readonly<Record<K,string>>,key:string):key is K=>Object.hasOwn(map,key);
const spaced=(typed:string)=>typed.replace(/[\p{Cc}\p{Cs}\s]+/gu,' ').trim();
const notKnown=(typed:string,what:string)=>'“'+typed.slice(1)+'” is not '+what+'.';
export function readRow(text:RowText,categories:readonly ExpenseCategory[],id:string):Readonly<{expense:Expense|null;errors:RowErrors}>{
 const errors:Partial<Record<Column,string>>={},paise=readAmount(text.amount),place=spaced(text.place),note=spaced(text.note),chosen=categories.find(c=>c.id===text.category),type=text.type||chosen?.type||'need',method=text.method||'upi';
 if(!isDate(text.date))errors.date=isUnknown(text.date)?notKnown(text.date,'a date this page is sure about. Choose it'):'Choose a date.';
 if(text.time&&!splitClock(text.time))errors.time=notKnown(text.time,'a time this page is sure about. Choose it, or clear it');
 if(paise===null)errors.amount=text.amount.trim()?'Enter an amount above 0, like 1,250 or 99.50.':'Enter an amount.';
 if(!text.category)errors.category='Choose a category.';else if(isUnknown(text.category))errors.category=notKnown(text.category,'one of your categories');
 if(!has(TYPES,type))errors.type=notKnown(type,'Need, Want or Saving');
 if(!has(METHODS,method))errors.method=notKnown(method,'UPI, Card, Cash or Bank transfer');
 for(const [column,what,line] of [['place','A place',place],['note','A note',note]] as const){
  if(line.length>EXPENSE_LIMITS[column])errors[column]=what+' can have up to '+EXPENSE_LIMITS[column]+' letters. This one has '+line.length+'.';else if(looksLikeCardNumber(line))errors[column]='That looks like a card or account number. Please leave it out.';
 }
 return {errors,expense:Object.keys(errors).length||paise===null||!has(TYPES,type)||!has(METHODS,method)?null:{id,date:text.date,time:text.time,paise,place,category:text.category,type,method,note}};
}
// The type follows the category until the person has chosen another one.
export function withCell(text:RowText,column:Column,value:string,categories:readonly ExpenseCategory[]):RowText{
 const next={...text,[column]:value};if(column!=='category')return next;
 const typeOf=(id:string)=>categories.find(c=>c.id===id)?.type;
 return text.type===''||text.type===typeOf(text.category)?{...next,type:typeOf(value)??''}:next;
}
// A place that was used before, with what was chosen there last.
export type KnownPlace=Readonly<{name:string;category:string;method:PayMethod}>;
const placeKey=(typed:string)=>spaced(typed).toLocaleLowerCase('en');
// The places of these expenses, the one used last first.
export function knownPlaces(list:readonly Expense[]):ReadonlyMap<string,KnownPlace>{
 const found=new Map<string,KnownPlace>();
 for(const e of [...list].sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0)){const key=placeKey(e.place);if(!key)continue;found.delete(key);found.set(key,{name:e.place,category:e.category,method:e.method});}
 return new Map([...found].reverse());
}
// chosen: what the person set, which a known place never changes. The rest follows the place while it is typed, and
// goes back when the place turns out to be another one. method: what the row started with.
export type Chosen=readonly ('category'|'method')[];
export const ALL_CHOSEN:Chosen=['category','method'];
export function withChoice(text:RowText,chosen:Chosen,column:Column,value:string,categories:readonly ExpenseCategory[],places:ReadonlyMap<string,KnownPlace>,method:string):Readonly<{text:RowText;chosen:Chosen}>{
 const next=withCell(text,column,value,categories);
 if(column!=='place')return {text:next,chosen:(column==='category'||column==='method')&&!chosen.includes(column)?[...chosen,column]:chosen};
 const known=places.get(placeKey(value)),category=categories.find(c=>c.id===known?.category&&!c.hidden)?.id??'';
 const filled=chosen.includes('category')?next:withCell(next,'category',category,categories);
 return {text:chosen.includes('method')?filled:{...filled,method:known?.method??method},chosen};
}
// The date and the payment method that a new row starts with. typed: the date of the row entered last.
export function emptyRow(month:string,today:string,typed:string|null,list:readonly Expense[],earlier:readonly Expense[]):RowText{
 const last=list.reduce((top,e)=>e.date>top?e.date:top,month+'-01'),date=typed!==null&&monthOf(typed)===month?typed:monthOf(today)===month?today:last;
 return {date,time:'',amount:'',place:'',category:'',type:'',method:(list.at(-1)??earlier.at(-1))?.method??'upi',note:''};
}

// Where a key leads from one cell. order: the rows as they stand, with the empty one last. column: null on the
// delete button, which a saved or filled row has after its last cell. id null: a new row, which the last one makes
// once something is in it. Null: the key does what it does everywhere else.
export function nextCell(order:readonly string[],{id,column,saved,filled}:Readonly<{id:string;column:Cell|null;saved:boolean;filled:boolean}>,{key,shiftKey}:Readonly<{key:string;shiftKey:boolean}>):Readonly<{id:string|null;column:Cell}>|null{
 const back=shiftKey,ends=saved||filled?column===null:column==='note';
 if(key==='Enter'?column===null:key!=='Tab'||(back?column!=='date':!ends))return null;
 const next=order[order.indexOf(id)+(back?-1:1)],blank=order.at(-1);
 if(next===undefined&&(back||!filled))return null;
 const same=key==='Tab'?back?'note':'date':column!;
 // After a new row the next one is typed from its amount, because its date is filled in.
 return {id:next??null,column:key==='Enter'&&!saved&&(next===undefined||next===blank)?'amount':same};
}

const nameIn=(categories:readonly ExpenseCategory[],id:string)=>categories.find(c=>c.id===id)?.name;
export const categoryName=(categories:readonly ExpenseCategory[],id:string)=>nameIn(categories,id)??'A category that is missing';
export const categoryColour=(categories:readonly ExpenseCategory[],id:string):Colour=>categories.find(c=>c.id===id)?.colour??'slate';
// The first colour that no category has, or else one that the fewest have.
export const freeColour=(used:readonly Colour[]):Colour=>{const times=(colour:Colour)=>used.filter(c=>c===colour).length;return COLOURS.reduce((best,colour)=>times(colour)<times(best)?colour:best);};
// Those used last come first, and then the rest in their own order. A hidden one is not offered.
export function offered(categories:readonly ExpenseCategory[],earlier:readonly Expense[],list:readonly Expense[]):readonly ExpenseCategory[]{
 const shown=categories.filter(c=>!c.hidden),used=[...new Set([...earlier,...list].reverse().map(e=>e.category))];
 return [...used.flatMap(id=>shown.filter(c=>c.id===id)),...shown.filter(c=>!used.includes(c.id))];
}

export type Filter=Readonly<{query:string;category:string;type:string;method:string}>;
export const noFilter:Filter=Object.freeze({query:'',category:'',type:'',method:''});
export const isFiltered=(f:Filter)=>f.query.trim()!==''||f.category!==''||f.type!==''||f.method!=='';
export function matches(e:Expense,{query,category,type,method}:Filter,categories:readonly ExpenseCategory[]):boolean{
 if(category&&e.category!==category||type&&e.type!==type||method&&e.method!==method)return false;
 const words=query.toLocaleLowerCase('en').split(/\s+/).filter(Boolean);if(!words.length)return true;
 const text=[e.place,e.note,nameIn(categories,e.category)??'',TYPES[e.type],METHODS[e.method],typedAmount(e.paise),e.date].join('\n').toLocaleLowerCase('en');
 return words.every(word=>text.includes(word.replace(/^₹/,'').replace(/^(\d[\d,]*)(\.\d+)?$/,(_,whole:string,rest='')=>whole.replaceAll(',','')+rest)));
}
export type Sorting=Readonly<{by:Cell;down:boolean}>;
export const byDate:Sorting=Object.freeze({by:'date',down:false});
// Within a day those with a time come first, by that time, and the others after them as they were added.
const moment=({date,time}:Expense)=>date+(time||'~');
// Rows with the same value stay in the order of their dates and times.
export function sorted(list:readonly Expense[],{by,down}:Sorting,categories:readonly ExpenseCategory[]):readonly Expense[]{
 const words={category:(e:Expense)=>nameIn(categories,e.category)??'',type:(e:Expense)=>TYPES[e.type],method:(e:Expense)=>METHODS[e.method],place:(e:Expense)=>e.place||'\uffff',note:(e:Expense)=>e.note||'\uffff',date:moment};
 const compare=by==='amount'?(a:Expense,b:Expense)=>a.paise-b.paise:(a:Expense,b:Expense)=>{const x=words[by](a),y=words[by](b);return by==='date'?x<y?-1:x>y?1:0:x.localeCompare(y,'en',{sensitivity:'base'});};
 const dated=[...list].sort((a,b)=>moment(a)<moment(b)?-1:moment(a)>moment(b)?1:0);
 return dated.sort((a,b)=>down?compare(b,a):compare(a,b));
}

export type Sums=Readonly<{spent:number;aside:number}>;
// Savings are put aside and not spent.
export const sums=(list:readonly Expense[]):Sums=>list.reduce((t,e)=>e.type==='saving'?{...t,aside:t.aside+e.paise}:{...t,spent:t.spent+e.paise},{spent:0,aside:0});
const totalsBy=(list:readonly Expense[],key:(e:Expense)=>string)=>{const found=new Map<string,number>();for(const e of list)found.set(key(e),(found.get(key(e))??0)+e.paise);return found;};
export type CategoryTotal=Readonly<{id:string;name:string;colour:Colour;paise:number;before:number;limitPaise:number|null}>;
export type Summary=Readonly<{day:number|null;beforeDay:number|null;now:Sums;before:Sums;later:number;types:readonly Readonly<{type:'need'|'want';paise:number;before:number}>[];categories:readonly CategoryTotal[]}>;
// day: in the month that is still going on, both months count up to this day. Otherwise null, and both count
// whole. later: what is already entered for the days after it.
export function summary(month:string,today:string,list:readonly Expense[],earlier:readonly Expense[],categories:readonly ExpenseCategory[]):Summary{
 const day=monthOf(today)===month?Number(today.slice(8)):null,beforeDay=day===null?null:Math.min(day,daysIn(shiftMonth(month,-1)));
 const upTo=(entries:readonly Expense[],last:number|null)=>last===null?entries:entries.filter(e=>Number(e.date.slice(8))<=last);
 const ids=new Set(list.map(e=>e.id)),now=upTo(list,day),before=upTo(earlier.filter(e=>!ids.has(e.id)),beforeDay);
 const spent=(entries:readonly Expense[])=>entries.filter(e=>e.type!=='saving'),types=totalsBy(now,e=>e.type),typesBefore=totalsBy(before,e=>e.type),by=totalsBy(spent(now),e=>e.category),byBefore=totalsBy(spent(before),e=>e.category);
 const limits=new Map(categories.filter(c=>c.limitPaise!==null&&!c.hidden&&c.type!=='saving').map(c=>[c.id,c.limitPaise]));
 const rows=[...new Set([...by.keys(),...byBefore.keys(),...limits.keys()])].map(id=>({id,name:categoryName(categories,id),colour:categoryColour(categories,id),paise:by.get(id)??0,before:byBefore.get(id)??0,limitPaise:limits.get(id)??null}));
 return {day,beforeDay,now:sums(now),before:sums(before),later:sums(list).spent-sums(now).spent,types:(['need','want'] as const).map(type=>({type,paise:types.get(type)??0,before:typesBefore.get(type)??0})),categories:rows.sort((a,b)=>b.paise-a.paise||b.before-a.before||a.name.localeCompare(b.name))};
}

// Bills are read where they are and never copied. on: the day a payment was marked as paid.
export const billsPaid=({bills}:BillsDocument,month:string)=>bills.reduce((sum,{paid})=>sum+paid.reduce((n,[,paise,on])=>monthOf(on)===month?n+paise:n,0),0);
export function likeABill({bills}:BillsDocument,{paise,date}:Expense):string|null{
 return bills.find(({paid})=>paid.some(([,amount,on])=>amount===paise&&Math.abs(daysBetween(on,date))<=3))?.name??null;
}

// Two devices can change the categories. Only what this person changed is put over what is saved there. Null when
// both changed the same thing in different ways.
export function mergedCategories(saved:readonly ExpenseCategory[],opened:readonly ExpenseCategory[],typed:readonly ExpenseCategory[],insist=false):readonly ExpenseCategory[]|null{
 let clash=false;
 const merge=(mine:ExpenseCategory):ExpenseCategory=>{
  const was=opened.find(c=>c.id===mine.id),there=saved.find(c=>c.id===mine.id);if(!was||!there)return mine;
  const pick=<K extends 'name'|'type'|'limitPaise'|'hidden'|'colour'>(key:K):ExpenseCategory[K]=>{if(mine[key]===was[key])return there[key];if(there[key]!==was[key]&&there[key]!==mine[key])clash=true;return mine[key];};
  return {id:mine.id,name:pick('name'),type:pick('type'),limitPaise:pick('limitPaise'),hidden:pick('hidden'),colour:pick('colour')};
 };
 const merged=[...typed.map(merge),...saved.filter(c=>!typed.some(({id})=>id===c.id))];
 return clash&&!insist?null:merged;
}
export const startingCategories=STARTERS;
