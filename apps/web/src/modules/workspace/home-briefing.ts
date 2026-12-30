import type {Festival,Headline,View} from '../intelligence/public-intelligence-model';
import {homeTopStories} from '../intelligence/public-intelligence-model';
import {festivalMatches,festivalTitle,homepageFestivals,isMajorFestival} from '../intelligence/festival-year-model';
import {formatPlannerInstant} from '../productivity/planner-presentation';
import type {NewsRefresh} from './public-news';
import {failureReason,type Reading} from './resilient-read';
// Projections of the already validated reader response. No request or new facts.
const DAY=86400000,IST=330*60000;
const dayOf=(now:number)=>new Date(now+IST).toISOString().slice(0,10);
export type HomeHeadlines=Readonly<{state:'current'|'older';observedAt:string;lead:Headline|null;more:readonly Headline[]}>;
// At most five stories, all above the importance threshold. A quiet day has no
// lead, and says so rather than filling the card.
export function homeHeadlines(view:View,now:number):HomeHeadlines|null{
 const {briefing}=view;if(briefing.data===null)return null;
 const [lead=null,...more]=homeTopStories(view,now);
 const observedAt=briefing.freshness.observedAt,current=briefing.freshness.status==='fresh'&&now-Date.parse(observedAt)<DAY;
 return {state:current?'current':'older',observedAt,lead,more};
}
export type UpcomingFestival=Readonly<{festival:Festival;title:string;days:number;sameDay:readonly string[]}>;
// Hindu festivals only, by the same rule as the Festivals page's Hindu filter, which
// leaves out rows that only record a day of leave. One entry per date, named as on
// that page. The first is today's or the next one of any size; only major ones
// follow it. A major one leads its date. Hidden ones are passed over.
export function upcomingFestivals(view:View,now:number,limit=3,hidden:ReadonlySet<string>=new Set()):readonly UpcomingFestival[]{
 const today=dayOf(now),rows=homepageFestivals(view.calendar.data??[],hidden).filter(e=>e.date>=today&&festivalMatches(e,'hindu'));
 const first=rows.map(e=>e.date).sort()[0];
 if(first===undefined)return [];
 const later=rows.filter(e=>e.date>first&&isMajorFestival(e)).map(e=>e.date);
 return [first,...[...new Set(later)].sort()].slice(0,limit).flatMap(date=>{
  const [festival,...others]=rows.filter(e=>e.date===date).sort((a,b)=>Number(isMajorFestival(b))-Number(isMajorFestival(a)));
  return festival?[{festival,title:festivalTitle(festival),days:Math.round((Date.parse(date)-Date.parse(today))/DAY),sameDay:others.map(festivalTitle)}]:[];
 });
}
// "Friday, 15 January", with the year only when it is not the current one.
export function festivalDay(date:string,now:number):string{
 const at=new Date(date+'T00:00:00Z'),part=(options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'}).format(at);
 return part({weekday:'long'})+', '+part({day:'numeric',month:'long'})+(date.slice(0,4)===dayOf(now).slice(0,4)?'':' '+date.slice(0,4));
}
export const countdown=(days:number)=>days===0?'Today':days===1?'Tomorrow':'in '+days+' days';
export const eligibleFeeds=(view:View,now:number)=>(view.sources??[]).filter(s=>s.nextAttemptAt===null||Date.parse(s.nextAttemptAt)<=now);
export const hasEligibleFeed=(view:View,now:number)=>eligibleFeeds(view,now).length>0;
// Without a valid news policy the server answers with the festivals only and names no feeds, so
// there is nothing to show and nothing to refresh.
export const newsSwitchedOff=(view:View)=>view.briefing.data===null&&!view.sources;
// What happened to the last fetch, in terms of what is really saved. Null means
// there are headlines and nothing to explain. A background refresh stays silent
// while headlines are shown, because their age is already on the page.
export function newsNotice(view:View,{running,automatic,result}:NewsRefresh,now:number):string|null{
 const {briefing}=view,recent=!running&&!automatic&&result?.ok&&result.claimed===0?'The feeds were checked less than five minutes ago.':null;
 if(newsSwitchedOff(view))return 'News is switched off: the site has no valid news policy. Festivals are not affected.';
 if(briefing.data===null){
  if(running)return 'No headlines saved yet. Fetching them now…';
  if(result&&!result.ok)return 'Couldn’t fetch headlines: '+failureReason(result.failure)+'. Nothing is saved yet.';
  if(recent)return recent+' No headlines are saved yet.';
  return hasEligibleFeed(view,now)?'No headlines saved yet.':'The news feeds were tried but returned no headlines.';
 }
 if(running||automatic||!result)return null;
 const at=formatPlannerInstant(briefing.freshness.observedAt),saved=' Still showing headlines saved '+at+'.';
 if(!result.ok)return 'Couldn’t refresh: '+failureReason(result.failure)+'.'+saved;
 if(recent)return recent+' Showing headlines saved '+at+'.';
 if(result.published===0)return 'The feeds returned nothing new.'+saved;
 return result.published+' of '+result.claimed+' feeds updated.'+(result.published<result.claimed?' Earlier headlines from the others are shown where available.':'');
}
// Nothing is saved, but a fetch is running or the page is about to start one, so the
// answer is not final yet.
export const awaitingHeadlines=(view:View,{running,result}:NewsRefresh,now:number)=>view.briefing.data===null&&(running||result===null&&hasEligibleFeed(view,now));
// What the homepage card says besides its headlines. Null is silent, so a routine load
// shows only the still placeholder (`waiting`). `troubled` means loading has failed for
// long enough to mention; `slow` means the same of a first fetch.
export function newsLines({data:view,pending,failure}:Reading<View>,refreshing:NewsRefresh,{troubled,slow}:Readonly<{troubled:boolean;slow:boolean}>,now:number):Readonly<{waiting:boolean;note:string|null;stale:string|null}>{
 if(view===null)return {waiting:pending,note:!pending?'News and festivals couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'.':troubled?'Still trying to load news and festivals…':null,stale:null};
 const stale=!troubled?null:pending?'Still trying to update…':failure?'Couldn’t update: '+failureReason(failure)+'. Showing what was loaded earlier.':null;
 if(view.briefing.data!==null)return {waiting:false,note:null,stale};
 const quiet=awaitingHeadlines(view,refreshing,now)&&!slow;
 return {waiting:refreshing.running||quiet,note:quiet?null:newsNotice(view,refreshing,now),stale};
}
