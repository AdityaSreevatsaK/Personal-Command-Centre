import {istWeekday,nextDate} from './recurrence';
// Bills and renewals: the one stored document, its date rule and the wire contract,
// shared by the Worker and the browser. Amounts are rupees, in whole paise.
export const BILLS_PATH='/api/v1/library/bills',BILL_COUNTS_PATH=BILLS_PATH+'/summary';
export const BILL_LIMITS=Object.freeze({name:60,note:300,category:40,payments:24,every:999,paise:9_999_999_999,decideDays:366,documentBytes:72*1024,requestBytes:80*1024});
export const BILL_UNITS=['day','week','month','year'] as const;
export const BILL_METHODS=['upi','card','bank','cash'] as const;
const STATES=['active','paused','cancelled'] as const;
export type BillUnit=typeof BILL_UNITS[number];
export type BillMethod=typeof BILL_METHODS[number];
// The date it was for, what was paid, and the day it was marked as paid.
export type BillPayment=readonly [due:string,paise:number,on:string];
// start: the date the schedule is counted from, so a month end never drifts.
// lastDay: always the last day of the month, for a bill that starts in a short month.
// amount: null when it varies. decideDays: how long before each date to decide on a
// renewal; decidedFor: the date already decided on. paid: oldest first.
export type Bill=Readonly<{id:string;name:string;category:string;method:BillMethod;amount:number|null;unit:BillUnit;every:number;lastDay:boolean;start:string;due:string;decideDays:number|null;decidedFor:string|null;state:typeof STATES[number];note:string;paid:readonly BillPayment[]}>;
export type BillsDocument=Readonly<{bills:readonly Bill[];checkup:Readonly<{on:boolean;due:string}>}>;
// Null content: the record exists but the current key does not open it.
export type BillsReply=Readonly<{available:false}|{available:true;revision:number|null;content:BillsDocument|null}>;
// All that the homepage ever receives.
export type BillCounts=Readonly<{week:number;late:number;decide:number}>;

const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const whole=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const one=<T extends string>(v:unknown,list:readonly T[]):v is T=>list.some(x=>x===v);
const line=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&v===v.trim()&&!/[\x00-\x1f\x7f]/.test(v);
export const isBillDate=(v:unknown):v is string=>typeof v==='string'&&/^[2-9]\d{3}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00.000Z'))&&new Date(v+'T00:00:00.000Z').toISOString().startsWith(v);
const stamp=(date:string)=>Date.parse(date+'T00:00:00.000Z');
export const addDays=(date:string,days:number)=>new Date(stamp(date)+days*86400000).toISOString().slice(0,10);
export const daysBetween=(from:string,to:string)=>Math.round((stamp(to)-stamp(from))/86400000);
const lastDayOf=(date:string)=>date.slice(0,8)+String(new Date(Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7)),0)).getUTCDate()).padStart(2,'0');
export const isMonthEnd=(date:string)=>lastDayOf(date)===date;

export type BillSchedule=Pick<Bill,'unit'|'every'|'lastDay'|'start'>;
// The one date after `after`. Paying or skipping uses the bill's own date here, never
// today, so it moves on by exactly one date even when late: each one is still owed.
export function nextBillDate({unit,every,lastDay,start}:BillSchedule,after:string):string{
 const date=nextDate({every:unit,interval:every,days:unit==='week'?[istWeekday(start)]:[],until:null,start},after);
 if(date===null)throw Error('INVALID_INPUT');
 return lastDay?lastDayOf(date):date;
}
export const decideBy=(b:Bill)=>b.decideDays===null?null:addDays(b.due,-b.decideDays);
export const toDecide=(b:Bill,today:string)=>b.state==='active'&&b.decideDays!==null&&b.decidedFor!==b.due&&decideBy(b)!<=addDays(today,29);
export function billCounts({bills}:BillsDocument,today:string):BillCounts{
 const active=bills.filter(b=>b.state==='active'),end=addDays(today,6);
 return {week:active.filter(b=>b.due>=today&&b.due<=end).length,late:active.filter(b=>b.due<today).length,decide:active.filter(b=>toDecide(b,today)).length};
}

