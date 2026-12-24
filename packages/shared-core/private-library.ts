import {isUtcInstant} from './contracts';
// Notes and Prompts wire contract, shared by the Worker and the browser.
export const LIBRARY_KINDS=['note','prompt'] as const;
export type LibraryKind=typeof LIBRARY_KINDS[number];
export type LibraryContent=Readonly<{title:string;body:string;tags:readonly string[];pinned:boolean}>;
export type LibraryStamp=Readonly<{id:string;revision:number;createdAt:string;updatedAt:string}>;
// Null content: the record exists but the current key does not open it.
export type LibraryItem=LibraryStamp&Readonly<{content:LibraryContent|null}>;
export type LibraryPage=Readonly<{available:true;items:readonly LibraryItem[];nextCursor:string|null}>|Readonly<{available:false}>;
export const LIBRARY_LIMITS=Object.freeze({title:200,bodyBytes:32768,tags:10,tag:40,records:500,page:50,requestBytes:72*1024});
// One free-text note per planner task or goal, stored under the item's id. Clearing
// the text saves an empty note: a deleted record's id can never be used again.
// The planner holds at most 200 of each, deleted ones included, so every item can have one.
export type TaskNoteContent=Readonly<{body:string}>;
export type TaskNote=LibraryStamp&Readonly<{content:TaskNoteContent|null}>;
export const TASK_NOTE_LIMITS=Object.freeze({bodyBytes:8192,records:400,page:50});
export const taskNotePath=(taskId?:string)=>'/api/v1/library/task-notes'+(taskId===undefined?'':'/'+taskId);
const collections:Readonly<Record<LibraryKind,string>>=Object.freeze({note:'/api/v1/library/notes',prompt:'/api/v1/library/prompts'});
export const libraryPath=(kind:LibraryKind,target?:string)=>collections[kind]+(target===undefined?'':'/'+target);
export const isLibraryId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
export const isWriteKey=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export const bodyBytes=(text:string)=>new TextEncoder().encode(text).length;
// Prompts are copied exactly, so stored text is refused rather than altered.
export function libraryContent(v:unknown):LibraryContent|null{
 if(!exact(v,['title','body','tags','pinned'])||typeof v.title!=='string'||typeof v.body!=='string'||typeof v.pinned!=='boolean'||!Array.isArray(v.tags))return null;
 const {title,body,pinned}=v,tags:unknown[]=v.tags;
 if(title!==title.trim()||title.length>LIBRARY_LIMITS.title||/[\x00-\x1f\x7f]/.test(title)||!title&&!body.trim())return null;
 if(/[\x00-\x08\x0b-\x1f\x7f]/.test(body)||bodyBytes(body)>LIBRARY_LIMITS.bodyBytes)return null;
 if(tags.length>LIBRARY_LIMITS.tags||!tags.every((t):t is string=>typeof t==='string'&&t.length>0&&t.length<=LIBRARY_LIMITS.tag&&t===t.trim()&&!/[\x00-\x1f\x7f,]/.test(t))||new Set(tags.map(t=>t.toLowerCase())).size!==tags.length)return null;
 return Object.freeze({title,body,tags:Object.freeze([...tags]),pinned});
}
export function taskNoteContent(v:unknown):TaskNoteContent|null{
 if(!exact(v,['body'])||typeof v.body!=='string'||/[\x00-\x08\x0b-\x1f\x7f]/.test(v.body)||bodyBytes(v.body)>TASK_NOTE_LIMITS.bodyBytes)return null;
 return Object.freeze({body:v.body});
}
const stamped=(v:Record<string,unknown>):boolean=>isLibraryId(v.id)&&typeof v.revision==='number'&&Number.isSafeInteger(v.revision)&&v.revision>=1&&isUtcInstant(v.createdAt)&&isUtcInstant(v.updatedAt)&&v.updatedAt>=v.createdAt;
export function decodeLibraryStamp(v:unknown):LibraryStamp|null{
 return exact(v,['id','revision','createdAt','updatedAt'])&&stamped(v)?v as LibraryStamp:null;
}
// Null when the reply is malformed or belongs to another task.
export function decodeTaskNote(v:unknown,taskId:string):Readonly<{available:false}|{available:true;note:TaskNote|null}>|null{
 if(exact(v,['available'])&&v.available===false)return {available:false};
 if(!exact(v,['available','note'])||v.available!==true)return null;
 const x=v.note;if(x===null)return {available:true,note:null};
 if(!exact(x,['id','revision','createdAt','updatedAt','content'])||!stamped(x)||x.id!==taskId||x.content!==null&&!taskNoteContent(x.content))return null;
 return {available:true,note:x as TaskNote};
}
// The ids of the items that have a note, and nothing of what the notes say.
export function decodeTaskNoteIndex(v:unknown):Readonly<{available:false}|{available:true;noted:readonly string[]}>|null{
 if(exact(v,['available'])&&v.available===false)return {available:false};
 return exact(v,['available','noted'])&&v.available===true&&Array.isArray(v.noted)&&v.noted.length<=TASK_NOTE_LIMITS.records&&v.noted.every(isLibraryId)?{available:true,noted:v.noted as string[]}:null;
}
export function decodeLibraryPage(v:unknown,after:string|null):LibraryPage|null{
 if(exact(v,['available'])&&v.available===false)return {available:false};
 if(!exact(v,['available','items','nextCursor'])||v.available!==true||!Array.isArray(v.items)||v.items.length>LIBRARY_LIMITS.page)return null;
 const items:LibraryItem[]=[];let last=after??'';
 for(const x of v.items as unknown[]){
  if(!exact(x,['id','revision','createdAt','updatedAt','content'])||!stamped(x)||(x.id as string)<=last)return null;
  const content=x.content===null?null:libraryContent(x.content);if(x.content!==null&&!content)return null;
  last=x.id as string;items.push({...x,content} as LibraryItem);
 }
 return v.nextCursor===null||items.length>0&&v.nextCursor===last?{available:true,items,nextCursor:v.nextCursor as string|null}:null;
}
