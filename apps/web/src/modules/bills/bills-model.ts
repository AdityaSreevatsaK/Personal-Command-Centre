import {addDays,BILL_LIMITS,daysBetween,decideBy,isBillDate,isMonthEnd,looksLikeCardNumber,nextBillDate,type Bill,type BillCounts,type BillMethod,type BillSchedule,type BillsDocument,type BillUnit} from '../../../../../packages/shared-core/bills';
// Bills and renewals: everything the page works out and changes, without a clock or storage.
export const METHODS:Readonly<Record<BillMethod,string>>={upi:'UPI autopay',card:'Card',bank:'Bank',cash:'Cash'};
export const CATEGORIES=['Home','Utilities','Phone and internet','Insurance','Subscriptions','Groceries','Transport','Health','Other'] as const;
export const UNITS:Readonly<Record<BillUnit,string>>={day:'Days',week:'Weeks',month:'Months',year:'Years'};
export type Cycle='week'|'month'|'months'|'quarter'|'half'|'year'|'custom';
export const CYCLES:Readonly<Record<Cycle,string>>={week:'Weekly',month:'Monthly',months:'Every few months',quarter:'Quarterly',half:'Half-yearly',year:'Yearly',custom:'Custom'};
const FIXED:Readonly<Partial<Record<Cycle,Readonly<{unit:BillUnit;every:number}>>>>={week:{unit:'week',every:1},month:{unit:'month',every:1},quarter:{unit:'month',every:3},half:{unit:'month',every:6},year:{unit:'year',every:1}};
const cycleOf=({unit,every}:Pick<Bill,'unit'|'every'>):Cycle=>(Object.keys(FIXED) as Cycle[]).find(key=>FIXED[key]!.unit===unit&&FIXED[key]!.every===every)??(unit==='month'?'months':'custom');

export const plural=(n:number,one:string,many=one+'s')=>n+' '+(n===1?one:many);
export const listed=(items:readonly string[])=>items.length<2?items.join(''):items.slice(0,-1).join(', ')+' and '+items[items.length-1];
const dates=(options:Intl.DateTimeFormatOptions)=>{const format=new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'});return (date:string)=>format.format(new Date(date+'T00:00:00Z'));};
export const fullDate=dates({day:'numeric',month:'short',year:'numeric'}),dayMonth=dates({day:'numeric',month:'short'}),dayOnly=dates({day:'numeric'}),monthOnly=dates({month:'short'});
const whole=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}),exact=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:2,maximumFractionDigits:2});
export const rupees=(paise:number)=>(paise%100===0?whole:exact).format(paise/100);
// Typed amounts become paise from their digits, never through a decimal fraction.
export function parseAmount(text:string):number|null{
 const m=/^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(text.replace(/[₹,\s]/g,''));if(!m)return null;
 const paise=Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'));return paise>0?paise:null;
}
export const typedAmount=(paise:number)=>Math.floor(paise/100)+(paise%100===0?'':'.'+String(paise%100).padStart(2,'0'));

export const cycleText=(b:Pick<Bill,'unit'|'every'>)=>{const cycle=cycleOf(b);return FIXED[cycle]?CYCLES[cycle]:'Every '+(b.every===1?b.unit:b.every+' '+b.unit+'s');};
export function when(date:string,today:string):string{
 const days=daysBetween(today,date);return days<0?plural(-days,'day')+' past its date':days===0?'today':days===1?'tomorrow':'in '+days+' days';
}
export function estimate(b:Bill):Readonly<{paise:number;from:number}>|null{
 const last=b.paid.slice(-3);return last.length?{paise:Math.max(100,Math.round(last.reduce((sum,[,paise])=>sum+paise,0)/last.length/100)*100),from:last.length}:null;
}
// Fixed, estimated, or null when nothing is known yet.
export const expected=(b:Bill)=>b.amount??estimate(b)?.paise??null;
export const amountText=(b:Bill)=>{const paise=expected(b);return paise===null?'No estimate yet':(b.amount===null?'About ':'')+rupees(paise);};
export const activeBills=({bills}:BillsDocument)=>bills.filter(b=>b.state==='active').sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:a.name.localeCompare(b.name));
export function datesUntil(b:Bill,end:string):readonly string[]{const out:string[]=[];for(let at=b.due;at<=end;at=nextBillDate(b,at))out.push(at);return out;}
export function followingDates(schedule:BillSchedule,after:string,count=3):readonly string[]{const out:string[]=[];for(let at=after;out.length<count;)out.push(at=nextBillDate(schedule,at));return out;}
export type Totals=Readonly<{soon:number;month:number;year:number;estimated:number;unknown:number}>;
export function totals(doc:BillsDocument,today:string):Totals{
 let soon=0,year=0,estimated=0,unknown=0;const end=addDays(today,29);
 for(const b of activeBills(doc)){
  const paise=expected(b);if(paise===null){unknown++;continue;}
  if(b.amount===null)estimated++;
  soon+=paise*datesUntil(b,end).length;year+=paise*{day:365,week:52,month:12,year:1}[b.unit]/b.every;
 }
 return {soon,month:year/12,year,estimated,unknown};
}
// The homepage's one line. Null when there is nothing worth a line.
export function homeLine({week,late,decide}:BillCounts):string|null{
 const parts=[...(week?[plural(week,'bill')+' this week']:[]),...(late?[(week?String(late):plural(late,'bill'))+' past '+(late===1?'its':'their')+' date']:[])];
 return parts.length?parts.join(', '):decide?plural(decide,'renewal')+' to decide on':null;
}

