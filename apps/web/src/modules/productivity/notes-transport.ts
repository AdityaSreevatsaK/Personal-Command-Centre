import {exact,opaque,positive,envelopeBytes} from '../../../../api/src/modules/productivity/note-envelope';
import type {ClientScope,NotePort,NotePage,NoteReceipt,NoteCommand,NoteAllocation} from './notes-client';
// Route names allocated by S01. DTOs below are proposed exact wire shapes;
// only a mounted independently authorised shared guard may supply them.
type Attempt=Readonly<{key:string;id:string;revision:number}>;
type Status=Readonly<{state:'clear'|'blocked';pending:Attempt|null}>;
export interface NotesSession {
 verify(scope:ClientScope,signal:AbortSignal):Promise<boolean>;
 csrf(scope:ClientScope):string|null;
}
type Transport=(url:string,init:RequestInit)=>Promise<Response>;
const base='/api/v1/notes',fail=():never=>{throw Error('NOTE_UNAVAILABLE');};
const attempt=(v:unknown):v is Attempt=>exact(v,['key','id','revision'])&&opaque(v.key)&&opaque(v.id)&&positive(v.revision);
const receipt=(v:unknown):v is NoteReceipt=>exact(v,['id','revision'])&&opaque(v.id)&&positive(v.revision);
const csrfOk=(v:unknown):v is string=>typeof v==='string'&&v.length>=16&&v.length<=256&&!/[^\x21-\x7e]/.test(v);
async function bounded(r:Response,max:number):Promise<unknown>{
 if(!r.ok||r.redirected||!/^application\/json(?:\s*;|$)/i.test(r.headers.get('content-type')??'')||!r.body)return fail();
 const length=r.headers.get('content-length');if(length!==null&&(!/^\d+$/.test(length)||Number(length)>max))return fail();
 const reader=r.body.getReader(),parts:Uint8Array[]=[];let size=0;
 try{while(true){const n=await reader.read();if(n.done)break;size+=n.value.byteLength;if(size>max){await reader.cancel();return fail();}parts.push(n.value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length;}
 const parsed:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!exact(parsed,['ok','data'])||parsed.ok!==true)return fail();return parsed.data;
}
export function createNotesTransport(scope:ClientScope,session:NotesSession,fetcher:Transport=(url,init)=>fetch(url,init)):NotePort{
 if(!opaque(scope.ownerScope)||!opaque(scope.instanceKey))return fail();const bound=Object.freeze({...scope});
 async function current(s:ClientScope,signal:AbortSignal){return !signal.aborted&&s.ownerScope===bound.ownerScope&&s.instanceKey===bound.instanceKey&&await session.verify(bound,signal)===true&&!signal.aborted;}
 async function call(path:string,method:'GET'|'POST'|'PATCH'|'DELETE',signal:AbortSignal,body?:unknown,key?:string,revision?:number,max=2048){
  if(!await current(bound,signal))return fail();const csrf=method==='GET'?null:session.csrf(bound);if(method!=='GET'&&!csrfOk(csrf))return fail();
  const headers:Record<string,string>={Accept:'application/json'};if(csrf!==null)headers['X-CSRF-Token']=csrf;
  if(key!==undefined)headers['Idempotency-Key']=key;if(revision!==undefined)headers['If-Match']='"'+revision+'"';
  if(body!==undefined)headers['Content-Type']='application/json';
  const r=await fetcher(path,{method,signal,headers,credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await bounded(r,max);if(!await current(bound,signal)||(csrf!==null&&session.csrf(bound)!==csrf))return fail();return data;
 }
 async function readStatus(signal:AbortSignal):Promise<Status>{const x=await call(base+'/write-status','GET',signal);if(!exact(x,['state','pending'])||(x.state!=='clear'&&x.state!=='blocked')||!(x.pending===null||attempt(x.pending))||(x.state==='clear'&&x.pending!==null))return fail();return x as Status;}
 return Object.freeze({current,async allocate(signal:AbortSignal):Promise<NoteAllocation>{const x=await call(base+'/create-target','POST',signal,{});if(!exact(x,['noteId','allocationId','expiresAtMs'])||!opaque(x.noteId)||['create-target','write-status','reconcile'].includes(x.noteId)||!opaque(x.allocationId)||!positive(x.expiresAtMs)||x.expiresAtMs<=Date.now())return fail();return x as NoteAllocation;},async status(signal:AbortSignal){return (await readStatus(signal)).state;},async pendingNote(signal:AbortSignal){return (await readStatus(signal)).pending;},async list(cursor:string|null,signal:AbortSignal):Promise<NotePage>{if(cursor!==null&&!opaque(cursor))return fail();const x=await call(base+'?limit=10'+(cursor===null?'':'&cursor='+encodeURIComponent(cursor)),'GET',signal,undefined,undefined,undefined,160000);if(!exact(x,['items','nextCursor'])||!Array.isArray(x.items)||x.items.length>10||!(x.nextCursor===null||opaque(x.nextCursor))||!x.items.every(i=>exact(i,['id','revision','createdAt','updatedAt','sealed'])&&opaque(i.id)&&positive(i.revision)&&typeof i.createdAt==='string'&&typeof i.updatedAt==='string'&&!!envelopeBytes(i.sealed)))return fail();return x as NotePage;},
 async submit(input:NoteCommand,key:string,expected:number|null,signal:AbortSignal){if(!input||!opaque(input.id)||!opaque(key)||!['create','replace','delete'].includes(input.op)||(input.op==='create'?expected!==null:!positive(expected)||expected===Number.MAX_SAFE_INTEGER)||!exact(input,input.op==='delete'?['op','id']:['op','id','sealed'])||(input.op!=='delete'&&!envelopeBytes(input.sealed)))return fail();const cmd=structuredClone(input),rev=expected===null?1:expected+1;const method=cmd.op==='create'?'POST':cmd.op==='replace'?'PATCH':'DELETE';const x=await call(base+(method==='POST'?'':'/'+cmd.id),method,signal,method==='DELETE'?undefined:cmd,key,expected??undefined);if(!receipt(x)||x.id!==cmd.id||x.revision!==rev)return fail();return x;},
 async reconcile(key:string,signal:AbortSignal){if(!opaque(key))return fail();const x=await call(base+'/reconcile','POST',signal,{key});if(!exact(x,['key','receipt'])||x.key!==key||!receipt(x.receipt))return fail();return x.receipt;}});
}
