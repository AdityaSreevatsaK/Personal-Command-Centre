import type {Category} from '../intelligence/public-intelligence-model';
import type {FestivalFilter} from '../intelligence/festival-year-model';
import type {ShortcutView} from '../gateway/shortcuts';
import {isDated,readDated,type WellnessRange} from '../health/wellness-period';
// The address is a view selector, never an admission token. It carries page
// names, record ids, dates, filter names and, for Wellness only, a slug of the
// chosen profile's name. Search text, tags and record content never go in it.
// `calendar` is the older id of the Festivals page. The owner's Google Calendar is `google-calendar`.
const routes={intelligence:'news',calendar:'festivals','google-calendar':'calendar',productivity:'planner',health:'wellness','health-medical':'wellness-medical','health-entries':'wellness-entries','health-setup':'wellness-setup','health-doctor':'wellness-doctor','health-workouts':'wellness-workouts',gateway:'applications',finance:'finance',automation:'notifications',notes:'notes',prompts:'prompts',bills:'bills',outings:'outings',expenses:'expenses',learning:'learning',github:'github',weather:'weather',credits:'credits'} as const;
export type PlannerStatus='all'|'open'|'complete';
// The tabs of the Workouts page, and the workout being logged. Without one, today.
export type WorkoutView='week'|'history'|'plan'|'log';
// One view, selection, item or day within a page.
export type RouteFocus=
 Readonly<{view:'today'}|{view:'day';date:string;filter?:FestivalFilter}|{view:'task'|'goal';id:string}|{view:'desk';desk:Category}>
 |Readonly<{view:'list';status:PlannerStatus}>
 |Readonly<{view:'filter';filter:FestivalFilter}>
 |Readonly<{view:'apps';tab:ShortcutView;category:string|null}>
 |Readonly<{view:'profile';slug:string;range:WellnessRange;tab?:WorkoutView}>
 // One note or prompt, its form, or the form for a new one.
 |Readonly<{view:'record';id:string;editing:boolean}|{view:'new-record'}>
 // Learning corner, one question at a time.
 |Readonly<{view:'practice'}>;