const quarterOn=(date:string)=>nextBillDate({unit:'month',every:3,lastDay:false,start:date},date);
export const emptyBills=(today:string):BillsDocument=>({bills:[],checkup:{on:true,due:quarterOn(today)}});
const edit=(doc:BillsDocument,id:string,change:(b:Bill)=>Bill):BillsDocument=>({...doc,bills:doc.bills.map(b=>b.id===id?change(b):b)});
export const pay=(doc:BillsDocument,id:string,paise:number,today:string)=>edit(doc,id,b=>({...b,due:nextBillDate(b,b.due),paid:[...b.paid,[b.due,paise,today] as const].slice(-BILL_LIMITS.payments)}));
export const skip=(doc:BillsDocument,id:string)=>edit(doc,id,b=>({...b,due:nextBillDate(b,b.due)}));
export const setAside=(doc:BillsDocument,id:string,state:'paused'|'cancelled')=>edit(doc,id,b=>({...b,state}));
// Dates that went by while it was paused were not owed, so it starts at the next one from today.
export const resume=(doc:BillsDocument,id:string,today:string)=>edit(doc,id,b=>{let due=b.due;while(due<today)due=nextBillDate(b,due);return {...b,state:'active',due};});
export const keep=(doc:BillsDocument,id:string)=>edit(doc,id,b=>({...b,decidedFor:b.due}));
export const remove=(doc:BillsDocument,id:string):BillsDocument=>({...doc,bills:doc.bills.filter(b=>b.id!==id)});
export const put=(doc:BillsDocument,bill:Bill):BillsDocument=>doc.bills.some(b=>b.id===bill.id)?edit(doc,bill.id,()=>bill):{...doc,bills:[...doc.bills,bill]};
export const remind=(doc:BillsDocument,on:boolean):BillsDocument=>({...doc,checkup:{...doc.checkup,on}});
export const checked=(doc:BillsDocument,today:string):BillsDocument=>({...doc,checkup:{on:true,due:quarterOn(today)}});

