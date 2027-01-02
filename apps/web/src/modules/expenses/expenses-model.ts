import {addDays,daysBetween,looksLikeCardNumber,type BillsDocument} from '../../../../../packages/shared-core/bills';
import {parseQuantity} from '../../../../../packages/shared-core/outings';
import {AS_LAST,COLOURS,daysIn,entryOf,EXPENSE_LIMITS,isMonth,ME,monthOfEntries,START_LISTS,STARTERS,type Colour,type ExpenseCategory,type ExpenseDefaults,type ExpenseLists,type ExpensesMonth,type ListEntry,type ListName,type SpendType,type WhatEntry} from '../../../../../packages/shared-core/expenses';
import {showClock,splitClock} from '../../core/clock-time';
import {dayMonth,fullDate,rupees,typedAmount} from '../bills/bills-model';
// Expenses: everything the page works out, without a clock or storage.
export const TYPES:Readonly<Record<SpendType,string>>={need:'Need',want:'Want',saving:'Saving'};
// What the owner keeps: the categories and the lists that an expense is filled in from.
export type Owned=Readonly<{categories:readonly ExpenseCategory[];lists:ExpenseLists}>;
export const startingSettings:Owned={categories:STARTERS,lists:START_LISTS};
export const TYPE_COLOURS:Readonly<Record<SpendType,Colour>>={need:'indigo',want:'ochre',saving:'green'};
// One expense on the page. Its date says which month holds it.
// time: HH:MM, or '' when it was not given. what: what it was for, or ''. quantity: null when it was not given. method and payer: ids in the owner's lists.
export type Expense=Readonly<{id:string;date:string;time:string;paise:number;what:string;quantity:number|null;unit:string;place:string;category:string;type:SpendType;method:string;payer:string;note:string}>;
export const monthOf=(date:string)=>date.slice(0,7);
export const expensesOf=({month,entries}:ExpensesMonth):readonly Expense[]=>entries.map(([id,day,paise,place,category,type,method,note,time,what='',payer=ME,quantity=null,unit=''])=>({id,date:month+'-'+String(day).padStart(2,'0'),time,paise,what,quantity,unit,place,category,type,method,payer,note}));
export const monthContent=(month:string,list:readonly Expense[]):ExpensesMonth=>monthOfEntries(month,list.map(e=>entryOf([e.id,Number(e.date.slice(8)),e.paise,e.place,e.category,e.type,e.method,e.note,e.time],e.what,e.payer,e.quantity,e.unit)));
export const sameExpense=(a:Expense|null,b:Expense|null)=>a===b||a!==null&&b!==null&&a.id===b.id&&a.date===b.date&&a.time===b.time&&a.paise===b.paise&&a.what===b.what&&a.quantity===b.quantity&&a.unit===b.unit&&a.place===b.place&&a.category===b.category&&a.type===b.type&&a.method===b.method&&a.payer===b.payer&&a.note===b.note;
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
export type Column='date'|'time'|'amount'|'what'|'quantity'|'place'|'category'|'type'|'method'|'payer'|'note';
export type RowText=Readonly<Record<Column,string>>;
export type RowErrors=Readonly<Partial<Record<Column,string>>>;
export const COLUMNS:readonly Column[]=['date','time','amount','what','quantity','place','category','type','method','payer','note'];
// The cells of a row. The time stands in the cell of the date.
export type Cell=Exclude<Column,'time'>;
export const CELLS:readonly Cell[]=COLUMNS.filter((column):column is Cell=>column!=='time');
// Who paid has a column only once somebody else can have.
export const cellsWith=(payer:boolean)=>payer?CELLS:CELLS.filter(column=>column!=='payer');
export const COLUMN_NAMES:Readonly<Record<Column,string>>={date:'Date',time:'Time',amount:'Amount',what:'What',quantity:'Quantity',place:'Where',category:'Category',type:'Type',method:'Paid with',payer:'Paid by',note:'Note'};
// A quantity is one text, such as "2" or "1.5 kg". Excel can write 100000 as 1E+05, which is not 1 with the unit "E+05".
export const quantityText=({quantity,unit}:Readonly<{quantity:number|null;unit:string}>)=>quantity===null?'':[quantity,unit].filter(Boolean).join(' ');
export function readQuantity(typed:string):Readonly<{quantity:number;unit:string}>|null{
 const m=/^([\d.,]+)(?!e[+-]?\d)\s*(\p{L}.*)?$/iu.exec(spaced(typed)),quantity=m&&parseQuantity(m[1]!),unit=m?.[2]??'';
 return quantity&&unit.length<=EXPENSE_LIMITS.unit?{quantity,unit}:null;
}
// Offered behind a number. Any other unit can be typed.
export const UNITS=['kg','g','litre','ml','pack','piece','dozen','bottle','box'] as const;
// A number alone or with a unit that is offered, also as "packs" or "KG". "7 Eleven" is a shop.
export const isPlainQuantity=(typed:string)=>{const unit=readQuantity(typed)?.unit.toLowerCase();return unit!==undefined&&(unit===''||[...UNITS,'l','ltr','pc','pkt','packet','nos','no'].some(u=>unit===u||unit===u+'s'||unit===u+'es'));};
// The units of earlier expenses, the one used last first.
export const usedUnits=(list:readonly Expense[])=>[...new Set([...list].reverse().map(e=>e.unit).filter(Boolean))];
// The units that go with the number that is typed, those used last first.
export function offeredQuantities(typed:string,used:readonly string[]):readonly string[]{
 const number=/^[\d.,]+/.exec(typed.trim())?.[0];return number&&parseQuantity(number)?once([...used,...UNITS]).map(unit=>number+' '+unit):[];
}
export const unknownText=(typed:string)=>'?'+typed;
export const isUnknown=(typed:string)=>typed.startsWith('?');
export const textOf=(e:Expense):RowText=>({date:e.date,time:e.time,amount:typedAmount(e.paise),what:e.what,quantity:quantityText(e),place:e.place,category:e.category,type:e.type,method:e.method,payer:e.payer,note:e.note});
// What a new row is filled in with does not count: only what the person typed, pasted or chose.
export const isFilled=({text,chosen}:Readonly<{text:RowText;chosen:Chosen}>)=>[text.time,text.amount,text.quantity,text.note].some(x=>x.trim()!=='')||(['what','place','category'] as const).some(column=>chosen.includes(column)&&text[column].trim()!=='')||[text.date,text.type,text.method,text.payer].some(isUnknown);
// Commas only between thousands, so that "1,5" is refused and never becomes 15.
export function readAmount(typed:string):number|null{
 const text=typed.trim().replace(/^(?:₹|rs\.?|inr)\s*/i,''),m=/^(\d{1,8}|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.(\d{1,2}))?$/.exec(text);if(!m)return null;
 const paise=Number(m[1]!.replaceAll(',',''))*100+Number((m[2]??'').padEnd(2,'0'));
 return paise>0&&paise<=EXPENSE_LIMITS.paise?paise:null;
}
export const isDate=(text:string)=>/^\d{4}-\d{2}-\d{2}$/.test(text)&&isMonth(monthOf(text))&&Number(text.slice(8))>=1&&Number(text.slice(8))<=daysIn(monthOf(text));
const has=<K extends string>(map:Readonly<Record<K,string>>,key:string):key is K=>Object.hasOwn(map,key);
const spaced=(typed:string)=>typed.replace(/[\p{Cc}\p{Cs}\s]+/gu,' ').trim();
// Whether a name shows anything. Joiners are fine inside one, as Indian scripts and emoji need them. Only asked where a
// name is typed: one that is saved already always opens.
export const isVisible=(name:string)=>/[^\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cs}\p{Z}\s\u2800]/u.test(name);
const NO_CARD='That looks like a card or account number. Please leave it out.';
const notKnown=(typed:string,what:string)=>'“'+typed.slice(1)+'” is not '+what+'.';
export function readRow(text:RowText,categories:readonly ExpenseCategory[],id:string):Readonly<{expense:Expense|null;errors:RowErrors}>{
 const errors:Partial<Record<Column,string>>={},paise=readAmount(text.amount),item=spaced(text.what),much=readQuantity(text.quantity),place=spaced(text.place),note=spaced(text.note),chosen=categories.find(c=>c.id===text.category),type=text.type||chosen?.type||'need',method=text.method||START_LISTS.methods[0]!.id,payer=text.payer||ME;
 if(!isDate(text.date))errors.date=isUnknown(text.date)?notKnown(text.date,'a date this page is sure about. Choose it'):'Choose a date.';
 if(text.time&&!splitClock(text.time))errors.time=notKnown(text.time,'a time this page is sure about. Choose it, or clear it');
 if(paise===null)errors.amount=text.amount.trim()?'Enter an amount above 0, like 1,250 or 99.50.':'Enter an amount.';
 if(!text.category)errors.category='Choose a category.';else if(isUnknown(text.category))errors.category=notKnown(text.category,'one of your categories');
 if(!has(TYPES,type))errors.type=notKnown(type,'Need, Want or Saving');
 // An id that is not in the lists here is kept: another device may have just added it.
 if(isUnknown(method))errors.method=notKnown(method,'one of your payment methods');
 if(isUnknown(payer))errors.payer=notKnown(payer,'one of your people');
 if(text.quantity.trim()&&!much)errors.quantity='Enter a number, and a unit if you like: 2, or 1.5 kg.';else if(looksLikeCardNumber(text.quantity))errors.quantity=NO_CARD;
 for(const [column,what,line] of [['what','What it was for',item],['place','A place',place],['note','A note',note]] as const){
  if(line.length>EXPENSE_LIMITS[column])errors[column]=what+' can have up to '+EXPENSE_LIMITS[column]+' letters. This one has '+line.length+'.';else if(looksLikeCardNumber(line))errors[column]=NO_CARD;
 }
 return {errors,expense:Object.keys(errors).length||paise===null||!has(TYPES,type)?null:{id,date:text.date,time:text.time,paise,what:item,quantity:much?.quantity??null,unit:much?.unit??'',place,category:text.category,type,method,payer,note}};
}
// The type follows the category until the person has chosen another one.
export function withCell(text:RowText,column:Column,value:string,categories:readonly ExpenseCategory[]):RowText{
 const next={...text,[column]:value};if(column!=='category')return next;
 const typeOf=(id:string)=>categories.find(c=>c.id===id)?.type;
 return text.type===''||text.type===typeOf(text.category)?{...next,type:typeOf(value)??''}:next;
}
// What earlier expenses tell about a new one. places: the one used last first. whats: the same, for each category.
export type Known=Readonly<{places:readonly string[];whats:readonly Readonly<{name:string;category:string}>[];latest:ReadonlyMap<string,Expense>}>;
const plain=(typed:string)=>spaced(typed).toLocaleLowerCase('en'),AT='at',FOR='for',BOTH='both',IN='in';
const under=(...parts:readonly string[])=>parts.map(plain).join('\n');
export const NOTHING_KNOWN:Known={places:[],whats:[],latest:new Map()};
export function known(list:readonly Expense[]):Known{
 const latest=new Map<string,Expense>(),put=(key:string,e:Expense)=>{latest.delete(key);latest.set(key,e);};
 for(const e of [...list].sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0)){
  if(e.place)put(under(AT,e.place),e);if(e.what){put(under(FOR,e.what),e);put(under(IN,e.category,e.what),e);if(e.place)put(under(BOTH,e.place,e.what),e);}
 }
 const newest=[...latest].reverse(),all=(kind:string)=>newest.filter(([key])=>key.startsWith(kind+'\n')).map(([,e])=>e);
 return {latest,places:all(AT).map(e=>e.place),whats:all(IN).map(e=>({name:e.what,category:e.category}))};
}
// Everything that a row is filled in from. last: the expense that was entered last.
export type Filling=Owned&Readonly<{known:Known;last:Expense|null}>;
// chosen: what the person set, which nothing else changes. The other four are worked out again at each change, so they
// go back when a place turns out to be another one.
export type Chosen=readonly ('what'|'place'|'category'|'method'|'payer')[];
export const ALL_CHOSEN:Chosen=['what','place','category','method','payer'];
const isChoice=(column:Column):column is Chosen[number]=>ALL_CHOSEN.some(x=>x===column);
// Where a method or a person came from. last: as at that place, for that What, or last time.
export type Source='chosen'|'default'|'last'|'start';
const shownIn=<T extends ListEntry>(list:readonly T[],id:string|undefined)=>list.find(e=>e.id===id&&!e.hidden);
// The category of a What that stands in only one, in the owner's list and in what was used.
function onlyCategory(what:string,{categories,lists,known:{whats}}:Filling):string|undefined{
 const name=plain(what);if(!name)return undefined;
 const found=new Set([...lists.whats.filter(w=>!w.hidden),...whats].filter(w=>plain(w.name)===name&&shownIn(categories,w.category)).map(w=>w.category));
 return found.size===1?[...found][0]:undefined;
}
// Who wins: what the person chose, then the owner's fixed default, then what was used at that place or for that What
// last time, and then what was used last. What, where and the category stay empty unless the owner chose a default. Only
// a category is also taken from a known place or What. A What that the person chose and that belongs to one category
// says more than the default category.
export function filled(text:RowText,chosen:Chosen,from:Filling):Readonly<{text:RowText;method:Source;payer:Source}>{
 const {categories,lists,known:{latest},last}=from,{defaults}=lists,own=(column:Chosen[number])=>chosen.includes(column),category=(id:string|undefined)=>categories.find(c=>c.id===id&&!c.hidden)?.id;
 const before=(place:string,what:string)=>[place&&what&&latest.get(under(BOTH,place,what)),place&&latest.get(under(AT,place)),what&&latest.get(under(FOR,what))].filter((e):e is Expense=>!!e);
 let now=text;
 if(!own('place'))now={...now,place:defaults.place===AS_LAST?(own('what')?before('',now.what)[0]:null)?.place||last?.place||'':shownIn(lists.places,defaults.place)?.name??''};
 if(!own('category')){
  const found=(own('what')?onlyCategory(now.what,from):undefined)??category(defaults.category)??before(now.place,own('what')?now.what:'').map(e=>category(e.category)).find(Boolean)??(defaults.category===AS_LAST?category(last?.category):undefined);
  now=withCell(now,'category',found??'',categories);
 }
 if(!own('what')){
  const start=defaults.whats.find(([id])=>id===now.category)?.[1],used=()=>[...latest.values()].filter(e=>e.what&&e.category===now.category).reduce<Expense|null>((top,e)=>top&&top.date>e.date?top:e,null);
  now={...now,what:start===AS_LAST?used()?.what??'':shownIn(lists.whats.filter(w=>w.category===now.category),start)?.name??''};
 }
 const near=before(now.place,now.what);
 const pick=(column:'method'|'payer',list:readonly ListEntry[]):Source=>{
  if(own(column))return 'chosen';
  const fixed=shownIn(list,defaults[column])?.id,used=fixed===undefined?[...near,last].map(e=>shownIn(list,e?.[column])?.id).find(Boolean):undefined;
  now={...now,[column]:fixed??used??(list.find(e=>!e.hidden)??list[0]!).id};return fixed?'default':used?'last':'start';
 };
 const method=pick('method',lists.methods),payer=pick('payer',lists.payers);
 return {text:now,method,payer};
}
export function withChoice(text:RowText,chosen:Chosen,column:Column,value:string,from:Filling):Readonly<{text:RowText;chosen:Chosen}>{
 const next=withCell(text,column,value,from.categories),picked=isChoice(column)&&!chosen.includes(column)?[...chosen,column]:chosen;
 return {text:filled(next,picked,from).text,chosen:picked};
}
// A new name that is still typed in "Add new" of the form, for each of the two that are chosen by id.
export type Adding=Readonly<Partial<Record<'method'|'payer',string>>>;
export type Entering=Readonly<{text:RowText;chosen:Chosen;adding:Adding}>;
// The last action wins: a choice drops the name that is typed for the same field. Until then that name is what is saved,
// so no entry of the list is marked beside it.
export function withPick({text,chosen,adding}:Entering,column:Column,value:string,from:Filling):Entering{
 return {...withChoice(text,chosen,column,value,from),adding:Object.fromEntries(Object.entries(adding).filter(([key])=>key!==column))};
}
export const marked=({text,adding}:Pick<Entering,'text'|'adding'>,column:keyof Adding)=>adding[column]?.trim()?'':text[column];
export const lastOf=(list:readonly Expense[],earlier:readonly Expense[])=>list.at(-1)??earlier.at(-1)??null;
export const NO_TEXT:RowText={date:'',time:'',amount:'',what:'',quantity:'',place:'',category:'',type:'',method:'',payer:'',note:''};
// What a new row starts with. typed: the date of the row entered last.
export function emptyRow(month:string,today:string,typed:string|null,list:readonly Expense[],from:Filling):RowText{
 const last=list.reduce((top,e)=>e.date>top?e.date:top,month+'-01'),date=typed!==null&&monthOf(typed)===month?typed:monthOf(today)===month?today:last;
 return filled({...NO_TEXT,date},[],from).text;
}
// What the form holds, in plain words, and what Save still needs. Names that are still being typed count, as Save takes them.
export function inWords({text,adding}:Pick<Entering,'text'|'adding'>,{categories,lists}:Owned,today:string):Readonly<{said:string;needs:string}>{
 const much=readQuantity(text.quantity),what=[spaced(text.what),much&&'('+quantityText(much)+')'].filter(Boolean).join(' '),place=spaced(text.place),paise=readAmount(text.amount),{date}=text;
 const day=date===today?'today':date===addDays(today,-1)?'yesterday':isDate(date)?'on '+(date.slice(0,4)===today.slice(0,4)?dayMonth:fullDate)(date):'';
 const when=[day,text.time&&clockText(text.time)].filter(Boolean).join(' at '),said=[[what,place&&'at '+place].filter(Boolean).join(' '),text.category&&categoryName(categories,text.category),[paise===null?'':rupees(paise),when].filter(Boolean).join(' '),'paid by '+(spaced(adding.payer??'')||payerName(lists,text.payer))+' with '+(spaced(adding.method??'')||methodName(lists,text.method))].filter(Boolean).join(', ');
 return {said:said.charAt(0).toLocaleUpperCase('en')+said.slice(1)+'.',needs:[!text.category&&'a category',paise===null&&'an amount'].filter(Boolean).join(' and ')};
}
// What pasted cells are put into: what was not pasted is not made up from a default.
export const bare=(text:RowText):RowText=>({...text,what:'',place:'',category:'',type:''});

