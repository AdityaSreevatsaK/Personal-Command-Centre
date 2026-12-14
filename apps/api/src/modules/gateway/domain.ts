// Pure launcher transitions. The trusted adapter supplies authorised scope and IDs.
// No storage, credentials, I/O, route registration or authentication here.
export type Category = Readonly<{id:string; label:string; order:number; revision:number}>;
export type Link = Readonly<{id:string; categoryId:string; label:string; url:string; order:number; revision:number}>;
export type Directory = Readonly<{categories:readonly Category[]; links:readonly Link[]}>;
export type State = Readonly<{ownerId:string; directory:Directory}>;
export type Command =
  | {kind:'createCategory'; label:string; order:number}
  | {kind:'editCategory'; id:string; revision:number; label:string; order:number}
  | {kind:'deleteCategory'; id:string; revision:number}
  | {kind:'createLink'; categoryId:string; label:string; url:string; order:number}
  | {kind:'editLink'; id:string; revision:number; categoryId:string; label:string; url:string; order:number}
  | {kind:'deleteLink'; id:string; revision:number};
export type Failure = 'INVALID_INPUT'|'FORBIDDEN'|'NOT_FOUND'|'CONFLICT'|'PRECONDITION_REQUIRED'|'PRECONDITION_FAILED'|'RATE_LIMITED';
export type Result = {ok:true; state:State; changed:boolean}|{ok:false; code:Failure};
export const LIMITS = Object.freeze({categories:30, links:300, categoryLabel:80, linkLabel:120, url:2048, order:9999});
const badText = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
function id(value:unknown):value is string {return typeof value==='string' && value.length>0 && value.length<=128 && !/[^A-Za-z0-9_-]/.test(value)}
function integer(value:unknown,max:number,min=0):value is number {return typeof value==='number' && Number.isSafeInteger(value) && value>=min && value<=max}
function label(value:unknown,max:number):string|null {
  if(typeof value!=='string'||value.length>max*2||badText.test(value))return null;
  const trimmed=value.trim();return trimmed && [...trimmed].length<=max?trimmed:null;
}
export function httpsUrl(value:unknown):{url:string;host:string}|null {
  if(typeof value!=='string'||value.length>LIMITS.url||!/^https:\/\//i.test(value)||/[\s\\?#]/u.test(value)||badText.test(value))return null;
  // Reject even empty userinfo and parser-normalised empty authority.
  const authority=value.slice(8).split('/')[0];
  if(!authority||authority.includes('@'))return null;
  try {const u=new URL(value);return u.protocol==='https:'&&u.hostname&&!u.username&&!u.password&&u.href.length<=LIMITS.url?{url:u.href,host:u.host}:null;}catch{return null;}
}
function sorted<T extends {id:string;order:number}>(rows:readonly T[]):T[]{return [...rows].sort((a,b)=>a.order-b.order||(a.id<b.id?-1:a.id>b.id?1:0))}
export function searchDirectory(directory:Directory,query:string):Directory {
  const q=query.trim().toLowerCase().slice(0,120);
  const categories=sorted(directory.categories), links=sorted(directory.links);
  if(!q)return {categories,links};
  const matching=new Set(categories.filter(c=>c.label.toLowerCase().includes(q)).map(c=>c.id));
  const found=links.filter(l=>matching.has(l.categoryId)||l.label.toLowerCase().includes(q)||(httpsUrl(l.url)?.host.toLowerCase().includes(q)??false));
  const visible=new Set([...matching,...found.map(l=>l.categoryId)]);
  return {categories:categories.filter(c=>visible.has(c.id)),links:found};
}
const fields:Record<Command['kind'],readonly string[]>={createCategory:['kind','label','order'],editCategory:['kind','id','revision','label','order'],deleteCategory:['kind','id','revision'],createLink:['kind','categoryId','label','url','order'],editLink:['kind','id','revision','categoryId','label','url','order'],deleteLink:['kind','id','revision']};
const fail=(code:Failure):Result=>({ok:false,code});
export function apply(state:State,authorisedOwner:string,raw:unknown,allocatedId?:string):Result {
  if(!id(authorisedOwner)||state.ownerId!==authorisedOwner)return fail('FORBIDDEN');
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('INVALID_INPUT');
  const o=raw as Record<string,unknown>,kind=o.kind;
  if(typeof kind!=='string'||!Object.hasOwn(fields,kind))return fail('INVALID_INPUT');
  const expected=fields[kind as Command['kind']];
  if(Object.keys(o).some(k=>!expected.includes(k)))return fail('INVALID_INPUT');
  const isCategory=kind.endsWith('Category'),create=kind.startsWith('create'),remove=kind.startsWith('delete');
  const {categories,links}=state.directory;
  const list=isCategory?categories:links;
  const target=create?allocatedId:o.id;
  if(!id(target))return fail('INVALID_INPUT');
  const old=list.find(r=>r.id===target);
  if(create){
    if(categories.some(r=>r.id===target)||links.some(r=>r.id===target))return fail('CONFLICT');
    if(list.length>=(isCategory?LIMITS.categories:LIMITS.links))return fail('RATE_LIMITED');
  }else{
    if(!old)return fail('NOT_FOUND');
    if(o.revision===undefined)return fail('PRECONDITION_REQUIRED');
    if(!integer(o.revision,Number.MAX_SAFE_INTEGER,1))return fail('INVALID_INPUT');
    if(o.revision!==old.revision)return fail('PRECONDITION_FAILED');
  }
  const done=(directory:Directory):Result=>({ok:true,state:{ownerId:state.ownerId,directory},changed:true});
  if(remove){
    if(isCategory&&links.some(l=>l.categoryId===target))return fail('CONFLICT');
    return done(isCategory?{categories:categories.filter(r=>r.id!==target),links}:{categories,links:links.filter(r=>r.id!==target)});
  }
  const name=label(o.label,isCategory?LIMITS.categoryLabel:LIMITS.linkLabel);
  if(name===null||!integer(o.order,LIMITS.order))return fail('INVALID_INPUT');
  const same=old&&old.label===name&&old.order===o.order;
  const revision=(old?.revision??0)+1;
  if(isCategory){
    if(same)return {ok:true,state,changed:false};
    if(!integer(revision,Number.MAX_SAFE_INTEGER,1))return fail('CONFLICT');
    const row:Category={id:target,label:name,order:o.order,revision};
    return done({categories:sorted([...categories.filter(r=>r.id!==target),row]),links});
  }
  const url=httpsUrl(o.url);
  if(!url||!id(o.categoryId))return fail('INVALID_INPUT');
  if(!categories.some(c=>c.id===o.categoryId))return fail('NOT_FOUND');
  if(same&&old&&'url' in old&&'categoryId' in old&&old.url===url.url&&old.categoryId===o.categoryId)return {ok:true,state,changed:false};
  if(!integer(revision,Number.MAX_SAFE_INTEGER,1))return fail('CONFLICT');
  const row:Link={id:target,categoryId:o.categoryId,label:name,url:url.url,order:o.order,revision};
  return done({categories,links:sorted([...links.filter(r=>r.id!==target),row])});
}
