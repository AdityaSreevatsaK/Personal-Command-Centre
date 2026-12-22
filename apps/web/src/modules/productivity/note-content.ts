import {exact,MAX_NOTE_BYTES} from '../../../../api/src/modules/productivity/note-envelope';
import {encodeTaskNoteText,type TaskNoteText} from './task-note-content';
// Only decrypted client memory sees these fields; envelope, AAD and shared
// server row/receipt format are unchanged. Legacy records keep exact v1 bytes.
export type NoteText=Readonly<{kind:'note'|'journal'|'prompt';title:string;body:string;folder?:string|null}>|(TaskNoteText&Readonly<{folder?:never}>);
export type LibraryPage='notes'|'prompts';
const fail=():never=>{throw Error('NOTE_UNAVAILABLE');};
const label=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
export function encodeNoteText(value:unknown):Uint8Array{
 if(value&&typeof value==='object'&&'kind' in value&&value.kind==='task-note'){const raw=encodeTaskNoteText(value);return raw??fail();}
 const extended=exact(value,['kind','title','body','folder']),legacy=exact(value,['kind','title','body']);
 if(!extended&&!legacy)return fail();
 const v=value as Record<string,unknown>;
 if(!(v.kind==='note'||v.kind==='journal'||extended&&v.kind==='prompt')||!label(v.title,200)||typeof v.body!=='string'||v.body.length>MAX_NOTE_BYTES||extended&&!(v.folder===null||label(v.folder,80)))return fail();
 const raw=new TextEncoder().encode(JSON.stringify({kind:v.kind,title:v.title.trim(),body:v.body,...(extended?{folder:typeof v.folder==='string'?v.folder.trim():null}:{})}));
 if(raw.length>MAX_NOTE_BYTES){raw.fill(0);return fail();}
 return raw;
}
export function validNoteText(value:unknown):boolean{try{const bytes=encodeNoteText(value);bytes.fill(0);return true;}catch{return false;}}
export const inLibrary=(text:NoteText,page:LibraryPage)=>page==='prompts'?text.kind==='prompt':text.kind==='note'||text.kind==='journal';
export function libraryMatches(text:NoteText,page:LibraryPage,query:string,folder:string|null):boolean{
 const needle=query.trim().toLowerCase();
 return inLibrary(text,page)&&(folder===null||(text.folder??'')===folder)&&(!needle||[text.title,text.body,text.folder??''].some(value=>value.toLowerCase().includes(needle)));
}
// Exact stored text only. No trimming, fences, title, markdown or execution.
// Caller invokes directly from trusted user click, checks current scope first,
// and reports success only after clipboard acknowledgement.
export async function copyPrompt(text:NoteText,write:(value:string)=>Promise<void>):Promise<boolean>{
 if(text.kind!=='prompt'||!validNoteText(text))return false;
 try{await write(text.body);return true;}catch{return false;}
}