// What a key does in one cell of the row that is edited. column: null on the delete button, which a saved or filled row
// has after its last cell. last: the row at the end, which makes a new one once something is in it, and then the cell
// where that one starts is named. 'done': the row is finished. Null: the key does what it does everywhere else.
export function keyStep({column,last,filled}:Readonly<{column:Cell|null;last:boolean;filled:boolean}>,{key,shiftKey}:Readonly<{key:string;shiftKey:boolean}>):Cell|'done'|null{
 // After a new row the next one is typed from its amount, because its date is filled in.
 if(key==='Enter')return column===null?null:!last?'done':filled?'amount':null;
 return key==='Tab'&&!shiftKey&&column===null&&last&&filled?'date':null;
}

const nameIn=(categories:readonly ExpenseCategory[],id:string)=>categories.find(c=>c.id===id)?.name;
export const categoryName=(categories:readonly ExpenseCategory[],id:string)=>nameIn(categories,id)??'A category that is missing';
const listedName=(list:readonly ListEntry[],id:string)=>list.find(e=>e.id===id)?.name;
// An id that is not in the list here stays as it is in the expense, and the page says so.
export const methodName=({methods}:ExpenseLists,id:string)=>listedName(methods,id)??'A method that is missing';
export const payerName=({payers}:ExpenseLists,id:string)=>listedName(payers,id)??'A person who is missing';
// The entry with this name. whats: only those of the category.
export const entryNamed=<T extends ListEntry>(list:readonly T[],name:string):T|undefined=>list.find(e=>plain(e.name)===plain(name));
export const whatsIn=(lists:ExpenseLists,category:string)=>lists.whats.filter(w=>w.category===category);
// The What chips of the form: the list and then what was used last, of one category or, without one, of all. An entry
// that the owner hid is not offered because it was used.
export function whatChoices({categories,lists,known:{whats}}:Filling,category:string):readonly string[]{
 const within=(w:{category:string})=>category?w.category===category:!!shownIn(categories,w.category),mine=lists.whats.filter(within);
 return once([...mine.filter(w=>!w.hidden),...whats.filter(w=>within(w)&&!mine.some(m=>m.hidden&&m.category===w.category&&plain(m.name)===plain(w.name)))].map(w=>w.name));
}
// A few of a list for the form: the ones used most, in the owner's order, and always the one that is chosen.
export function fewOf<T extends ListEntry>(list:readonly T[],used:readonly string[],most:number,on:string,key:(entry:T)=>string=e=>e.id):readonly T[]{
 const times=new Map<string,number>();for(const x of used)times.set(x,(times.get(x)??0)+1);
 const shown=list.filter(e=>!e.hidden||key(e)===on);
 // A button for only one more would take the room of that one.
 if(shown.length<=most+1)return shown;
 const top=[...shown].sort((a,b)=>(times.get(key(b))??0)-(times.get(key(a))??0)).slice(0,most);
 return shown.filter(e=>top.includes(e)||key(e)===on);
}
// Names used at least this often that are not in the list, the most used first.
export function notListed(used:readonly string[],list:readonly ListEntry[],least:number):readonly string[]{
 const times=new Map<string,{name:string;n:number}>();for(const name of used)if(name){const at=times.get(plain(name));times.set(plain(name),{name,n:(at?.n??0)+1});}
 return [...times.values()].filter(({name,n})=>n>=least&&!entryNamed(list,name)).sort((a,b)=>b.n-a.n).slice(0,8).map(({name})=>name);
}
// Offered for Transport until the owner has a list of their own.
export const WHAT_STARTERS:ReadonlyMap<string,readonly string[]>=new Map([['tra',['Metro','Bus','Auto','Cab','Train','Fuel','Parking']]]);
const once=(names:readonly string[])=>{const seen=new Set<string>();return names.filter(name=>!seen.has(plain(name))&&seen.add(plain(name)));};
// What a field suggests while it is typed: the list, and then what was used last.
export const offeredWhats=({lists,known:{whats}}:Filling,category:string)=>once([...lists.whats.filter(w=>!w.hidden&&(w.category===category||!category)).map(w=>w.name),...whats.filter(w=>w.category===category||!category).map(w=>w.name),...WHAT_STARTERS.get(category)??[]]);
export const offeredPlaces=({lists,known:{places}}:Filling)=>once([...lists.places.filter(p=>!p.hidden).map(p=>p.name),...places]);
// Those of the names that have every typed word in them. Those that begin with the text come first.
export function suggested(names:readonly string[],typed:string):readonly string[]{
 const text=plain(typed),words=text.split(' '),found=text?names.filter(name=>words.every(word=>plain(name).includes(word))):names,first=(name:string)=>plain(name).startsWith(text);
 return [...found.filter(first),...found.filter(name=>!first(name))];
}
// A name that is added while an expense is entered. category: only for a What.
export type NewName=Readonly<{list:ListName;id:string;name:string;category:string}>;
// A new entry gets its id from a hash of its name. The same entry made on a phone and on a laptop is then one entry, and
// a name that got lost comes back for its expenses when it is added again.
function idFrom(text:string):string{
 let a=0xdeadbeef,b=0x41c6ce57;
 for(const c of text){const code=c.codePointAt(0)!;a=Math.imul(a^code,2654435761);b=Math.imul(b^code,1597334677);}
 a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909);b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909);
 return 'n'+(4294967296*(2097151&b)+(a>>>0)).toString(36);
}
// Another entry may have had this name once and be called something else now.
export function newName(lists:ExpenseLists,list:ListName,typed:string,category=''):NewName{
 const name=spaced(typed);let id='';for(let i=1;!id||lists[list].some(e=>e.id===id);i++)id=idFrom(list+'\n'+category+'\n'+plain(name)+(i>1?'\n'+i:''));
 return {list,id,name,category};
}
// The lists with the names that wait to be added. One that is there is only shown again.
export const withNames=(lists:ExpenseLists,names:readonly NewName[]):ExpenseLists=>names.reduce((now,{list,id,name,category})=>{
 const there=now[list] as readonly ListEntry[],entry:ListEntry|WhatEntry=list==='whats'?{id,name,hidden:false,category}:{id,name,hidden:false};
 return {...now,[list]:there.some(e=>e.id===id)?there.map(e=>e.id===id&&e.hidden?{...e,hidden:false}:e):[...there,entry]};
},lists);
const MOST:Readonly<Record<ListName,number>>={methods:EXPENSE_LIMITS.methods,payers:EXPENSE_LIMITS.payers,places:EXPENSE_LIMITS.places,whats:EXPENSE_LIMITS.whats};
// The lists with the name that is typed in the field at the end of one, or why it can't be added. category: only for a What.
export function withTyped(lists:ExpenseLists,list:ListName,typed:string,category=''):ExpenseLists|string{
 const name=spaced(typed);if(!name)return lists;if(!isVisible(name))return 'Type a name.';
 const there=entryNamed(list==='whats'?whatsIn(lists,category):lists[list],name);
 if(there)return there.hidden?{...lists,[list]:(lists[list] as readonly ListEntry[]).map(e=>e===there?{...e,hidden:false}:e)}:'“'+there.name+'” is in this list already.';
 if(looksLikeCardNumber(name))return 'That looks like a card or account number. Please leave it out.';
 return lists[list].length>=MOST[list]?'This list is full. Rename an entry that you no longer need.':withNames(lists,[newName(lists,list,name,list==='whats'?category:'')]);
}
export const categoryColour=(categories:readonly ExpenseCategory[],id:string):Colour=>categories.find(c=>c.id===id)?.colour??'slate';
// The first colour that no category has, or else one that the fewest have.
export const freeColour=(used:readonly Colour[]):Colour=>{const times=(colour:Colour)=>used.filter(c=>c===colour).length;return COLOURS.reduce((best,colour)=>times(colour)<times(best)?colour:best);};
// Those used last come first, and then the rest in their own order. A hidden one is not offered.
export function offered(categories:readonly ExpenseCategory[],earlier:readonly Expense[],list:readonly Expense[]):readonly ExpenseCategory[]{
 const shown=categories.filter(c=>!c.hidden),used=[...new Set([...earlier,...list].reverse().map(e=>e.category))];
 return [...used.flatMap(id=>shown.filter(c=>c.id===id)),...shown.filter(c=>!used.includes(c.id))];
}