const desks:Readonly<Record<Category,string>>={karnataka:'karnataka',national:'national',international:'international',politics:'politics',economy:'economy',technology:'technology',ai_ml:'ai-ml',sport:'sport'};
const filters:Readonly<Record<FestivalFilter,string>>={major:'major',hindu:'hindu',other:'other',holiday:'holidays',all:'all'};
const tabs:readonly ShortcutView[]=['all','favourites','recent','entertainment','engineering'];
const workoutViews:readonly WorkoutView[]=['week','history','plan','log'];
const ranges:Readonly<Record<string,WellnessRange>>={'7-days':7,'30-days':30,'90-days':90,'all-time':'all'};
// The period of an address that names none: the Wellness graphs open on the last 30 days, and every
// other page covers all time.
export const openingPeriod=(id:string):WellnessRange=>id==='health'?30:'all';
// The other Wellness pages of one profile live under the same address, each by its own word.
const sections:Readonly<Record<string,string>>={'health-medical':'medical','health-entries':'entries','health-setup':'setup','health-workouts':'workouts'};
// A month or two dates. What looks like one and is none opens the page's usual period instead.
const datedPeriod=(id:string,part:string):WellnessRange|undefined=>readDated(part)??(/^\d{4}-\d/.test(part)?openingPeriod(id):undefined);
const hasPeriod=(id:string)=>id==='health'||id==='health-entries';
const named=<K extends string>(map:Readonly<Record<K,string>>,segment:string):K|null=>(Object.keys(map) as K[]).find(key=>map[key]===segment)??null;
const calendarDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const recordId=(value:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(value);
// Whatever a browser may be sent to in place of a record's id, so that page can say it was not found.
const addressPart=(value:string)=>/^(?:[A-Za-z0-9_-]|%[0-9A-Fa-f]{2})+$/.test(value);
const slugShape=(value:string)=>/^[\p{L}\p{M}\p{N}-]{1,80}$/u.test(value);
function decoded(segment:string):string|null{try{return decodeURIComponent(segment);}catch{return null;}}

// The only addresses accepted below a page. Anything else is refused whole.
function parseFocus(id:string,segments:readonly string[]):RouteFocus|null{
 const [first='',second,third,...rest]=segments;
 if(rest.length>0)return null;
 if(id==='health'||Object.hasOwn(sections,id)){
  const slug=decoded(first),section=sections[id],[part,extra]=section===undefined?[second,third]:[third];
  if(slug===null||!slugShape(slug)||section!==undefined&&second!==section||extra!==undefined)return null;
  if(part===undefined)return {view:'profile',slug,range:openingPeriod(id)};
  const range=hasPeriod(id)?ranges[part]??datedPeriod(id,part):undefined,tab=id==='health-workouts'?workoutViews.find(view=>view===part):undefined;
  return range!==undefined?{view:'profile',slug,range}:tab?{view:'profile',slug,range:'all',tab}:null;
 }
 if(id==='gateway'){
  const tab=tabs.find(t=>t===first);
  if(first==='category')return second!==undefined&&recordId(second)&&third===undefined?{view:'apps',tab:'all',category:second}:null;
  if(!tab||second!==undefined&&!(second==='category'&&third!==undefined&&recordId(third)))return null;
  return {view:'apps',tab,category:third??null};
 }
 if(id==='calendar'&&second==='day'){const filter=named(filters,first);return filter&&third!==undefined&&calendarDate(third)?{view:'day',date:third,filter}:null;}
 if(third!==undefined)return null;
 if(id==='notes'||id==='prompts'){
  if(first==='new')return second===undefined?{view:'new-record'}:null;
  return addressPart(first)&&(second===undefined||second==='edit')?{view:'record',id:first,editing:second!==undefined}:null;
 }
 if(id==='learning')return first==='practice'&&second===undefined?{view:'practice'}:null;
 if(id==='productivity'){
  if(first==='today')return second===undefined?{view:'today'}:null;
  // `goals` is an address from before goals became tasks. It opens the same list, and is then rewritten.
  if(first==='tasks'||first==='goals')return second===undefined?{view:'list',status:'all'}:second==='open'||second==='complete'?{view:'list',status:second}:null;
  if((first==='task'||first==='goal')&&second!==undefined&&recordId(second))return {view:first,id:second};
 }
 if((id==='productivity'||id==='calendar')&&first==='day')return second!==undefined&&calendarDate(second)?{view:'day',date:second}:null;
 if(second!==undefined)return null;
 if(id==='calendar'){const filter=named(filters,first);return filter?{view:'filter',filter}:null;}
 if(id==='intelligence'){const desk=named(desks,first);return desk?{view:'desk',desk}:null;}
 return null;
}
function focusSegments(id:string,focus:RouteFocus):string[]{
 switch(focus.view){
  case 'today':return ['today'];
  case 'day':return [...(id==='calendar'&&focus.filter?[filters[focus.filter]??'']:[]),'day',focus.date];
  case 'task':case 'goal':return [focus.view,focus.id];
  case 'desk':return [desks[focus.desk]??''];
  case 'list':return focus.status==='all'?['tasks']:['tasks',focus.status];
  case 'filter':return [filters[focus.filter]??''];
  case 'apps':return [...(focus.tab==='all'&&focus.category!==null?[]:[focus.tab]),...(focus.category===null?[]:['category',focus.category])];
  case 'record':return focus.editing?[focus.id,'edit']:[focus.id];
  case 'new-record':return ['new'];
  case 'practice':return ['practice'];
  // Wellness always names its period, so a shared or saved address keeps it. All entries names every one but all time.
  case 'profile':return [encodeURIComponent(focus.slug),...(Object.hasOwn(sections,id)?[sections[id]!]:[]),...(id==='health-workouts'&&focus.tab?[focus.tab]:hasPeriod(id)&&(id==='health'||focus.range!=='all')?[focus.range==='all'?'all-time':isDated(focus.range)?focus.range:focus.range+'-days']:[])];
 }
}
export function workspaceHref(id:string,focus?:RouteFocus):string|null{
 if(id==='')return focus?null:'/';
 if(!Object.hasOwn(routes,id))return null;
 const page='/'+routes[id as keyof typeof routes];
 if(!focus)return page;
 const segments=focusSegments(id,focus);
 if(!parseFocus(id,segments))return null;
 return (Object.hasOwn(sections,id)?'/wellness':page)+'/'+segments.join('/');
}
// The festival list an address opens. A day without a list is an older address: it lists every date,
// so its festival is always there.
export const festivalList=(focus:RouteFocus|null|undefined):FestivalFilter=>focus?.view==='filter'?focus.filter:focus?.view==='day'?focus.filter??'all':'hindu';
export type WorkspaceRoute=Readonly<{id:string;href:string;replace:boolean;focus?:RouteFocus}>;
const overview=(replace:boolean):WorkspaceRoute=>({id:'',href:'/',replace});
// `#/…` addresses from before real paths are still followed, then rewritten.
export function resolveWorkspaceRoute(location:Readonly<{pathname:string;hash:string}>,admitted:readonly string[]):WorkspaceRoute{
 const legacy=location.hash.startsWith('#/'),path=legacy?location.hash.slice(1):location.pathname;
 if(path==='/')return overview(legacy);
 if(path==='/overview')return overview(true);
 let [,page,...segments]=path.split('/');
 const within=page==='wellness'&&segments[1]!==undefined?named(sections,segments[1]):null;
 // The older desk address carried the internal desk name.
 if(legacy&&page==='news'&&segments.length===2&&segments[0]==='desk')segments=[Object.hasOwn(desks,segments[1]!)?desks[segments[1] as Category]:''];
 for(const id of admitted){
  if(id==='')continue;
  if(within?id!==within:!Object.hasOwn(routes,id)||routes[id as keyof typeof routes]!==page)continue;
  const focus=segments.length===0?undefined:parseFocus(id,segments);
  if(focus===null)break;
  const href=workspaceHref(id,focus);
  if(href===null)break;
  return {id,href,replace:legacy||href!==location.pathname,...(focus?{focus}:{})};
 }
 // Never follow or persist an unknown or unavailable destination.
 return overview(true);
}
// Readable address part for each profile. A shared or empty slug takes the slot number.
export function profileSlugs(profiles:readonly Readonly<{id:string;name:string;slot:number}>[]):ReadonlyMap<string,string>{
 const base=(name:string)=>[...name.normalize('NFC').toLocaleLowerCase('en').replace(/[^\p{L}\p{M}\p{N}]+/gu,'-').replace(/^-+|-+$/g,'')].slice(0,70).join('')||'profile';
 const bases=profiles.map(p=>base(p.name));
 return new Map(profiles.map((p,i)=>[p.id,bases.indexOf(bases[i]!)===bases.lastIndexOf(bases[i]!)?bases[i]!:bases[i]+'-'+p.slot]));
}
export function plainWorkspaceClick(event:Readonly<{button:number;ctrlKey:boolean;metaKey:boolean;shiftKey:boolean;altKey:boolean;defaultPrevented:boolean}>):boolean{
 return event.button===0&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey&&!event.defaultPrevented;
}
// `start` is the depth at which the current stay on one screen began. A screen is a page id:
// tabs, filters, people, periods, days and items of one page all belong to the same stay.
export type HistoryMark=Readonly<{depth:number;start:number;address:string;screen:string}>;
type SavedMark={pccDepth?:unknown;pccStart?:unknown}|null;
const isDepth=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
// An entry keeps its numbers. A new entry counts one on, unless it replaced the same address.
// Entries from before `pccStart` was kept count as a stay of their own.
export function historyMark(state:unknown,previous:HistoryMark|null,address:string,screen:string):HistoryMark{
 const saved=state as SavedMark,depth=saved?.pccDepth,start=saved?.pccStart;
 if(isDepth(depth))return {depth,start:isDepth(start)&&start<=depth?start:depth,address,screen};
 if(!previous)return {depth:0,start:0,address,screen};
 const next=previous.address===address?previous.depth:previous.depth+1;
 return {depth:next,start:previous.screen===screen?previous.start:next,address,screen};
}
// How many entries back the previous screen is, or 0 when the visitor arrived on this one.
export function stepsToPreviousScreen(state:unknown):number{
 const {depth,start}=historyMark(state,null,'','');
 return start===0?0:depth-start+1;
}
