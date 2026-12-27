import type {CalendarView} from '../calendar/calendar-client';
import type {Headline,View} from '../intelligence/public-intelligence-model';
import {formatPlannerInstant,formatPlannerTime,isDateOnlyDeadline} from '../productivity/planner-presentation';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {eventCoversDay} from '../../../../../packages/shared-core/calendar';
import {indiaDateKey,type DailyPriorities} from '../../../../../packages/shared-core/daily-overview';
import {hourLabel,istDate,umbrellaAdvice,weatherCondition,type Umbrella,type Weather} from '../../../../../packages/shared-core/weather';
import {awaitingHeadlines,homeHeadlines} from './home-briefing';
import type {FirstTask} from './home-day';
import {todayPrioritySummary} from './home-priorities';
import type {NewsRefresh} from './public-news';
import type {Reading} from './resilient-read';
// When the morning brief shows and what it says. It only reads what the homepage has already
// loaded: no request of its own, and no sentence that is not a plain statement of that data.
const IST=330*60000,OLD_WEATHER=45*60000;
// From 5 am to noon in India, the hours of the "Good morning" greeting. Null outside them.
export function briefDay(now:number):string|null{const hour=new Date(now+IST).getUTCHours();return hour>=5&&hour<12?indiaDateKey(now):null;}

// The day of the last brief finished or skipped. A date only, on this device only. The copy in
// memory keeps the choice for the visit when the browser refuses storage.
const readKey='pcc.home.brief.v1';
let finished:string|null=null;
export function finishedBrief():string|null{
 try{const kept=localStorage.getItem(readKey);return finished??(kept&&/^\d{4}-\d\d-\d\d$/.test(kept)?kept:null);}catch{return finished;}
}
export function finishBrief(day:string){finished=day;try{localStorage.setItem(readKey,day);}catch{/* kept for this visit */}}

// A part still loading, or one that could not be loaded. Null means it is not set up here.
export type Part<T>=T|'waiting'|'failed'|null;
export type WeatherFact=Readonly<{code:number;day:boolean;title:string;condition:string;umbrella:Umbrella}>;
export type Fact=Readonly<{title:string;note:string}>;
export type StartFact=Fact&Readonly<{item:Readonly<{kind:'task'|'goal';id:string}>|null}>;
export type Headlines=Readonly<{caption:string;items:readonly Headline[]}>;
const clock=(at:string|number)=>formatPlannerTime(at).replace(/ IST$/,'').replace(/^0/,'').toLowerCase();
const degrees=(value:number)=>Math.round(value)+'°';
const missing=({pending}:Reading<unknown>)=>pending?'waiting':'failed';

export function weatherFact(reading:Reading<Weather>|null,now:number):Part<WeatherFact>{
 if(reading===null)return null;
 // On a page left open overnight, yesterday's reading says nothing about this morning.
 const weather=reading.data;if(weather===null||istDate(Date.parse(weather.observedAt))!==istDate(now))return missing(reading);
 const {current}=weather,today=weather.days.find(day=>day.date===istDate(now)),old=now-Date.parse(weather.observedAt)>=OLD_WEATHER;
 // The day's high is news only while it is still ahead and warmer than now.
 const ahead=today&&Math.round(today.high)>Math.round(current.temperature)&&(!today.highAt||Date.parse(today.highAt)>now)?today:null;
 return {code:current.code,day:current.day,title:degrees(current.temperature)+(old?' at '+clock(weather.observedAt):' now')+(!ahead?'':ahead.highAt?', '+degrees(ahead.high)+' by '+hourLabel(ahead.highAt):', high '+degrees(ahead.high)),condition:weatherCondition(current.code).text,umbrella:umbrellaAdvice(weather,now)};
}

export function eventFact({state,data}:CalendarView,now:number):Part<Fact>{
 if(state==='none')return null;
 if(!data)return state==='loading'?'waiting':'failed';
 const today=indiaDateKey(now),events=data.events.filter(event=>eventCoversDay(event,today));
 const ahead=events.filter(event=>event.allDay||Date.parse(event.end)>now||Date.parse(event.start)>=now);
 const timed=ahead.filter(event=>!event.allDay&&indiaDateKey(Date.parse(event.start))===today).sort((x,y)=>Date.parse(x.start)-Date.parse(y.start));
 const asOf=state==='stale'?', as of '+clock(data.observedAt):'',first=timed[0]??ahead[0];
 if(!first)return asOf||data.skipped||data.truncated?{title:'No events to show',note:'Some may be missing. Check Google Calendar.'}:events.length?{title:'No more events today',note:'The rest of the day is open.'}:{title:'No events today',note:'The day is open.'};
 if(!timed.length)return {title:first.title,note:(first.allDay?'All day':'Carries on from an earlier day')+asOf};
 return {title:clock(first.start)+', '+first.title,note:(Date.parse(first.start)<=now?'On now':ahead.length<events.length?'Your next event':'Your first event')+asOf};
}

const shortDay=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',weekday:'short',day:'numeric',month:'short'});
// The task chosen the evening before, if it is still on today's list; otherwise the first of
// Today's priorities. A task finished, moved or dropped since then is not offered. `data` is
// null when the summary belongs to another day.
export function startFact(reading:Reading<unknown>|null,data:DailyPriorities|null,first:FirstTask|null,now:number):Part<StartFact>{
 if(reading===null)return null;
 const list=todayPrioritySummary(data);if(data===null||list===null)return missing(reading);
 if(first?.asking)return 'waiting';
 const chosen=first&&(first.item??[...data.overdue.items,...data.today.items].find(item=>item.kind==='task'&&item.id===first.id)),lead=chosen??list.items[0];
 if(!lead)return {title:'Nothing due today',note:'Your list is clear.',item:null};
 const due=Date.parse(lead.due),when=indiaDateKey(due)<indiaDateKey(now)?'Carried over from '+shortDay.format(due).replace(',',''):isDateOnlyDeadline(lead.due)?'Due today':'Due at '+clock(lead.due);
 return {title:'Start with: '+plainTitle(lead.title),note:(chosen?'Chosen last night · ':'')+when,item:{kind:lead.kind,id:lead.id}};
}

// At most five, the same ones as the News briefing, which the brief stands in for.
export function headlinesPart(reading:Reading<View>,refreshing:NewsRefresh,now:number):Part<Headlines>{
 const view=reading.data;if(view===null)return missing(reading);
 const news=homeHeadlines(view,now);
 if(news===null)return awaitingHeadlines(view,refreshing,now)?'waiting':{caption:'No headlines saved yet.',items:[]};
 if(!news.lead)return {caption:'No major stories in the saved headlines.',items:[]};
 return {caption:(news.state==='current'?'Headlines, updated ':'Older headlines, updated ')+formatPlannerInstant(news.observedAt),items:[news.lead,...news.more]};
}
