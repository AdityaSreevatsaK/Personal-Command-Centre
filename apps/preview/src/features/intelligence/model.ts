export const categories = ['national','international','politics','ai_ml','technology','economy'] as const;
export type Category = typeof categories[number];
export const labels: Record<Category,string> = {national:'National',international:'International',politics:'Politics & geopolitics',ai_ml:'AI & ML',technology:'Technology',economy:'Business & economy'};
export type Headline = Readonly<{id:string; title:string; summary:string; category:Category; publishedAt:string; eventDate:string|null}>;
export type CalendarEvent = Readonly<{id:string; title:string; date:string; description:string}>;
export type Scenario = 'fresh'|'stale'|'unavailable';
export type Briefing = {freshness:{status:'fresh'|'stale';observedAt:string};coverage:'partial';data:{localDate:string;headlines:readonly Headline[]}} | {freshness:{status:'unavailable';observedAt:null};coverage:'unknown';data:null};
export interface IntelligenceReadPort {readBriefing(scenario:Scenario):Briefing; readCalendar():readonly CalendarEvent[];}
export const demoDay='2026-12-15';
const headlines: readonly Headline[] = [
{id:'n1',title:'Example city trials a neighbourhood library network',summary:'Fictional civic programme explores shared reading spaces and accessible opening hours.',category:'national',publishedAt:'2026-12-15T00:30:00.000Z',eventDate:null},
{id:'n2',title:'Imaginary research alliance shares a climate dataset',summary:'A made-up international collaboration illustrates cross-border science coverage.',category:'international',publishedAt:'2026-12-15T00:20:00.000Z',eventDate:null},
{id:'n3',title:'Fictional regional council debates a trade framework',summary:'An invented policy discussion demonstrates a geopolitics briefing item.',category:'politics',publishedAt:'2026-12-15T00:10:00.000Z',eventDate:null},
{id:'n4',title:'Example research team compares agent evaluation methods',summary:'A fictional experiment illustrates how model reliability might be summarised.',category:'ai_ml',publishedAt:'2026-12-14T23:50:00.000Z',eventDate:'2026-12-14'},
{id:'n5',title:'Imaginary developer platform tests a simpler release workflow',summary:'A made-up software engineering update about reproducible builds.',category:'technology',publishedAt:'2026-12-14T23:40:00.000Z',eventDate:null},
{id:'n6',title:'Example cooperative explores local supply-chain improvements',summary:'A fictional business report demonstrates economy coverage.',category:'economy',publishedAt:'2026-12-14T23:30:00.000Z',eventDate:null}
];
const events: readonly CalendarEvent[] = [
{id:'e1',title:'Example festival A',date:'2026-12-18',description:'Invented calendar entry; not a religious observance or verified date.'},
{id:'e2',title:'Example festival B',date:'2026-12-24',description:'Fictional example for a calendar detail view.'},
{id:'e3',title:'Example festival C',date:'2027-01-07',description:'Invented entry demonstrating navigation to the next month.'}
];
// Same freshness/coverage/null semantics as the published cache projection; intentionally no cross-repo import or authority simulation.
// Preview-only data is never an admitted/persisted cache record.
export const fixturePort: IntelligenceReadPort = {
 readBriefing(scenario) {
  if(scenario==='unavailable') return {freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null};
  return {freshness:{status:scenario,observedAt:'2026-12-15T01:00:00.000Z'},coverage:'partial',data:{localDate:demoDay,headlines:headlines.map(x=>({...x}))}};
 },
 readCalendar(){return events.map(x=>({...x}));}
};
export function filterHeadlines(items:readonly Headline[],category:Category|'all',query:string):Headline[]{const q=query.trim().toLowerCase();return items.filter(x=>(category==='all'||x.category===category)&&(!q||`${x.title} ${x.summary} ${labels[x.category]}`.toLowerCase().includes(q)));}
export function moveMonth(month:string,delta:number):string {const d=new Date(`${month}-01T00:00:00.000Z`);d.setUTCMonth(d.getUTCMonth()+delta);return d.toISOString().slice(0,7);}
export function calendarDays(month:string):(string|null)[]{const first=new Date(`${month}-01T00:00:00.000Z`);const offset=(first.getUTCDay()+6)%7;const count=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();return [...Array.from({length:offset},()=>null),...Array.from({length:count},(_,i)=>`${month}-${String(i+1).padStart(2,'0')}`)];}
export const eventsOn=(items:readonly CalendarEvent[],day:string)=>items.filter(x=>x.date===day);
export const upcoming=(items:readonly CalendarEvent[],day:string)=>items.filter(x=>x.date>=day).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,3);
export const prettyDay=(day:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${day}T00:00:00Z`));
export const prettyMonth=(month:string)=>new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${month}-01T00:00:00Z`));
export const prettyInstant=(instant:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata',timeZoneName:'short'}).format(new Date(instant));