export type BillForm=Readonly<{name:string;amount:string;varies:boolean;cycle:Cycle;every:string;unit:BillUnit;due:string;lastDay:boolean;category:string;method:BillMethod;decide:string;note:string}>;
export type FormField='name'|'amount'|'every'|'due'|'decide'|'note';
export type FormErrors=Readonly<Partial<Record<FormField,string>>>;
export const FIELD_ORDER:readonly FormField[]=['name','amount','due','every','decide','note'];
export const newForm=():BillForm=>({name:'',amount:'',varies:false,cycle:'month',every:'2',unit:'month',due:'',lastDay:false,category:'Home',method:'upi',decide:'',note:''});
export const formOf=(b:Bill):BillForm=>({name:b.name,amount:b.amount===null?'':typedAmount(b.amount),varies:b.amount===null,cycle:cycleOf(b),every:String(b.every),unit:b.unit,due:b.due,lastDay:b.lastDay,category:b.category,method:b.method,decide:decideBy(b)??'',note:b.note});
const LATEST='2099-12-31',usable=(date:string)=>isBillDate(date)&&date<=LATEST;
const asksUnit=({cycle}:BillForm)=>cycle==='custom';
export const asksEvery=(form:BillForm)=>form.cycle==='months'||asksUnit(form);
// Offered only when it would make a difference: a month end before the 31st.
export const offersLastDay=(form:BillForm)=>usable(form.due)&&isMonthEnd(form.due)&&form.due.slice(8)<'31'&&['month','year'].includes(ruleOf(form)?.unit??'');
function ruleOf(form:BillForm):Readonly<{unit:BillUnit;every:number}>|null{
 const fixed=FIXED[form.cycle];if(fixed)return fixed;
 return /^[1-9]\d{0,2}$/.test(form.every)?{unit:asksUnit(form)?form.unit:'month',every:Number(form.every)}:null;
}
// The dates count from the same start as before unless the date or the pattern was changed.
export function scheduleOf(form:BillForm,old:Bill|null):BillSchedule|null{
 const rule=ruleOf(form);if(!rule||!usable(form.due))return null;
 const lastDay=form.lastDay&&isMonthEnd(form.due)&&(rule.unit==='month'||rule.unit==='year');
 const same=old&&old.due===form.due&&old.unit===rule.unit&&old.every===rule.every&&old.lastDay===lastDay;
 return {...rule,lastDay,start:same?old.start:form.due};
}
const noNumbers='That looks like a card or account number. Please leave it out.';
export function readForm(form:BillForm,old:Bill|null,id:string):Readonly<{bill:Bill;errors:null}|{bill:null;errors:FormErrors}>{
 const name=form.name.replace(/\s+/g,' ').trim(),note=form.note.replace(/\r\n?/g,'\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g,' ').trim(),amount=form.varies?null:parseAmount(form.amount),schedule=scheduleOf(form,old),dated=usable(form.due);
 const decideDays=form.decide&&dated&&isBillDate(form.decide)?daysBetween(form.decide,form.due):null;
 const errors:Partial<Record<FormField,string>>={};
 if(!name)errors.name='Give it a name, for example Broadband.';else if(looksLikeCardNumber(name))errors.name=noNumbers;
 if(!form.varies&&amount===null)errors.amount='Enter an amount above zero, for example 1,249.50.';
 if(!dated)errors.due='Choose the next date.';
 if(asksEvery(form)&&!ruleOf(form))errors.every='Enter a whole number from 1 to '+BILL_LIMITS.every+'.';
 if(form.decide&&dated&&(decideDays===null||decideDays<0||decideDays>BILL_LIMITS.decideDays))errors.decide='Choose a day on or before the next date, within a year of it.';
 if(looksLikeCardNumber(note))errors.note=noNumbers;
 if(!schedule||Object.keys(errors).length>0)return {bill:null,errors};
 return {errors:null,bill:{id,name,category:form.category,method:form.method,amount,...schedule,due:form.due,decideDays,decidedFor:old?.decidedFor??null,state:old?.state??'active',note,paid:old?.paid??[]}};
}

// A value that is allowed but looks like a slip, so the page asks before it saves.
export type Slip=Readonly<{field:'amount'|'due'|'every';text:string}>;
const TIMES=5,VERY_LARGE=5_00_000*100,YEAR_DAYS=366;
const UNIT_DAYS:Readonly<Record<BillUnit,number>>={day:1,week:7,month:31,year:YEAR_DAYS},LONGEST:Readonly<Record<BillUnit,number>>={day:400,week:104,month:60,year:10};
// Compared with the whole range of kept payments, not their average, so a yearly peak stays quiet.
export function amountSlip(paise:number,old:Bill|null):Slip|null{
 const paid=old?.paid.map(([,amount])=>amount)??[],last=paid[paid.length-1],usual=old?.amount??null,known=usual===null?paid:[...paid,usual];
 if(known.length?paise<=Math.max(...known)*TIMES&&paise*TIMES>=Math.min(...known):paise<=VERY_LARGE)return null;
 return {field:'amount',text:rupees(paise)+'? '+(last!==undefined?'You last paid '+rupees(last)+' for this bill.':usual!==null?'This bill is saved as '+rupees(usual)+'.':'That is a very large amount for one bill.')};
}
// Only new or changed values. After a change of cycle the old amounts say nothing about the new one.
export function billSlips(bill:Bill,old:Bill|null,today:string):readonly Slip[]{
 const {amount,due,unit,every}=bill,sameCycle=old!==null&&old.unit===unit&&old.every===every,ahead=daysBetween(today,due),out:Slip[]=[];
 const slip=amount===null||amount===old?.amount?null:amountSlip(amount,sameCycle?old:null);if(slip)out.push(slip);
 if(due!==old?.due&&(ahead<-YEAR_DAYS||ahead>Math.max(YEAR_DAYS,UNIT_DAYS[unit]*every+31)))out.push({field:'due',text:fullDate(due)+'? That is more than a year '+(ahead<0?'ago.':'away.')});
 if(!sameCycle&&every>LONGEST[unit])out.push({field:'every',text:cycleText(bill)+'? That is a long time between payments.'});
 return out;
}
