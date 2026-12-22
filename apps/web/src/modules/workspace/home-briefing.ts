import type {Festival,Headline,View} from '../intelligence/public-intelligence-model';
import {festivalMatches} from '../intelligence/festival-year-model';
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
 return {state:current?'current':'older',observedAt,lead,more:[...first,...repeat].slice(0,3)};
}
export type NextFestival=Readonly<{festival:Festival;days:number;sameDay:readonly string[]}>;
// Observances only: government leave rows can repeat the same festival.
export function nextFestival(view:View,now:number):NextFestival|null{
 const today=dayOf(now),rows=(view.calendar.data??[]).filter(e=>e.date>=today&&(festivalMatches(e,'hindu')||festivalMatches(e,'other')));
 const festival=[...rows].sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0)[0];if(!festival)return null;
 return {festival,days:Math.round((Date.parse(festival.date)-Date.parse(today))/DAY),sameDay:rows.filter(e=>e.date===festival.date&&e.id!==festival.id).map(e=>e.title)};
}
