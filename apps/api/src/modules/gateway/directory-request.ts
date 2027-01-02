import {emptyBody} from '../../core/empty-body';
import type {Command,Failure} from './domain';
// Decode the existing Gateway browser wire contract only. The mounted handler
// must authenticate, bind current authority and run the shared atomic guard.
// This decoder does not allocate an ID, compute an admission digest or write.
export const DIRECTORY_REQUEST_LIMIT=16384;
export type DirectoryRequest=Readonly<{kind:'mutation';attemptKey:string;command:Readonly<Command>}>|Readonly<{kind:'reconcile';attemptKey:string}>;
export type DirectoryRequestResult=Readonly<{ok:true;request:DirectoryRequest}>|Readonly<{ok:false;code:Failure|'UNAVAILABLE'}>;
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const fail=(code:Failure|'UNAVAILABLE'):DirectoryRequestResult=>Object.freeze({ok:false,code});
const done=(request:DirectoryRequest):DirectoryRequestResult=>Object.freeze({ok:true,request:Object.freeze(request)});
async function readJson(r:Request,signal:AbortSignal):Promise<unknown>{
 if(!r.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(r.headers.get('Content-Type')??''))throw Error('INVALID');
 const declared=r.headers.get('Content-Length');if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>DIRECTORY_REQUEST_LIMIT))throw Error('INVALID');
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 const stop=()=>{void reader.cancel().catch(()=>{});};
 signal.addEventListener('abort',stop,{once:true});
 try{
  for(;;){if(signal.aborted)throw Error('ABORTED');const p=await reader.read();if(signal.aborted)throw Error('ABORTED');if(p.done)break;size+=p.value.byteLength;if(size>DIRECTORY_REQUEST_LIMIT){stop();throw Error('INVALID');}chunks.push(p.value);}
 }finally{signal.removeEventListener('abort',stop);reader.releaseLock();}
 if(signal.aborted)throw Error('ABORTED');if(declared!==null&&Number(declared)!==size)throw Error('INVALID');
 const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.byteLength;}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));
}
export async function decodeDirectoryRequest(r:Request,signal:AbortSignal):Promise<DirectoryRequestResult>{
 const bounded=AbortSignal.any([r.signal,signal]);
 try{
  if(bounded.aborted)return fail('UNAVAILABLE');const u=new URL(r.url);if(u.search||u.hash)return fail('INVALID_INPUT');
  const key=r.headers.get('Idempotency-Key'),match=r.headers.get('If-Match');
  if(u.pathname==='/api/v1/launcher/reconcile'){
   if(r.method!=='POST'||key!==null||match!==null)return fail('INVALID_INPUT');
   const x=await readJson(r,bounded);return exact(x,['attemptKey'])&&opaque(x.attemptKey)?done({kind:'reconcile',attemptKey:x.attemptKey}):fail('INVALID_INPUT');
  }
  const path=/^\/api\/v1\/launcher\/(categories|links)(?:\/([A-Za-z0-9_-]{1,128}))?$/.exec(u.pathname);
  if(!path||!opaque(key))return fail('INVALID_INPUT');
  const category=path[1]==='categories',id=path[2],create=id===undefined;
  if(create?r.method!=='POST':r.method!=='PATCH'&&r.method!=='DELETE')return fail('INVALID_INPUT');
  let revision=0;
  if(create){if(match!==null)return fail('INVALID_INPUT');}
  else{if(match===null)return fail('PRECONDITION_REQUIRED');if(!/^"[1-9][0-9]*"$/.test(match))return fail('INVALID_INPUT');revision=Number(match.slice(1,-1));if(!Number.isSafeInteger(revision))return fail('INVALID_INPUT');}
  let command:Command;
  if(r.method==='DELETE'){
   if(!await emptyBody(r))return fail('INVALID_INPUT');
   command=category?{kind:'deleteCategory',id:id!,revision}:{kind:'deleteLink',id:id!,revision};
  }else{
   const x=await readJson(r,bounded),fields=category?['label','order']:['label','order','categoryId','url'];
   if(!exact(x,fields)||typeof x.label!=='string'||typeof x.order!=='number'||!Number.isSafeInteger(x.order))return fail('INVALID_INPUT');
   if(category)command=create?{kind:'createCategory',label:x.label,order:x.order}:{kind:'editCategory',id:id!,revision,label:x.label,order:x.order};
   else{if(!opaque(x.categoryId)||typeof x.url!=='string')return fail('INVALID_INPUT');const fields={label:x.label,order:x.order,categoryId:x.categoryId,url:x.url};command=create?{kind:'createLink',...fields}:{kind:'editLink',id:id!,revision,...fields};}
  }
  // Existing domain.apply is the semantic validation/normalisation authority.
  if(bounded.aborted)return fail('UNAVAILABLE');return done({kind:'mutation',attemptKey:key,command:Object.freeze(command)});
 }catch{return fail(bounded.aborted?'UNAVAILABLE':'INVALID_INPUT');}
}
