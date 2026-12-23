// Public page names only. The URL is a view selector, never an admission token.
// Root fragments preserve the existing authenticated Pages document allowlist.
const routes={intelligence:'news',calendar:'festivals',productivity:'planner',health:'wellness','health-medical':'wellness-medical',gateway:'applications',finance:'finance',automation:'notifications',notes:'notes',prompts:'prompts'} as const;
const homeHref='/#/overview';
export function workspaceHref(id:string):string|null{
 if(id==='')return homeHref;
 return Object.hasOwn(routes,id)?'/#/'+routes[id as keyof typeof routes]:null;
}
export type WorkspaceRoute=Readonly<{id:string;href:string;replace:boolean}>;
export function resolveWorkspaceRoute(hash:string,admitted:readonly string[]):WorkspaceRoute{
 if(hash===''||hash==='#/overview')return {id:'',href:homeHref,replace:false};
 for(const id of admitted){if(id==='')continue;const href=workspaceHref(id);if(href!==null&&hash===href.slice(1))return {id,href,replace:false};}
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
