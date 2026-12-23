import type {Category} from '../intelligence/public-intelligence-model';
// Public page names, record ids and dates only, never private text. The URL is a
// view selector, never an admission token.
// Root fragments preserve the existing authenticated Pages document allowlist.
const routes={intelligence:'news',calendar:'festivals',productivity:'planner',health:'wellness','health-medical':'wellness-medical',gateway:'applications',finance:'finance',automation:'notifications',notes:'notes',prompts:'prompts',github:'github'} as const;
const homeHref='/#/overview';
// One item or day within a page.
export type RouteFocus=Readonly<{view:'today'}|{view:'day';date:string}|{view:'task'|'goal';id:string}|{view:'desk';desk:Category}>;
const desks:Record<Category,true>={karnataka:true,national:true,international:true,politics:true,economy:true,technology:true,ai_ml:true,sport:true};
const calendarDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
// The only addresses accepted below a page. Anything else is refused whole.
function parseFocus(id:string,path:string):RouteFocus|null{
 const [view,value,...rest]=path.split('/');
 if(rest.length>0)return null;
 if(id==='productivity'){
  if(view==='today')return value===undefined?{view}:null;
  if((view==='task'||view==='goal')&&value!==undefined&&/^[A-Za-z0-9_-]{1,128}$/.test(value))return {view,id:value};
 }
 if((id==='productivity'||id==='calendar')&&view==='day'&&value!==undefined&&calendarDate(value))return {view,date:value};
 if(id==='intelligence'&&view==='desk'&&value!==undefined&&Object.hasOwn(desks,value))return {view,desk:value as Category};
 return null;
}
const focusPath=(focus:RouteFocus)=>focus.view==='today'?focus.view:focus.view+'/'+(focus.view==='day'?focus.date:focus.view==='desk'?focus.desk:focus.id);
export function workspaceHref(id:string,focus?:RouteFocus):string|null{
 if(id==='')return focus?null:homeHref;
 if(!Object.hasOwn(routes,id))return null;
 const page='/#/'+routes[id as keyof typeof routes];
 if(!focus)return page;
 const path=focusPath(focus);
 return parseFocus(id,path)?page+'/'+path:null;
}
export type WorkspaceRoute=Readonly<{id:string;href:string;replace:boolean;focus?:RouteFocus}>;
export function resolveWorkspaceRoute(hash:string,admitted:readonly string[]):WorkspaceRoute{
 if(hash===''||hash==='#/overview')return {id:'',href:homeHref,replace:false};
 for(const id of admitted){
  if(id==='')continue;const href=workspaceHref(id);if(href===null)continue;
  const page=href.slice(1);
  if(hash===page)return {id,href,replace:false};
  const focus=hash.startsWith(page+'/')?parseFocus(id,hash.slice(page.length+1)):null;
  if(focus)return {id,href:'/'+hash,replace:false,focus};
 }
 // Do not decode, follow or persist arbitrary fragments or denied destinations.
 return {id:'',href:homeHref,replace:true};
}
export function plainWorkspaceClick(event:Readonly<{button:number;ctrlKey:boolean;metaKey:boolean;shiftKey:boolean;altKey:boolean;defaultPrevented:boolean}>):boolean{
 return event.button===0&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey&&!event.defaultPrevented;
}
export type HistoryMark=Readonly<{depth:number;hash:string}>;
// An entry keeps its number. A new entry counts one on, unless it replaced the same address.
export function historyDepth(state:unknown,previous:HistoryMark|null,hash:string):number{
 const saved=(state as {pccDepth?:unknown}|null)?.pccDepth;
 if(typeof saved==='number'&&Number.isSafeInteger(saved)&&saved>=0)return saved;
 if(!previous)return 0;
 return previous.hash===hash?previous.depth:previous.depth+1;
}