export type Filter=Readonly<{query:string;category:string;type:string;method:string;payer:string}>;
export const noFilter:Filter=Object.freeze({query:'',category:'',type:'',method:'',payer:''});
export const isFiltered=(f:Filter)=>f.query.trim()!==''||f.category!==''||f.type!==''||f.method!==''||f.payer!=='';
export function matches(e:Expense,{query,category,type,method,payer}:Filter,{categories,lists}:Owned):boolean{
 if(category&&e.category!==category||type&&e.type!==type||method&&e.method!==method||payer&&e.payer!==payer)return false;
 const words=query.toLocaleLowerCase('en').split(/\s+/).filter(Boolean);if(!words.length)return true;
 // "Me" would find nearly everything. The filter for who paid finds those.
 const text=[e.what,quantityText(e),e.place,e.note,nameIn(categories,e.category)??'',TYPES[e.type],methodName(lists,e.method),e.payer===ME?'':payerName(lists,e.payer),typedAmount(e.paise),e.date].join('\n').toLocaleLowerCase('en');
 return words.every(word=>text.includes(word.replace(/^₹/,'').replace(/^(\d[\d,]*)(\.\d+)?$/,(_,whole:string,rest='')=>whole.replaceAll(',','')+rest)));
}
export type Sorting=Readonly<{by:Cell;down:boolean}>;
export const byDate:Sorting=Object.freeze({by:'date',down:false});
// Within a day those with a time come first, by that time, and the others after them as they were added.
const moment=({date,time}:Expense)=>date+(time||'~');
// Rows with the same value stay in the order of their dates and times.
export function sorted(list:readonly Expense[],{by,down}:Sorting,{categories,lists}:Owned):readonly Expense[]{
 const words={category:(e:Expense)=>nameIn(categories,e.category)??'',type:(e:Expense)=>TYPES[e.type],method:(e:Expense)=>methodName(lists,e.method),payer:(e:Expense)=>payerName(lists,e.payer),what:(e:Expense)=>e.what||'\uffff',place:(e:Expense)=>e.place||'\uffff',note:(e:Expense)=>e.note||'\uffff',date:moment};
 const compare=by==='amount'?(a:Expense,b:Expense)=>a.paise-b.paise:by==='quantity'?(a:Expense,b:Expense)=>(a.quantity??Infinity)===(b.quantity??Infinity)?0:(a.quantity??Infinity)-(b.quantity??Infinity):(a:Expense,b:Expense)=>{const x=words[by](a),y=words[by](b);return by==='date'?x<y?-1:x>y?1:0:x.localeCompare(y,'en',{sensitivity:'base'});};
 const dated=[...list].sort((a,b)=>moment(a)<moment(b)?-1:moment(a)>moment(b)?1:0);
 return dated.sort((a,b)=>down?compare(b,a):compare(a,b));
}

