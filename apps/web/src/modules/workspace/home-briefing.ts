import type {Festival,Headline,View} from '../intelligence/public-intelligence-model';
import {festivalMatches} from '../intelligence/festival-year-model';
import {formatPlannerInstant} from '../productivity/planner-presentation';
import type {NewsRefresh} from './public-news';
import {failureReason} from './resilient-read';
// Projections of the already validated reader response. No request or new facts.
const DAY=86400000,IST=330*60000;
const dayOf=(now:number)=>new Date(now+IST).toISOString().slice(0,10);
export type HomeHeadlines=Readonly<{state:'current'|'older';observedAt:string;lead:Headline;more:readonly Headline[]}>;
// Newest first, news before research, then one story per desk before repeats.
export function homeHeadlines(view:View,now:number):HomeHeadlines|null{
 const {briefing}=view;if(briefing.data===null)return null;
 const research=(h:Headline)=>h.kind==='research_preprint'?1:0;
 const rows=[...briefing.data.items].sort((a,b)=>research(a)-research(b)||(a.date<b.date?1:a.date>b.date?-1:0));
 const lead=rows[0];if(!lead)return null;
 const rest=rows.slice(1).filter(h=>h.title!==lead.title),desks=new Set([lead.category]),first:Headline[]=[],repeat:Headline[]=[];
 for(const h of rest){if(desks.has(h.category))repeat.push(h);else{desks.add(h.category);first.push(h);}}
 const observedAt=briefing.freshness.observedAt,current=briefing.freshness.status==='fresh'&&now-Date.parse(observedAt)<DAY;
 return {state:current?'current':'older',observedAt,lead,more:[...first,...repeat].slice(0,4)};
}
export type UpcomingFestival=Readonly<{festival:Festival;days:number;sameDay:readonly string[]}>;
// Observances only: government leave rows can repeat the same festival. One entry per date.
export function upcomingFestivals(view:View,now:number,limit=3,include:(festival:Festival)=>boolean=()=>true):readonly UpcomingFestival[]{
 const today=dayOf(now),rows=(view.calendar.data??[]).filter(e=>e.date>=today&&(festivalMatches(e,'hindu')||festivalMatches(e,'other'))&&include(e));
 return [...new Set(rows.map(e=>e.date))].sort().slice(0,limit).flatMap(date=>{
  const [festival,...others]=rows.filter(e=>e.date===date);
  return festival?[{festival,days:Math.round((Date.parse(date)-Date.parse(today))/DAY),sameDay:others.map(e=>e.title)}]:[];
 });
}
// "Friday, 15 January", with the year only when it is not the current one.
export function festivalDay(date:string,now:number):string{
 const at=new Date(date+'T00:00:00Z'),part=(options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'}).format(at);
 return part({weekday:'long'})+', '+part({day:'numeric',month:'long'})+(date.slice(0,4)===dayOf(now).slice(0,4)?'':' '+date.slice(0,4));
}
export const countdown=(days:number)=>days===0?'Today':days===1?'Tomorrow':'in '+days+' days';
export const hasEligibleFeed=(view:View,now:number)=>(view.sources??[]).some(s=>s.nextAttemptAt===null||Date.parse(s.nextAttemptAt)<=now);
// Earliest next attempt, only while every feed is still waiting for its turn.
function nextAttempt(view:View,now:number):string|null{
 return hasEligibleFeed(view,now)?null:(view.sources??[]).flatMap(s=>s.nextAttemptAt===null?[]:[s.nextAttemptAt]).sort()[0]??null;
}
// What happened to the last fetch, in terms of what is really saved. Null means
// there are headlines and nothing to explain.
export function newsNotice(view:View,{running,result}:NewsRefresh,now:number):string|null{
 const {briefing}=view,due=nextAttempt(view,now),next=due===null?'':' The feeds can be tried again after '+formatPlannerInstant(due)+'.';
 if(briefing.data===null){
  if(running)return 'No headlines saved yet. Fetching them now…';
  if(result&&!result.ok)return 'Couldn’t fetch headlines: '+failureReason(result.failure)+'. Nothing is saved yet.'+next;
  return due===null?'No headlines saved yet.':'The news feeds were tried but returned no headlines.'+next;
 }
 if(running||!result)return null;
 const saved=' Still showing headlines saved '+formatPlannerInstant(briefing.freshness.observedAt)+'.';
 if(!result.ok)return 'Couldn’t refresh: '+failureReason(result.failure)+'.'+saved;
 if(result.claimed===0)return 'No feeds are due yet.'+saved+next;
 if(result.published===0)return 'The feeds returned nothing new.'+saved+next;
 return result.published+' of '+result.claimed+' feeds updated.'+(result.published<result.claimed?' Earlier headlines from the others are shown where available.':'');
}
