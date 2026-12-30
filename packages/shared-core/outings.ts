import {isLibraryId} from './private-library';
// Outings: what one saved outing holds, its limits and the wire contract, shared by the
// Worker and the browser. An amount is rupees, in whole paise.
export const OUTINGS_PATH='/api/v1/library/outings';
export const outingPath=(target:string)=>OUTINGS_PATH+'/'+target;
// records and page count outings, and bytes is the sealed text one page may hold: opening it
// has to fit the short processing time of one request. contentBytes is one outing as JSON in UTF-8:
// a request without the 56 bytes around it. Every field but money at its longest, in the widest
// script, takes about 44 KB, so the form checks the whole and each row can have a useful length.
export const OUTING_LIMITS=Object.freeze({title:80,who:80,note:1000,days:366,paise:9_999_999_999,places:30,placeName:80,placeNote:200,details:20,label:40,value:200,money:200,item:60,quantity:20,moneyNote:100,firstYear:1900,lastYear:2099,records:2000,page:200,bytes:256*1024,requestBytes:72*1024,contentBytes:72*1024-64});
export const OUTING_KINDS=['day','trip','meal','show','visit','other'] as const;
export const OUTING_AGAIN=['yes','maybe','no'] as const;
export type OutingKind=typeof OUTING_KINDS[number];
export type OutingAgain=typeof OUTING_AGAIN[number];
export type OutingPlace=Readonly<{name:string;note:string}>;
export type OutingDetail=Readonly<{label:string;value:string}>;
// One line of what was spent. date: a full date, also one outside the outing, or null. paise: the
// total of the line, or null when it is not known yet.
export type MoneyRow=Readonly<{date:string|null;item:string;quantity:string;paise:number|null;note:string}>;
// v: the shape of this content. A later shape takes the next number and is read beside this
// one. A release that does not know a number shows the outing as unreadable and leaves it alone.
// date: YYYY-MM-DD, or YYYY-MM or YYYY when no more is known. Its length says how much, so a
// day or month is never made up. end: the last day, only beside a full date.
type OutingBase=Readonly<{title:string;kind:OutingKind;date:string;end:string|null;who:string;again:OutingAgain|null;note:string;places:readonly OutingPlace[];details:readonly OutingDetail[]}>;
export type Outing=Readonly<{v:2}>&OutingBase&Readonly<{money:readonly MoneyRow[]}>;
// The first shape had one cost instead of rows.
export type FirstOuting=Readonly<{v:1;paise:number|null}>&OutingBase;
// Null content: the record exists, but this release or the current key does not open it.
export type OutingItem=Readonly<{id:string;revision:number;content:Outing|null}>;
// marks: ids that end each full page, sent with the first page only, so that the browser can
// ask for all the others at once.
export type OutingsPage=Readonly<{available:false}>|Readonly<{available:true;items:readonly OutingItem[];nextCursor:string|null;marks:readonly string[]}>;

