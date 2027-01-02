import {looksLikeCardNumber} from './bills';
import {parseQuantity} from './outings';
import {isLibraryId} from './private-library';
// Expenses: what one saved month and the settings hold, their limits and the wire contract, shared by the
// Worker and the browser. An amount is rupees, in whole paise.
export const EXPENSES_PATH='/api/v1/library/expenses';
export const expensesPath=(target:string)=>EXPENSES_PATH+'/'+target;
// One record holds a whole month. contentBytes is that month as JSON in UTF-8: a request without the 56 bytes
// around it. Sealed it stays under the 100,000 characters that the table allows. records: every month from
// firstYear to lastYear, and the settings. bytes: the sealed text of one reply, so two full months fit.
export const EXPENSE_LIMITS=Object.freeze({what:80,unit:20,place:80,note:80,paise:9_999_999_999,categories:40,categoryName:40,methods:20,payers:20,places:60,whats:120,listName:40,firstYear:2000,lastYear:2099,records:1201,page:4,bytes:256*1024,requestBytes:72*1024,contentBytes:72*1024-64});
export const SPEND_TYPES=['need','want','saving'] as const;
// The payment methods that the first shape of a month can hold. Any other is one of the owner's list, by its id.
export const FIRST_METHODS=['upi','card','cash','bank'] as const;
// The owner, in the list of people. Always there and always shown.
export const ME='me';
// The colour of a category, by its name. What it looks like is up to the page and its theme. In the order in which new
// categories take them.
export const COLOURS=['green','terracotta','blue','ochre','teal','purple','rose','plum','olive','slate','indigo','brown'] as const;
export type Colour=typeof COLOURS[number];
export type SpendType=typeof SPEND_TYPES[number];
// place: the shop, place, app or website. It and the note can be empty. time: the time of day in India as HH:MM, or ''
// for none. what: what it was for, or ''. payer: who paid, by the id in the owner's list. quantity: how much or how many,
// with a unit such as kg, or ''. The amount is always the total. The last four stand only where they say something, so a
// month that is nearly full has room for the later shapes.
export type ExpenseEntry=readonly [id:string,day:number,paise:number,place:string,category:string,type:SpendType,method:string,note:string,time:string,what?:string,payer?:string,quantity?:number,unit?:string];
// v: the shape of this content. A later shape takes the next number. A release that does not know a number can't open
// the month and leaves it alone. The second shape adds what, payer and the owner's own methods. It is used only for a
// month that holds one of them, so that the others stay readable for the release before. The third adds the quantity and
// its unit, in the same way. entries: in the order added.
export type MonthShape=1|2|3;
export type ExpensesMonth=Readonly<{v:MonthShape;month:string;entries:readonly ExpenseEntry[]}>;
// type: what a new expense of this category starts with. limitPaise: for one month, or null. A category is hidden
// and never deleted, because saved expenses name it by its id.
export type ExpenseCategory=Readonly<{id:string;name:string;type:SpendType;limitPaise:number|null;hidden:boolean;colour:Colour}>;
// An entry of one of the owner's lists. Expenses name a method and a person by its id, so an entry is hidden and never
// deleted. What and where are text in an expense, and the list only offers them.
export type ListEntry=Readonly<{id:string;name:string;hidden:boolean}>;
export type WhatEntry=ListEntry&Readonly<{category:string}>;
// What a new expense starts with: the id of an entry, AS_LAST, or '' for nothing. whats: for each category that has one.
export const AS_LAST='*';
export type ExpenseDefaults=Readonly<{category:string;place:string;method:string;payer:string;whats:readonly (readonly [category:string,what:string])[]}>;
export type ExpenseLists=Readonly<{methods:readonly ListEntry[];payers:readonly ListEntry[];places:readonly ListEntry[];whats:readonly WhatEntry[];defaults:ExpenseDefaults}>;
export type ListName='methods'|'payers'|'places'|'whats';
// The second shape adds the lists, and is used once one of them is not as it started.
export type ExpenseSettings=Readonly<{v:1;categories:readonly ExpenseCategory[]}>|Readonly<{v:2;categories:readonly ExpenseCategory[];lists:ExpenseLists}>;
export type ExpenseContent=ExpensesMonth|ExpenseSettings;
// Null content: the record exists, but this release or the current key does not open it.
export type ExpensesItem=Readonly<{id:string;revision:number;content:ExpenseContent|null}>;
export type ExpensesPage=Readonly<{available:false}>|Readonly<{available:true;items:readonly ExpensesItem[]}>;
const starter=(id:string,name:string,type:SpendType,colour:Colour):ExpenseCategory=>({id,name,type,limitPaise:null,hidden:false,colour});
// What applies until the settings are first saved.
export const STARTERS:readonly ExpenseCategory[]=[starter('gro','Groceries','need','green'),starter('eat','Eating out','want','terracotta'),starter('tra','Transport','need','blue'),starter('home','Home','need','ochre'),starter('hea','Health','need','teal'),starter('sho','Shopping','want','purple'),starter('fun','Fun','want','rose'),starter('fam','Family and gifts','want','plum'),starter('sav','Savings','saving','olive'),starter('oth','Other','need','slate')];
const listed=(id:string,name:string):ListEntry=>({id,name,hidden:false});
export const START_LISTS:ExpenseLists={methods:[listed('upi','UPI'),listed('card','Credit card'),listed('cash','Cash'),listed('pluxee','Pluxee'),listed('metro','Metro card'),listed('bank','Bank transfer')],payers:[listed(ME,'Me')],places:[],whats:[],defaults:{category:'',place:'',method:AS_LAST,payer:ME,whats:[]}};

