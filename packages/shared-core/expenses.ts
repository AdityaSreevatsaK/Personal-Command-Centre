import {looksLikeCardNumber} from './bills';
import {isLibraryId} from './private-library';
// Expenses: what one saved month and the settings hold, their limits and the wire contract, shared by the
// Worker and the browser. An amount is rupees, in whole paise.
export const EXPENSES_PATH='/api/v1/library/expenses';
export const expensesPath=(target:string)=>EXPENSES_PATH+'/'+target;
// One record holds a whole month. contentBytes is that month as JSON in UTF-8: a request without the 56 bytes
// around it. Sealed it stays under the 100,000 characters that the table allows. records: every month from
// firstYear to lastYear, and the settings. bytes: the sealed text of one reply, so two full months fit.
export const EXPENSE_LIMITS=Object.freeze({place:80,note:80,paise:9_999_999_999,categories:40,categoryName:40,firstYear:2000,lastYear:2099,records:1201,page:4,bytes:256*1024,requestBytes:72*1024,contentBytes:72*1024-64});
export const SPEND_TYPES=['need','want','saving'] as const;
export const PAY_METHODS=['upi','card','cash','bank'] as const;
// The colour of a category, by its name. What it looks like is up to the page and its theme. In the order in which new
// categories take them.
export const COLOURS=['green','terracotta','blue','ochre','teal','purple','rose','plum','olive','slate','indigo','brown'] as const;
export type Colour=typeof COLOURS[number];
export type SpendType=typeof SPEND_TYPES[number];
export type PayMethod=typeof PAY_METHODS[number];
// place: the shop, place, app or website. It and the note can be empty. time: the time of day in India as HH:MM, or ''
// for none.
export type ExpenseEntry=readonly [id:string,day:number,paise:number,place:string,category:string,type:SpendType,method:PayMethod,note:string,time:string];
// v: the shape of this content. A later shape takes the next number. A release that does not know a number shows
// the month as one it can't open and leaves it alone. entries: in the order they were added.
export type ExpensesMonth=Readonly<{v:1;month:string;entries:readonly ExpenseEntry[]}>;
// type: what a new expense of this category starts with. limitPaise: for one month, or null. A category is hidden
// and never deleted, because saved expenses name it by its id.
export type ExpenseCategory=Readonly<{id:string;name:string;type:SpendType;limitPaise:number|null;hidden:boolean;colour:Colour}>;
export type ExpenseSettings=Readonly<{v:1;categories:readonly ExpenseCategory[]}>;
export type ExpenseContent=ExpensesMonth|ExpenseSettings;
// Null content: the record exists, but this release or the current key does not open it.
export type ExpensesItem=Readonly<{id:string;revision:number;content:ExpenseContent|null}>;
export type ExpensesPage=Readonly<{available:false}>|Readonly<{available:true;items:readonly ExpensesItem[]}>;
const starter=(id:string,name:string,type:SpendType,colour:Colour):ExpenseCategory=>({id,name,type,limitPaise:null,hidden:false,colour});
// What applies until the settings are first saved.
export const STARTERS:readonly ExpenseCategory[]=[starter('gro','Groceries','need','green'),starter('eat','Eating out','want','terracotta'),starter('tra','Transport','need','blue'),starter('home','Home','need','ochre'),starter('hea','Health','need','teal'),starter('sho','Shopping','want','purple'),starter('fun','Fun','want','rose'),starter('fam','Family and gifts','want','plum'),starter('sav','Savings','saving','olive'),starter('oth','Other','need','slate')];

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

const entry=(v:unknown,days:number):ExpenseEntry|null=>Array.isArray(v)&&v.length===9&&shortId(v[0])&&whole(v[1],1,days)&&whole(v[2],1,EXPENSE_LIMITS.paise)&&line(v[3],0,EXPENSE_LIMITS.place)&&shortId(v[4])&&one(v[5],SPEND_TYPES)&&one(v[6],PAY_METHODS)&&line(v[7],0,EXPENSE_LIMITS.note)&&clock(v[8])?[v[0],v[1],v[2],v[3],v[4],v[5],v[6],v[7],v[8]]:null;
const category=(v:unknown):ExpenseCategory|null=>exact(v,['id','name','type','limitPaise','hidden','colour'])&&shortId(v.id)&&line(v.name,1,EXPENSE_LIMITS.categoryName)&&one(v.type,SPEND_TYPES)&&(v.limitPaise===null||whole(v.limitPaise,1,EXPENSE_LIMITS.paise))&&typeof v.hidden==='boolean'&&one(v.colour,COLOURS)?{id:v.id,name:v.name,type:v.type,limitPaise:v.limitPaise,hidden:v.hidden,colour:v.colour}:null;
// Always rebuilt in one key order, so equal content has equal text.
export function expenseContent(v:unknown):ExpenseContent|null{
 let content:ExpenseContent|null=null;
 if(exact(v,['v','month','entries'])&&v.v===1&&isMonth(v.month)&&Array.isArray(v.entries)){
  const days=daysIn(v.month),entries=(v.entries as unknown[]).map(x=>entry(x,days));
  if(entries.every((x):x is ExpenseEntry=>x!==null)&&distinct(entries.map(([id])=>id)))content={v:1,month:v.month,entries};
 }else if(exact(v,['v','categories'])&&v.v===1&&Array.isArray(v.categories)&&v.categories.length>0&&v.categories.length<=EXPENSE_LIMITS.categories){
  const categories=(v.categories as unknown[]).map(category);
  if(categories.every((x):x is ExpenseCategory=>x!==null)&&distinct(categories.map(({id})=>id))&&distinct(categories.map(({name})=>name.toLocaleLowerCase('en'))))content={v:1,categories};
 }
 return content&&contentSize(content)<=EXPENSE_LIMITS.contentBytes?content:null;
}
// Checked on every write but never on a read, so a stricter rule cannot hide saved expenses.
export const holdsCardNumber=(content:ExpenseContent)=>'month' in content?content.entries.some(([,,,place,,,,note])=>looksLikeCardNumber(place)||looksLikeCardNumber(note)):content.categories.some(({name})=>looksLikeCardNumber(name));
export function decodeExpensesStamp(v:unknown):Readonly<{id:string;revision:number}>|null{
 return exact(v,['id','revision'])&&isLibraryId(v.id)&&whole(v.revision,1,Number.MAX_SAFE_INTEGER)?{id:v.id,revision:v.revision}:null;
}
// Only for a range that one reply holds, so a reply that has to go on is refused.
export function decodeExpensesPage(v:unknown,after:string,until:string):ExpensesPage|null{
 if(exact(v,['available'])&&v.available===false)return {available:false};
 if(!exact(v,['available','items','nextCursor','marks'])||v.available!==true||v.nextCursor!==null||!Array.isArray(v.items)||v.items.length>EXPENSE_LIMITS.page)return null;
 const items:ExpensesItem[]=[];let last=after;
 for(const x of v.items as unknown[]){
  if(!exact(x,['id','revision','content'])||!isLibraryId(x.id)||x.id<=last||x.id>until||!whole(x.revision,1,Number.MAX_SAFE_INTEGER))return null;
  const content=x.content===null?null:expenseContent(x.content);if(x.content!==null&&(!content||!fitsId(x.id,content)))return null;
  last=x.id;items.push({id:x.id,revision:x.revision,content});
 }
 return {available:true,items};
}