export type Sums=Readonly<{spent:number;aside:number}>;
// Savings are put aside and not spent.
export const sums=(list:readonly Expense[]):Sums=>list.reduce((t,e)=>e.type==='saving'?{...t,aside:t.aside+e.paise}:{...t,spent:t.spent+e.paise},{spent:0,aside:0});
const totalsBy=(list:readonly Expense[],key:(e:Expense)=>string)=>{const found=new Map<string,number>();for(const e of list)found.set(key(e),(found.get(key(e))??0)+e.paise);return found;};
// In an order by date the rows of a day stand under a row of their own, which closes and opens the day.
export const isDaily=({by}:Sorting)=>by==='date';
// How much of a long list is drawn: at least as many rows as asked, from its end or its start, on to the last one that
// has to be seen. Days are never cut, so that what is below a day is what its row counts.
export function drawnOf(found:readonly Expense[],most:number,{end,daily,needed}:Readonly<{end:boolean;daily:boolean;needed:(e:Expense)=>boolean}>):readonly Expense[]{
 const list=end?[...found].reverse():found;let n=Math.max(Math.min(most,list.length),list.reduce((last,e,i)=>needed(e)?i+1:last,0));
 while(daily&&n>0&&n<list.length&&list[n]!.date===list[n-1]!.date)n++;
 return end?found.slice(found.length-n):found.slice(0,n);
}
// shown: the rows below the day. A closed one keeps those that are in use or unfinished. count and sum: what was found on that day.
export type Day=Readonly<{date:string;open:boolean;shown:readonly Expense[];count:number;sum:Sums}>;
export const daysOf=(drawn:readonly Expense[],hits:readonly Expense[],closed:ReadonlySet<string>,stays:(e:Expense)=>boolean):readonly Day[]=>[...new Set(drawn.map(e=>e.date))].map(date=>{
 const open=!closed.has(date),here=hits.filter(e=>e.date===date);
 return {date,open,shown:drawn.filter(e=>e.date===date&&(open||stays(e))),count:here.length,sum:sums(here)};
});
// The days that a change puts something new in. They open, so that it is seen.
export const daysReached=(changes:readonly Change[]):readonly string[]=>changes.flatMap(({was,now})=>now&&now.date!==was?.date?[now.date]:[]);
export type CategoryTotal=Readonly<{id:string;name:string;colour:Colour;paise:number;before:number;limitPaise:number|null}>;
export type Summary=Readonly<{day:number|null;beforeDay:number|null;now:Sums;before:Sums;later:number;types:readonly Readonly<{type:'need'|'want';paise:number;before:number}>[];categories:readonly CategoryTotal[];payers:readonly Readonly<{id:string;paise:number}>[]}>;
// payers: who paid what was spent, whoever it was counts in every total. day: in the month that is still going on, both months count up to this day. Otherwise null, and both count
// whole. later: what is already entered for the days after it.
export function summary(month:string,today:string,list:readonly Expense[],earlier:readonly Expense[],categories:readonly ExpenseCategory[]):Summary{
 const day=monthOf(today)===month?Number(today.slice(8)):null,beforeDay=day===null?null:Math.min(day,daysIn(shiftMonth(month,-1)));
 const upTo=(entries:readonly Expense[],last:number|null)=>last===null?entries:entries.filter(e=>Number(e.date.slice(8))<=last);
 const ids=new Set(list.map(e=>e.id)),now=upTo(list,day),before=upTo(earlier.filter(e=>!ids.has(e.id)),beforeDay);
 const spent=(entries:readonly Expense[])=>entries.filter(e=>e.type!=='saving'),types=totalsBy(now,e=>e.type),typesBefore=totalsBy(before,e=>e.type),by=totalsBy(spent(now),e=>e.category),byBefore=totalsBy(spent(before),e=>e.category);
 const limits=new Map(categories.filter(c=>c.limitPaise!==null&&!c.hidden&&c.type!=='saving').map(c=>[c.id,c.limitPaise]));
 const rows=[...new Set([...by.keys(),...byBefore.keys(),...limits.keys()])].map(id=>({id,name:categoryName(categories,id),colour:categoryColour(categories,id),paise:by.get(id)??0,before:byBefore.get(id)??0,limitPaise:limits.get(id)??null}));
 return {day,beforeDay,payers:[...totalsBy(spent(now),e=>e.payer)].map(([id,paise])=>({id,paise})),now:sums(now),before:sums(before),later:sums(list).spent-sums(now).spent,types:(['need','want'] as const).map(type=>({type,paise:types.get(type)??0,before:typesBefore.get(type)??0})),categories:rows.sort((a,b)=>b.paise-a.paise||b.before-a.before||a.name.localeCompare(b.name))};
}