export const FIRST_COST='Cost';
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const one=<T extends string>(v:unknown,list:readonly T[]):v is T=>list.some(x=>x===v);
// No control characters and no half of a character, which would take six bytes to store.
const text=(v:unknown,min:number,max:number):v is string=>typeof v==='string'&&v.length>=min&&v.length<=max&&v===v.trim()&&!/[\p{Cc}\p{Cs}]/u.test(v);
const revision=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=1;
const stamp=(day:string)=>Date.parse(day+'T00:00:00.000Z');
export const daysBetween=(from:string,to:string)=>Math.round((stamp(to)-stamp(from))/86400000);
export const isFullDate=(date:string)=>date.length===10;
export function isOutingDate(v:unknown):v is string{
 if(typeof v!=='string'||!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(v))return false;
 const year=Number(v.slice(0,4)),day=v+'-01-01'.slice(v.length-4),at=stamp(day);
 return year>=OUTING_LIMITS.firstYear&&year<=OUTING_LIMITS.lastYear&&Number.isFinite(at)&&new Date(at).toISOString().startsWith(day);
}
const isPaise=(v:unknown):v is number|null=>v===null||typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=OUTING_LIMITS.paise;
const moneyRow=(v:unknown):MoneyRow|null=>exact(v,['date','item','quantity','paise','note'])&&(v.date===null||isOutingDate(v.date)&&isFullDate(v.date))&&text(v.item,1,OUTING_LIMITS.item)&&text(v.quantity,0,OUTING_LIMITS.quantity)&&isPaise(v.paise)&&text(v.note,0,OUTING_LIMITS.moneyNote)?{date:v.date,item:v.item,quantity:v.quantity,paise:v.paise,note:v.note}:null;
const BASE=['v','title','kind','date','end','who','again','note','places','details'];
// An outing in the shape it was saved in. The Worker keeps and sends it like this, so a page that
// is still open from before the rows works on as long as no outing has them.
// Always rebuilt in one key order, so equal outings have equal text.
export function savedOuting(v:unknown):Outing|FirstOuting|null{
 const first=exact(v,[...BASE,'paise'])&&v.v===1;if(!first&&!(exact(v,[...BASE,'money'])&&v.v===2))return null;
 const {title,kind,date,end,who,paise,again,note}=v;
 if(!text(title,1,OUTING_LIMITS.title)||!one(kind,OUTING_KINDS)||!isOutingDate(date)||!text(who,0,OUTING_LIMITS.who)||again!==null&&!one(again,OUTING_AGAIN))return null;
 if(end!==null&&(!isOutingDate(end)||!isFullDate(end)||!isFullDate(date)||end<=date||daysBetween(date,end)>=OUTING_LIMITS.days))return null;
 if(typeof note!=='string'||note.length>OUTING_LIMITS.note||note!==note.trim()||/[\p{Cc}\p{Cs}]/u.test(note.replaceAll('\n','')))return null;
 if(!Array.isArray(v.places)||v.places.length>OUTING_LIMITS.places||!Array.isArray(v.details)||v.details.length>OUTING_LIMITS.details)return null;
 const places=(v.places as unknown[]).map(p=>exact(p,['name','note'])&&text(p.name,1,OUTING_LIMITS.placeName)&&text(p.note,0,OUTING_LIMITS.placeNote)?{name:p.name,note:p.note}:null);
 const details=(v.details as unknown[]).map(d=>exact(d,['label','value'])&&text(d.label,1,OUTING_LIMITS.label)&&text(d.value,1,OUTING_LIMITS.value)?{label:d.label,value:d.value}:null);
 if(!places.every((p):p is OutingPlace=>p!==null)||!details.every((d):d is OutingDetail=>d!==null))return null;
 const base:OutingBase={title,kind,date,end,who,again,note,places,details};
 if(first)return isPaise(paise)?{v:1,...base,paise}:null;
 if(!Array.isArray(v.money)||v.money.length>OUTING_LIMITS.money)return null;
 const money=(v.money as unknown[]).map(moneyRow);
 return money.every((row):row is MoneyRow=>row!==null)?{v:2,...base,money}:null;
}
// The same in the current shape: an earlier cost becomes one row, and no cost no rows.
export function outingContent(v:unknown):Outing|null{
 const saved=savedOuting(v);if(saved?.v!==1)return saved;
 const {v:_,paise,...base}=saved;
 return {v:2,...base,money:paise===null?[]:[{date:null,item:FIRST_COST,quantity:'',paise,note:''}]};
}
export function decodeOutingStamp(v:unknown):Readonly<{id:string;revision:number}>|null{
 return exact(v,['id','revision'])&&isLibraryId(v.id)&&revision(v.revision)?{id:v.id,revision:v.revision}:null;
}
const rising=(ids:readonly string[],after:string)=>ids.every((id,i)=>id>(i===0?after:ids[i-1]!));
// Refuses a page with anything repeated, out of order or outside the part that was asked for.
export function decodeOutingsPage(v:unknown,after:string|null,until:string|null):OutingsPage|null{
 if(exact(v,['available'])&&v.available===false)return {available:false};
 if(!exact(v,['available','items','nextCursor','marks'])||v.available!==true||!Array.isArray(v.items)||v.items.length>OUTING_LIMITS.page||!Array.isArray(v.marks)||v.marks.length>OUTING_LIMITS.records/OUTING_LIMITS.page)return null;
 const items:OutingItem[]=[],marks=v.marks as unknown[];
 for(const x of v.items as unknown[]){
  if(!exact(x,['id','revision','content'])||!isLibraryId(x.id)||!revision(x.revision))return null;
  const content=x.content===null?null:outingContent(x.content);if(x.content!==null&&!content)return null;
  items.push({id:x.id,revision:x.revision,content});
 }
 const last=items.at(-1)?.id;
 if(!rising(items.map(x=>x.id),after??'')||until!==null&&last!==undefined&&last>until||!marks.every(isLibraryId)||!rising(marks,''))return null;
 return v.nextCursor===null||last!==undefined&&v.nextCursor===last?{available:true,items,nextCursor:v.nextCursor as string|null,marks}:null;
}