const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const one=<T extends string>(v:unknown,list:readonly T[]):v is T=>list.some(x=>x===v);
const whole=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
// No control characters and no half of a character, which would take six bytes to store.
const line=(v:unknown,min:number,max:number):v is string=>typeof v==='string'&&v.length>=min&&v.length<=max&&v===v.trim()&&!/[\p{Cc}\p{Cs}]/u.test(v);
const clock=(v:unknown):v is string=>typeof v==='string'&&/^(?:(?:[01]\d|2[0-3]):[0-5]\d)?$/.test(v);
const shortId=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9]{1,16}$/.test(v);
const distinct=(ids:readonly string[])=>new Set(ids).size===ids.length;
export const isMonth=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-(?:0[1-9]|1[0-2])$/.test(v)&&whole(Number(v.slice(0,4)),EXPENSE_LIMITS.firstYear,EXPENSE_LIMITS.lastYear);
export const daysIn=(month:string)=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).getUTCDate();
// Ids must look like UUIDs. The month stands in its id, so each has exactly one record and two devices can't
// start it twice. It also means that the database shows which months hold expenses.
const ID_END='00-0000-4000-8000-000000000000';
export const monthId=(month:string)=>month.replace('-','')+ID_END;
export const SETTINGS_ID='ffffffff-0000-4000-8000-000000000000';
const idMonth=(id:string):string|null=>{const month=id.slice(0,4)+'-'+id.slice(4,6);return id.endsWith(ID_END)&&id.length===36&&isMonth(month)?month:null;};
export const isExpensesId=(id:string)=>id===SETTINGS_ID||idMonth(id)!==null;
// Whether this content belongs under this id.
export const fitsId=(id:string,content:ExpenseContent)=>'month' in content?monthId(content.month)===id:id===SETTINGS_ID;
export const contentSize=(content:ExpenseContent)=>new TextEncoder().encode(JSON.stringify(content)).length;

