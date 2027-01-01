import type {Directory} from '../../../../api/src/modules/gateway/domain';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import type {CalendarEvent} from '../../../../../packages/shared-core/calendar';
import type {DailyPriorities} from '../../../../../packages/shared-core/daily-overview';
import type {Festival} from '../intelligence/public-intelligence-model';
import {festivalEnglish,festivalHref,festivalTitle,withLeave} from '../intelligence/festival-year-model';
import {FESTIVAL_SPELLINGS} from '../intelligence/festival-names';
import {istNow} from '../productivity/date-reader';
import {taskDate,taskDateText,type TaskDate} from '../productivity/typed-task';
import type {SectionIconName} from './section-art';
import {workspaceHref} from './workspace-navigation';
// What the one box can open, built from what the workspace has already read. No request is made here.
export type FindKind='task'|'page'|'app'|'event'|'festival';
export type FindItem=Readonly<{key:string;kind:FindKind;title:string;english?:string;words:string;address?:string;detail:string;icon:SectionIconName;href:string}>;
export type FindPage=Readonly<{id:string;title:string;icon:SectionIconName;href:string;words:string}>;
// Other words a page may be looked for by.
export const PAGE_WORDS:Readonly<Record<string,string>>={'':'home',productivity:'todo','google-calendar':'events schedule meetings',gateway:'apps links websites',health:'steps weight sugar pressure','health-medical':'health tablets','health-entries':'wellness health history edit delete readings','health-setup':'wellness health bmi goal range csv file','health-workouts':'wellness health exercise gym fitness training plan strength sets reps stairs','health-doctor':'health wellness appointment print report',bills:'finance payments rent subscriptions insurance autopay',expenses:'spending spent money budget categories limits upi cash',outings:'trips travel places visited days out past',learning:'interview questions answers study practice topics',github:'pull requests prs issues',weather:'forecast rain temperature',calendar:'holidays',credits:'sources licences'};
export type FindSources=Readonly<{pages:readonly FindPage[];directory:Directory|null;festivals:readonly Festival[];events:readonly CalendarEvent[];priorities:DailyPriorities|null}>;
const spoken=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'long',month:'long'});
const dayWords=(date:string)=>spoken.format(new Date(date+'T00:00:00Z'));
// An event already running is listed under today.
function eventDate({allDay,start}:CalendarEvent,today:string):TaskDate{
 const from=allDay?{date:start,minute:null}:istNow(Date.parse(start));
 return from.date<today?{date:today,minute:null}:from;
}
export function findItems({pages,directory,festivals,events,priorities}:FindSources,now:number):readonly FindItem[]{
 const today=istNow(now).date,planned=priorities?[...priorities.overdue.items,...priorities.today.items,...priorities.upcoming.items]:[];
 const due=(at:string)=>{const when=taskDate(at);return when?', '+taskDateText(when,now):'';};
 const category=new Map((directory?.categories??[]).map(({id,label})=>[id,label] as const));
 // Only the next one of a repeating event, so a weekly class does not fill the list.
 const next=new Map<string,TaskDate&Readonly<{location:string|null}>>();
 for(const event of [...events].sort((a,b)=>Date.parse(a.start)-Date.parse(b.start)))if(!next.has(event.title))next.set(event.title,{...eventDate(event,today),location:event.location});
 const ahead=withLeave(festivals).filter(festival=>festival.date>=today);
 return [
  // The stored title also holds the address behind a link's words.
  ...planned.map((item):FindItem=>({key:item.kind+':'+item.id,kind:'task',title:plainTitle(item.title),words:item.kind+' planner',address:item.title,detail:(item.kind==='goal'?'Goal':'Task')+due(item.due),icon:'planner',href:workspaceHref('productivity',{view:item.kind,id:item.id})!})),
  ...pages.map((page):FindItem=>({key:'page:'+page.id,kind:'page',title:page.title,words:'page '+page.words,detail:'Page',icon:page.icon,href:page.href})),
  ...(directory?.links??[]).map((link):FindItem=>({key:'app:'+link.id,kind:'app',title:link.label,words:'application '+(category.get(link.categoryId)??''),detail:'Application',icon:'applications',href:link.url})),
  ...[...next].map(([title,event]):FindItem=>({key:'event:'+title,kind:'event',title,words:'calendar event '+(event.location??'')+' '+dayWords(event.date),detail:'Event, '+taskDateText(event,now),icon:'calendar',href:workspaceHref('google-calendar')!})),
  ...ahead.map((festival):FindItem=>({key:'festival:'+festival.id,kind:'festival',title:festivalTitle(festival),english:festivalEnglish(festival),words:'festival holiday '+dayWords(festival.date)+' '+festival.title+' '+festivalTitle(festival).replace(/ /g,'')+' '+(FESTIVAL_SPELLINGS.get(festival.id)??''),detail:'Festival, '+taskDateText({date:festival.date,minute:null},now),icon:'festivals',href:festivalHref(festival)}))
 ];
}
const plain=(text:string)=>text.normalize('NFKD').replace(/[\u0300-\u036f’']/g,'').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim();
const WEIGHT:Readonly<Record<FindKind,number>>={task:9,page:8,app:6,event:5,festival:3};
// The words differ by one letter added, missing or changed, or by two neighbours swapped.
function near(a:string,b:string):boolean{
 if(Math.abs(a.length-b.length)>1)return false;
 let i=0;while(i<a.length&&a[i]===b[i])i++;
 const x=a.slice(i),y=b.slice(i);
 return x.slice(1)===y.slice(1)||x.slice(1)===y||x===y.slice(1)||x[0]===y[1]&&x[1]===y[0]&&x.slice(2)===y.slice(2);
}
// A festival is also known by its English name, which counts as much as the one shown.
const nameOf=(item:FindItem)=>item.english??item.title;
// Every typed word must be found. Titles beat other words, and whole or leading words beat fragments.
// A link's address comes last, so that tasks with links do not push out a page looked for by its own words.
function score(item:FindItem,name:string,wanted:string):number{
 const title=plain(name),words=title.split(' '),extra=plain(item.words).split(' '),address=plain(item.address??'').split(' '),tokens=wanted.split(' ');
 let total=title===wanted?100:title.startsWith(wanted)?70:0;
 for(const token of tokens){
  const value=words.includes(token)?30:words.some(word=>word.startsWith(token))?24:token.length>2&&title.includes(token)?12:extra.some(word=>word.startsWith(token))?8:token.length>3&&words.some(word=>near(token,word))?6:address.some(word=>word.startsWith(token))?1:0;
  if(value===0)return 0;
  total+=value;
 }
 return total/(1+tokens.length*.1)+WEIGHT[item.kind];
}
export function find(items:readonly FindItem[],query:string,limit=7):readonly FindItem[]{
 const wanted=plain(query);if(!wanted)return [];
 return items.map(item=>({item,value:Math.max(score(item,item.title,wanted),score(item,nameOf(item),wanted))})).filter(({value})=>value>0).sort((a,b)=>b.value-a.value||nameOf(a.item).localeCompare(nameOf(b.item),'en-IN')).slice(0,limit).map(({item})=>item);
}
export type FindMode='find'|'add';
export type FindEntry=FindItem|Readonly<{key:'add';kind:'add'}>;
const ADD:FindEntry=Object.freeze({key:'add',kind:'add'});
const FIRST=['page:productivity','page:google-calendar','page:gateway','page:weather'];
// The list and the entry that Enter chooses (-1 for none). Adding comes first when a date was
// read or the box was opened to add. Otherwise it follows what was found, and is not chosen
// by itself while something is still loading, because that may be what was asked for.
export function findEntries(items:readonly FindItem[],text:string,task:Readonly<{title:string;dated:boolean}>,{mode,canAdd,loading}:Readonly<{mode:FindMode;canAdd:boolean;loading:boolean}>):Readonly<{entries:readonly FindEntry[];first:number}>{
 if(!text.trim()){
  const entries=mode==='add'?[]:[...items.filter(item=>item.kind==='task').slice(0,3),...FIRST.flatMap(key=>items.filter(item=>item.key===key))];
  return {entries,first:entries.length>0?0:-1};
 }
 const direct=find(items,text),adding=canAdd&&task.title!=='';
 // "dentist friday 5pm" also looks for "dentist".
 const found=task.dated?[...direct,...find(items,task.title).filter(item=>!direct.includes(item))].slice(0,7):direct;
 if(!adding)return {entries:found,first:found.length>0?0:-1};
 if(mode==='add'||task.dated)return {entries:[ADD,...found],first:0};
 return {entries:[...found,ADD],first:found.length>0||!loading?0:-1};
}
export type SourceState='absent'|'loading'|'failed'|'ready';
export type NamedSource=Readonly<{name:string;state:SourceState}>;
const list=new Intl.ListFormat('en-GB',{type:'conjunction'});
const named=(sources:readonly NamedSource[],...states:readonly SourceState[])=>list.format(sources.filter(source=>states.includes(source.state)).map(source=>source.name));
export const searchedText=(sources:readonly NamedSource[])=>'Searches '+named(sources,'ready','loading')+'. Notes are encrypted, so they are not searched.';
export function sourceTrouble(sources:readonly NamedSource[]):string{
 const loading=named(sources,'loading'),failed=named(sources,'failed');
 return [loading&&'Still loading '+loading+'.',failed&&'Couldn’t load '+failed+', so nothing from there is shown.'].filter(Boolean).join(' ');
}