function payment(v:unknown):BillPayment|null{
 return Array.isArray(v)&&v.length===3&&isBillDate(v[0])&&whole(v[1],1,BILL_LIMITS.paise)&&isBillDate(v[2])?[v[0],v[1],v[2]]:null;
}
function bill(v:unknown):Bill|null{
 if(!exact(v,['id','name','category','method','amount','unit','every','lastDay','start','due','decideDays','decidedFor','state','note','paid']))return null;
 const {id,name,category,method,amount,unit,every,lastDay,start,due,decideDays,decidedFor,state,note,paid}=v;
 if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(id)||!line(name,BILL_LIMITS.name)||!line(category,BILL_LIMITS.category)||!one(method,BILL_METHODS)||amount!==null&&!whole(amount,1,BILL_LIMITS.paise))return null;
 if(!one(unit,BILL_UNITS)||!whole(every,1,BILL_LIMITS.every)||typeof lastDay!=='boolean'||lastDay&&unit!=='month'&&unit!=='year'||!isBillDate(start)||!isBillDate(due)||due<start)return null;
 if(decideDays!==null&&!whole(decideDays,0,BILL_LIMITS.decideDays)||decidedFor!==null&&!isBillDate(decidedFor)||!one(state,STATES))return null;
 if(typeof note!=='string'||note.length>BILL_LIMITS.note||note!==note.trim()||/[\x00-\x09\x0b-\x1f\x7f]/.test(note)||!Array.isArray(paid)||paid.length>BILL_LIMITS.payments)return null;
 const payments=paid.map(payment);if(!payments.every((p):p is BillPayment=>p!==null))return null;
 return {id,name,category,method,amount,unit,every,lastDay,start,due,decideDays,decidedFor,state,note,paid:payments};
}
// Always rebuilt in one key order, so equal documents have equal text and size.
export function billsDocument(v:unknown):BillsDocument|null{
 if(!exact(v,['bills','checkup'])||!Array.isArray(v.bills)||!exact(v.checkup,['on','due'])||typeof v.checkup.on!=='boolean'||!isBillDate(v.checkup.due))return null;
 const bills=v.bills.map(bill);
 if(!bills.every((b):b is Bill=>b!==null)||new Set(bills.map(b=>b.id)).size!==bills.length)return null;
 return {bills,checkup:{on:v.checkup.on,due:v.checkup.due}};
}
export const documentBytes=(doc:BillsDocument)=>new TextEncoder().encode(JSON.stringify(doc)).length;
// Nine digits together, or groups of four or more making twelve: card, account and
// Aadhaar numbers. Dates, amounts and a phone number with a space stay allowed.
export function looksLikeCardNumber(text:string):boolean{
 return /\p{Nd}{9}/u.test(text)||[...text.matchAll(/\p{Nd}{4,}(?:[\s._/–-]{1,3}\p{Nd}{4,})+(?:[\s._/–-]{1,3}\p{Nd}{1,3})?/gu)].some(([found])=>found.replace(/\P{Nd}/gu,'').length>=12);
}
// Checked on every write but never on a read, so a stricter rule cannot hide saved bills.
export const holdsCardNumber=({bills}:BillsDocument)=>bills.some(b=>looksLikeCardNumber(b.name)||looksLikeCardNumber(b.note)||looksLikeCardNumber(b.category));

export function decodeBills(v:unknown):BillsReply|null{
 if(exact(v,['available'])&&v.available===false)return {available:false};
 if(!exact(v,['available','revision','content'])||v.available!==true||v.revision!==null&&!whole(v.revision,1,Number.MAX_SAFE_INTEGER))return null;
 const content=v.content===null?null:billsDocument(v.content);
 return v.content!==null&&(!content||v.revision===null)?null:{available:true,revision:v.revision,content};
}
// Refuses a reply with anything beyond the three counts.
export function decodeBillCounts(v:unknown):BillCounts|'unavailable'|null{
 if(exact(v,['available'])&&v.available===false)return 'unavailable';
 if(!exact(v,['week','late','decide'])||!whole(v.week,0,9999)||!whole(v.late,0,9999)||!whole(v.decide,0,9999))return null;
 return {week:v.week,late:v.late,decide:v.decide};
}