// The numbers that can be typed, so that what is saved can always be edited and saved again.
const isQuantity=(v:unknown):v is number=>typeof v==='number'&&parseQuantity(String(v))===v;
// A method or a person is checked by form only: the lists lie in another record.
function entry(v:unknown,days:number,shape:MonthShape):ExpenseEntry|null{
 const later=shape>1;if(!Array.isArray(v)||!(v.length===9||later&&v.length===11||shape===3&&v.length===13))return null;
 const [id,day,paise,place,category,type,method,note,time,what='',payer=ME,quantity=null,unit='']=v as unknown[];
 if(!(shortId(id)&&whole(day,1,days)&&whole(paise,1,EXPENSE_LIMITS.paise)&&line(place,0,EXPENSE_LIMITS.place)&&shortId(category)&&one(type,SPEND_TYPES)&&(later||one(method,FIRST_METHODS))&&shortId(method)&&line(note,0,EXPENSE_LIMITS.note)&&clock(time)&&line(what,0,EXPENSE_LIMITS.what)&&shortId(payer)&&(v.length<13||isQuantity(quantity))&&line(unit,0,EXPENSE_LIMITS.unit)))return null;
 return entryOf([id,day,paise,place,category,type,method,note,time],what,payer,isQuantity(quantity)?quantity:null,unit);
}
type FirstEntry=readonly [string,number,number,string,string,SpendType,string,string,string];
export const entryOf=(first:FirstEntry,what:string,payer:string,quantity:number|null,unit:string):ExpenseEntry=>quantity!==null?[...first,what,payer,quantity,unit]:what||payer!==ME?[...first,what,payer]:first;
const isFirst=(e:ExpenseEntry)=>e.length===9&&one(e[6],FIRST_METHODS);
export const monthOfEntries=(month:string,entries:readonly ExpenseEntry[]):ExpensesMonth=>({v:entries.every(isFirst)?1:entries.some(e=>e.length===13)?3:2,month,entries});
const category=(v:unknown):ExpenseCategory|null=>exact(v,['id','name','type','limitPaise','hidden','colour'])&&shortId(v.id)&&line(v.name,1,EXPENSE_LIMITS.categoryName)&&one(v.type,SPEND_TYPES)&&(v.limitPaise===null||whole(v.limitPaise,1,EXPENSE_LIMITS.paise))&&typeof v.hidden==='boolean'&&one(v.colour,COLOURS)?{id:v.id,name:v.name,type:v.type,limitPaise:v.limitPaise,hidden:v.hidden,colour:v.colour}:null;
const listEntry=(v:unknown,max:number):ListEntry|null=>exact(v,['id','name','hidden'])&&shortId(v.id)&&line(v.name,1,max)&&typeof v.hidden==='boolean'?{id:v.id,name:v.name,hidden:v.hidden}:null;
function whatEntry(v:unknown):WhatEntry|null{
 if(!exact(v,['id','name','hidden','category'])||!shortId(v.category))return null;
 const {category,...rest}=v as WhatEntry,found=listEntry(rest,EXPENSE_LIMITS.what);return found&&{...found,category};
}
// Two devices can give two entries the same name, and expenses may name both. So only the ids have to differ.
function listOf<T extends ListEntry>(v:unknown,min:number,max:number,read:(x:unknown)=>T|null):readonly T[]|null{
 if(!Array.isArray(v)||v.length<min||v.length>max)return null;
 const found=(v as unknown[]).map(read);return found.every((x):x is Exclude<typeof x,null>=>x!==null)&&distinct(found.map(({id})=>id))?found:null;
}
const start=(v:unknown,none:boolean):v is string=>v===AS_LAST||none&&v===''||shortId(v);
function defaultsOf(v:unknown):ExpenseDefaults|null{
 if(!exact(v,['category','place','method','payer','whats'])||!start(v.category,true)||!start(v.place,true)||!start(v.method,false)||!start(v.payer,false)||!Array.isArray(v.whats)||v.whats.length>EXPENSE_LIMITS.categories)return null;
 const whats=(v.whats as unknown[]).map(x=>Array.isArray(x)&&x.length===2&&shortId(x[0])&&start(x[1],false)?[x[0],x[1]] as const:null);
 return whats.every(x=>x!==null)&&distinct(whats.map(([id])=>id))?{category:v.category,place:v.place,method:v.method,payer:v.payer,whats}:null;
}
function listsOf(v:unknown):ExpenseLists|null{
 if(!exact(v,['methods','payers','places','whats','defaults']))return null;
 const named=(x:unknown)=>listEntry(x,EXPENSE_LIMITS.listName),methods=listOf(v.methods,1,EXPENSE_LIMITS.methods,named),payers=listOf(v.payers,1,EXPENSE_LIMITS.payers,named),places=listOf(v.places,0,EXPENSE_LIMITS.places,x=>listEntry(x,EXPENSE_LIMITS.place)),whats=listOf(v.whats,0,EXPENSE_LIMITS.whats,whatEntry),defaults=defaultsOf(v.defaults);
 return methods?.some(m=>!m.hidden)&&payers?.some(p=>p.id===ME&&!p.hidden)&&places&&whats&&defaults?{methods,payers,places,whats,defaults}:null;
}
const START_TEXT=JSON.stringify(START_LISTS);
export const settingsOf=(categories:readonly ExpenseCategory[],lists:ExpenseLists):ExpenseSettings=>JSON.stringify(lists)===START_TEXT?{v:1,categories}:{v:2,categories,lists};
// Always rebuilt in one key order and in the first shape that holds it, so equal content has equal text.
export function expenseContent(v:unknown):ExpenseContent|null{
 let content:ExpenseContent|null=null;
 if(exact(v,['v','month','entries'])&&(v.v===1||v.v===2||v.v===3)&&isMonth(v.month)&&Array.isArray(v.entries)){
  const days=daysIn(v.month),shape=v.v,entries=(v.entries as unknown[]).map(x=>entry(x,days,shape));
  if(entries.every((x):x is ExpenseEntry=>x!==null)&&distinct(entries.map(([id])=>id)))content=monthOfEntries(v.month,entries);
 }else if((exact(v,['v','categories'])&&v.v===1||exact(v,['v','categories','lists'])&&v.v===2)&&Array.isArray(v.categories)&&v.categories.length>0&&v.categories.length<=EXPENSE_LIMITS.categories){
  const categories=(v.categories as unknown[]).map(category),lists=v.v===1?START_LISTS:listsOf(v.lists);
  if(lists&&categories.every((x):x is ExpenseCategory=>x!==null)&&distinct(categories.map(({id})=>id))&&distinct(categories.map(({name})=>name.toLocaleLowerCase('en'))))content=settingsOf(categories,lists);
 }
 return content&&contentSize(content)<=EXPENSE_LIMITS.contentBytes?content:null;
}
// Checked on every write but never on a read, so a stricter rule cannot hide saved expenses.
export function holdsCardNumber(content:ExpenseContent):boolean{
 const texts='month' in content?content.entries.flatMap(([,,,place,,,,note,,what='',,,unit=''])=>[place,note,what,unit]):[...content.categories,...content.v===2?[content.lists.methods,content.lists.payers,content.lists.places,content.lists.whats].flat():[]].map(({name})=>name);
 return texts.some(looksLikeCardNumber);
}
export function decodeExpensesStamp(v:unknown):Readonly<{id:string;revision:number}>|null{
 return exact(v,['id','revision'])&&isLibraryId(v.id)&&whole(v.revision,1,Number.MAX_SAFE_INTEGER)?{id:v.id,revision:v.revision}:null;
}
// Saved by a later release, which an open page of this one meets when the site was updated meanwhile.
const isLater=(x:unknown)=>x!==null&&typeof x==='object'&&typeof (x as {v?:unknown}).v==='number'&&(x as {v:number}).v>3;
// Only for a range that one reply holds, so a reply that has to go on is refused.
export function decodeExpensesPage(v:unknown,after:string,until:string):ExpensesPage|null{
 if(exact(v,['available'])&&v.available===false)return {available:false};
 if(!exact(v,['available','items','nextCursor','marks'])||v.available!==true||v.nextCursor!==null||!Array.isArray(v.items)||v.items.length>EXPENSE_LIMITS.page)return null;
 const items:ExpensesItem[]=[];let last=after;
 for(const x of v.items as unknown[]){
  if(!exact(x,['id','revision','content'])||!isLibraryId(x.id)||x.id<=last||x.id>until||!whole(x.revision,1,Number.MAX_SAFE_INTEGER))return null;
  const closed=x.content===null||isLater(x.content),content=closed?null:expenseContent(x.content);if(!closed&&(!content||!fitsId(x.id,content)))return null;
  last=x.id;items.push({id:x.id,revision:x.revision,content});
 }
 return {available:true,items};
}