// Bills are read where they are and never copied. on: the day a payment was marked as paid.
export const billsPaid=({bills}:BillsDocument,month:string)=>bills.reduce((sum,{paid})=>sum+paid.reduce((n,[,paise,on])=>monthOf(on)===month?n+paise:n,0),0);
export function likeABill({bills}:BillsDocument,{paise,date}:Expense):string|null{
 return bills.find(({paid})=>paid.some(([,amount,on])=>amount===paise&&Math.abs(daysBetween(on,date))<=3))?.name??null;
}

// Two devices can change the settings. Only what this person changed is put over what is saved there, and no entry of
// either is dropped. Null when both changed the same thing in different ways.
export function mergedSettings(saved:Owned,opened:Owned,typed:Owned,insist=false):Owned|null{
 let clash=false;
 const pick=<T,>(there:T,was:T,mine:T):T=>{if(mine===was)return there;if(there!==was&&there!==mine)clash=true;return mine;};
 function joined<T extends Readonly<{id:string}>>(there:readonly T[],was:readonly T[],mine:readonly T[]):readonly T[]{
  const one=(now:T):T=>{
   const before=was.find(x=>x.id===now.id),other=there.find(x=>x.id===now.id);if(!before||!other)return other??now;
   return Object.fromEntries(Object.keys(now).map(key=>[key,pick(other[key as keyof T],before[key as keyof T],now[key as keyof T])])) as unknown as T;
  };
  // The order is only mine when I changed it.
  const moved=was.map(x=>x.id).join()!==mine.filter(x=>was.some(({id})=>id===x.id)).map(x=>x.id).join(),[first,rest]=moved?[mine,there]:[there,mine];
  return [...first,...rest.filter(x=>!first.some(({id})=>id===x.id))].map(x=>{const now=mine.find(({id})=>id===x.id);return now?one(now):x;});
 }
 const a=saved.lists,b=opened.lists,c=typed.lists,field=(key:Exclude<keyof ExpenseDefaults,'whats'>)=>pick(a.defaults[key],b.defaults[key],c.defaults[key]);
 const start=({defaults}:ExpenseLists,category:string)=>defaults.whats.find(([id])=>id===category)?.[1]??'';
 const whats=[...new Set([a,c].flatMap(({defaults})=>defaults.whats.map(([id])=>id)))].map(id=>[id,pick(start(a,id),start(b,id),start(c,id))] as const).filter(([,what])=>what!=='');
 const merged:Owned={categories:joined(saved.categories,opened.categories,typed.categories),lists:{methods:joined(a.methods,b.methods,c.methods),payers:joined(a.payers,b.payers,c.payers),places:joined(a.places,b.places,c.places),whats:joined(a.whats,b.whats,c.whats),defaults:{category:field('category'),place:field('place'),method:field('method'),payer:field('payer'),whats}}};
 return clash&&!insist?null:merged;
}
