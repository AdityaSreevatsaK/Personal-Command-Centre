import {clockLabel} from '../workspace/sky-model';
// Reads a day and time out of a typed task. Rules only: English words, day-first
// dates and IST calendar dates (YYYY-MM-DD). "Now" is passed in, never looked up.
export type IstNow=Readonly<{date:string;minute:number}>;
// `sure` false means the words may not be a date: it may be offered, never applied.
// `phrase` holds the words that were read and `note` says why nothing was, or what was assumed.
export type DateReading=Readonly<{title:string;date:string|null;minute:number|null;sure:boolean;phrase:string;note:string|null}>;
type Span=Readonly<{start:number;end:number}>;
type Day=Span&Readonly<{date:string;sure:boolean;minute?:number;assumed?:string}>;
type Time=Span&Readonly<{minute:number;assumed?:string}>;
const DAY=86400000,IST=330*60000;
const at=(date:string)=>Date.parse(date+'T00:00:00Z'),key=(ms:number)=>new Date(ms).toISOString().slice(0,10);
const add=(date:string,days:number)=>key(at(date)+days*DAY),weekday=(date:string)=>new Date(at(date)).getUTCDay();
const numbers=(date:string)=>({year:Number(date.slice(0,4)),month:Number(date.slice(5,7)),day:Number(date.slice(8,10))});
const WEEK:Readonly<Record<string,number>>={sunday:0,sun:0,monday:1,mon:1,tuesday:2,tues:2,tue:2,wednesday:3,wed:3,thursday:4,thurs:4,thur:4,thu:4,friday:5,fri:5,saturday:6,sat:6};
const MONTH:Readonly<Record<string,number>>={january:1,jan:1,february:2,feb:2,march:3,mar:3,april:4,apr:4,may:5,june:6,jun:6,july:7,jul:7,august:8,aug:8,september:9,sept:9,sep:9,october:10,oct:10,november:11,nov:11,december:12,dec:12};
const COUNT:Readonly<Record<string,number>>={a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
const PART:Readonly<Record<string,number>>={morning:540,afternoon:840,evening:1080,night:1200};
// Short names that are also ordinary words need a time or a word such as "on" beside them.
const WORDLIKE=new Set(['sun','sat','wed','mon']);
const longestFirst=(words:Readonly<Record<string,number>>)=>Object.keys(words).sort((a,b)=>b.length-a.length).join('|');
const WEEKDAYS=longestFirst(WEEK),MONTHS=longestFirst(MONTH),LEAD='(?:(due on|due by|due|on|by)\\s+)?';
const UNITS=/^\s*(?:km|kg|g|m|min|mins|minutes|hours|hrs|pages|people|percent|%|rs|rupees)\b/i;
// A whole word only, so "Friday's" and "sun-dried" are left alone.
const whole=(body:string)=>new RegExp("(?<![\\w’'/:.-])(?:"+body+")(?![\\w’'/-])",'gi');
const REPEAT=new RegExp('\\b(?:every|each)\\s+(?:other\\s+|\\d+\\s+)?(?:day|week|month|year|morning|evening|'+WEEKDAYS+')s?\\b','i');
function real(year:number,month:number,day:number):string|null{
 const date=[String(year).padStart(4,'0'),String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
 return Number.isFinite(at(date))&&key(at(date))===date?date:null;
}
// Without a year, the next such date from today. Eight years always hold a 29 February.
function coming(month:number,day:number,today:string):string|null{
 for(let year=numbers(today).year,last=year+8;year<=last;year++){const date=real(year,month,day);if(date&&date>=today)return date;}
 return null;
}
// The same day `count` months on, or the last day of a shorter month.
function monthsOn(today:string,count:number):string{
 const {year,month,day}=numbers(today),index=year*12+month-1+count;
 for(let d=day;d>28;d--){const date=real(Math.floor(index/12),index%12+1,d);if(date)return date;}
 return real(Math.floor(index/12),index%12+1,Math.min(day,28))??today;
}
// "5" or "5:30" with no am or pm: 7 to 11 is morning, 12 is noon, 1 to 6 is afternoon.
const plainHour=(hour:number)=>hour>=1&&hour<=6?hour+12:hour;

function readDays(text:string,now:IstNow):readonly Day[]{
 const found:Day[]=[];
 const push=(match:RegExpMatchArray,date:string|null,sure:boolean,extra:Readonly<{minute?:number;assumed?:string}>={})=>{if(date)found.push({start:match.index!,end:match.index!+match[0].length,date,sure,...extra});};
 const each=(body:string,read:(match:RegExpMatchArray)=>void)=>{for(const match of text.matchAll(whole(body)))read(match);};
 const before=(match:RegExpMatchArray)=>/([\p{L}]+)\s*$/u.exec(text.slice(0,match.index))?.[1]?.toLowerCase()??'';
 const rest=(match:RegExpMatchArray)=>text.slice(match.index!+match[0].length);
 // "last Friday", "notes from Monday" and "until Sunday" say when something was, or how long it lasts.
 const about=(match:RegExpMatchArray)=>['last','from','since','after','until','till','past'].includes(before(match));
 each(LEAD+'(day after tomorrow|tomorrow|tmrw|today|tonight)',match=>{
  if(about(match))return;
  const word=match[2]!.toLowerCase(),tonight=word==='tonight';
  push(match,add(now.date,word==='day after tomorrow'?2:tonight||word==='today'?0:1),true,tonight?{minute:PART.night!,assumed:'Tonight'}:{});
 });
 each(LEAD+'(?:(this coming|this|next|coming)\\s+)?('+WEEKDAYS+')',match=>{
  if(about(match))return;
  const word=match[3]!.toLowerCase(),which=match[2]?.toLowerCase(),wanted=WEEK[word]!,today=weekday(now.date),following=rest(match);
  // "Next Friday" is the Friday of next week, Monday to Sunday. A bare "Friday" is the coming one.
  const date=which==='next'?add(now.date,7-(today+6)%7+(wanted+6)%7):add(now.date,(wanted-today+7)%7||7);
  const timeAfter=/^,?\s*(?:at\s+|@\s*)?\d{1,2}(?:[:.]\d\d)?\s*(?:am|pm)\b/i.test(following)||/^,?\s*(?:at\s+|@\s*)?\d{1,2}:\d\d\b/.test(following)||/^\s+(?:at\s+\d|at noon|noon|morning|afternoon|evening|night)/i.test(following);
  const timeBefore=/(?:\d\s*(?:am|pm)|\d:\d\d)\s*$/i.test(text.slice(0,match.index)),last=/^[\s.!?]*$/.test(following),loose=['for','before'].includes(before(match));
  if(match[1]||which||timeAfter||timeBefore)push(match,date,!loose);
  else if(last)push(match,date,!WORDLIKE.has(word)&&!loose);
  else if(!WORDLIKE.has(word))push(match,date,false);
 });
 each('in\\s+(\\d{1,3}|'+longestFirst(COUNT)+')\\s+(day|week|month|hour|hr|minute|min)s?',match=>{
  const count=COUNT[match[1]!.toLowerCase()]??Number(match[1]),unit=match[2]!.toLowerCase();if(count<1)return;
  if(unit==='day'||unit==='week')push(match,add(now.date,count*(unit==='week'?7:1)),true);
  else if(unit==='month')push(match,monthsOn(now.date,count),true);
  else{const minute=now.minute+count*(unit.startsWith('h')?60:1);push(match,add(now.date,Math.floor(minute/1440)),true,{minute:minute%1440});}
 });
 const named=(match:RegExpMatchArray,day:string,name:string,year:string|undefined)=>{
  const month=MONTH[name.toLowerCase()]!,following=rest(match);
  // "march 10 km" and "1 may be enough" are not dates.
  if(about(match)||!year&&(UNITS.test(following)||month===5&&/^\s+(?:be|not|have|need|want|come|go)\b/i.test(following)))return;
  push(match,year?real(Number(year),month,Number(day)):coming(month,Number(day),now.date),true);
 };
 each(LEAD+'(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s-]+('+MONTHS+')(?:,?[\\s-]+(20\\d\\d))?',match=>named(match,match[2]!,match[3]!,match[4]));
 each(LEAD+'('+MONTHS+')\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d\\d))?',match=>named(match,match[3]!,match[2]!,match[4]));
 // "on the 5th" is this month's, or the next month that has such a day still ahead.
 each('(?:on|by|due|due on|due by)\\s+the\\s+(\\d{1,2})(?:st|nd|rd|th)(?!\\s+(?:of\\s+)?(?:'+MONTHS+'))',match=>{
  const {year,month}=numbers(now.date);
  for(let step=0;step<3;step++){const index=month-1+step,date=real(year+Math.floor(index/12),index%12+1,Number(match[1]));if(date&&date>=now.date){push(match,date,true);return;}}
 });
 // Day first, as written in India. Without a year it needs "on" or "by", so "1/2 cup" stays text.
 each(LEAD+'(\\d{1,2})[/.-](\\d{1,2})[/.-](20\\d\\d)',match=>push(match,real(Number(match[4]),Number(match[3]),Number(match[2])),true));
 each('(?:on|by|due|due on|due by)\\s+(\\d{1,2})/(\\d{1,2})',match=>push(match,coming(Number(match[2]),Number(match[1]),now.date),true));
 each(LEAD+'(20\\d\\d)-(\\d\\d)-(\\d\\d)',match=>push(match,real(Number(match[2]),Number(match[3]),Number(match[4])),true));
 // On a Sunday "this weekend" is that very day.
 each('next week|this weekend',match=>{const today=weekday(now.date);push(match,add(now.date,match[0].toLowerCase()==='next week'?7-(today+6)%7:today===0?0:6-today),false);});
 // Where two rules read the same words, the longer reading wins.
 const covers=(a:Day,b:Day)=>a.start<=b.start&&a.end>=b.end,size=(x:Day)=>x.end-x.start;
 return found.sort((a,b)=>a.start-b.start||b.end-a.end).filter((item,index,all)=>!all.some((other,n)=>n!==index&&covers(other,item)&&(size(other)>size(item)||n<index)));
}
function readTimes(text:string,days:readonly Day[]):readonly Time[]{
 const found:Time[]=[];
 const span=(match:RegExpMatchArray):Span=>({start:match.index!,end:match.index!+match[0].length});
 const push=(match:RegExpMatchArray,minute:number,extra:Readonly<{assumed?:string}>={})=>{found.push({...span(match),minute,...extra});};
 // Beside a day that was read, with only a space or comma between.
 const touches=(match:RegExpMatchArray)=>{const {start,end}=span(match);return days.some(day=>start>=day.end&&/^[\s,]*$/.test(text.slice(day.end,start))||day.start>=end&&/^[\s,]*$/.test(text.slice(end,day.start)));};
 for(const match of text.matchAll(/(?<![\w:.\/-])(?:(?:at|by|@)\s*)?(\d{1,2})(?:[:.]([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)(?![\w'’])/gi)){
  const hour=Number(match[1]);if(hour>=1&&hour<=12)push(match,hour%12*60+Number(match[2]??0)+(/^p/i.test(match[3]!)?720:0));
 }
 for(const match of text.matchAll(/(?<![\w:.\/-])((?:at|by|@)\s*)?(\d{1,2}):([0-5]\d)(?!\s*[ap]\.?m)(?![\w:])/gi)){
  const hour=Number(match[2]);if(hour<24&&(match[1]||touches(match)))push(match,(match[2]!.startsWith('0')?hour:plainHour(hour))*60+Number(match[3]));
 }
 for(const match of text.matchAll(/(?<![\w-])(?:at|@)\s*(\d{1,2})(?![\w:.%])/gi)){
  const hour=Number(match[1]);if(hour>=1&&hour<24&&(/^[\s.!?]*$/.test(text.slice(span(match).end))||touches(match)))push(match,plainHour(hour)*60);
 }
 for(const match of text.matchAll(/(?<![\w-])(at\s+)?(?:noon|midday)(?![\w-])/gi))if(match[1]||touches(match))push(match,720);
 for(const match of text.matchAll(/(?<![\w-])(morning|afternoon|evening|night)(?![\w-])/gi)){
  const word=match[1]!,{start}=span(match);
  if(days.some(day=>day.end<=start&&/^\s+$/.test(text.slice(day.end,start))))push(match,PART[word.toLowerCase()]!,{assumed:word[0]!.toUpperCase()+word.slice(1).toLowerCase()});
 }
 const overlaps=(a:Span,b:Span)=>a.start<b.end&&b.start<a.end;
 return found.filter((item,index,all)=>!days.some(day=>overlaps(item,day))&&!all.some((other,n)=>n<index&&overlaps(item,other))).sort((a,b)=>a.start-b.start);
}
// The title without the words that were read, or a word such as "on" left hanging.
function withoutParts(text:string,parts:readonly Span[]):string{
 let title=text;
 for(const part of [...parts].sort((a,b)=>b.start-a.start))title=title.slice(0,part.start)+' '+title.slice(part.end);
 return title.replace(/\s+/g,' ').replace(/\s([,.;:!?])/g,'$1').replace(/^[\s,;:-]+|[\s,;:-]+$/g,'').replace(/\s(?:on|at|by|due)$/i,'').replace(/[\s,]+$/,'');
}
export function readDate(raw:string,now:IstNow):DateReading{
 const text=raw.replace(/\s+/g,' ').trim(),none=(note:string|null=null):DateReading=>({title:text,date:null,minute:null,sure:false,phrase:'',note});
 if(!text)return none();
 // A repeat is not a one-off date, so nothing in the text is read as one.
 if(REPEAT.test(text))return none('Repeats are set in the planner, so no date was read.');
 const days=readDays(text,now),clock=readTimes(text,days)[0],picked=days.find(day=>day.sure)??days[0];
 if(new Set(days.map(day=>day.date)).size>1)return none('More than one day here, so no date was set.');
 if(!picked&&!clock)return none();
 const minute=clock?.minute??picked?.minute??null,assumed=clock?clock.assumed:picked?.assumed;
 // A time alone is today's, or tomorrow's once it has passed.
 const date=picked?.date??(minute!==null&&minute>now.minute?now.date:add(now.date,1));
 if(date<now.date)return none('That date has passed, so no date was set.');
 if(date===now.date&&minute!==null&&minute<=now.minute)return none(clockLabel(minute)+' today has passed, so no date was set.');
 const parts=[...days.filter(day=>day===picked||day.sure),...(clock?[clock]:[])].sort((a,b)=>a.start-b.start);
 return {title:withoutParts(text,parts),date,minute,sure:picked?.sure??true,phrase:parts.map(part=>text.slice(part.start,part.end)).join(' … '),note:assumed&&minute!==null?assumed+' is read as '+clockLabel(minute)+'.':null};
}
export function istNow(ms:number):IstNow{const local=new Date(ms+IST);return {date:local.toISOString().slice(0,10),minute:local.getUTCHours()*60+local.getUTCMinutes()};}
