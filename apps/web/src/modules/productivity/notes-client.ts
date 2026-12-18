import {aad,encode,envelopeBytes,exact,opaque,positive,MAX_NOTE_BYTES,type SealedNote,type NoteScope} from '../../../../api/src/modules/productivity/note-envelope';
export type NoteText=Readonly<{kind:'note'|'journal';title:string;body:string}>;
export type NoteDetail=Readonly<{id:string;revision:number;createdAt:string;updatedAt:string;sealed:SealedNote}>;
export type NoteReceipt=Readonly<{id:string;revision:number}>;
export type NoteCommand=Readonly<{op:'create'|'replace';id:string;sealed:SealedNote}>|Readonly<{op:'delete';id:string}>;
export type NotePage=Readonly<{items:readonly NoteDetail[];nextCursor:string|null}>;
export type OpenNote=Readonly<{id:string;revision:number;createdAt:string;updatedAt:string;text:NoteText}>;
export type ClientScope=Readonly<{ownerScope:string;instanceKey:string}>;
export type NoteKey=Readonly<{keyRef:string;key:CryptoKey}>;
// Host injects approved device custody; key never goes to the server or browser persistence here.
export interface NoteKeys{write(scope:ClientScope):Promise<NoteKey|null>;read(scope:ClientScope,keyRef:string):Promise<NoteKey|null>}
export type NoteAllocation=Readonly<{noteId:string;allocationId:string;expiresAtMs:number}>;
const allocId=(v:unknown):v is string=>opaque(v)&&!['create-target','write-status','reconcile'].includes(v);
export interface NotePort{
 allocate?(signal:AbortSignal):Promise<NoteAllocation>;
 current(scope:ClientScope,signal:AbortSignal):Promise<boolean>;
 list(cursor:string|null,signal:AbortSignal):Promise<NotePage>;
 status(signal:AbortSignal):Promise<'clear'|'blocked'>;
 submit(command:NoteCommand,key:string,expected:number|null,signal:AbortSignal):Promise<NoteReceipt>;
 // Trusted host resolves the exact original attempt against durable shared admission, not list absence.
 reconcile(key:string,signal:AbortSignal):Promise<NoteReceipt|null>;
 // Discover an exact retained notes attempt on a newly mounted verified session.
 pendingNote?(signal:AbortSignal):Promise<Readonly<{key:string;id:string;revision:number}>|null>;
}
const fail=():never=>{throw Error('NOTE_UNAVAILABLE');};
const instant=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const cursorOk=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=2048&&!/[^A-Za-z0-9_.-]/.test(v);
function plaintext(value:unknown):Uint8Array{if(!exact(value,['kind','title','body'])||(value.kind!=='note'&&value.kind!=='journal')||typeof value.title!=='string'||!value.title.trim()||value.title.length>200||/[\x00-\x1f\x7f]/.test(value.title)||typeof value.body!=='string'||value.body.length>MAX_NOTE_BYTES) return fail();const raw=new TextEncoder().encode(JSON.stringify({kind:value.kind,title:value.title.trim(),body:value.body}));if(raw.length>MAX_NOTE_BYTES){raw.fill(0);return fail();}return raw;}
function validKey(k:NoteKey|null,usage:'encrypt'|'decrypt'):k is NoteKey{return !!k&&opaque(k.keyRef)&&k.key?.type==='secret'&&k.key.extractable===false&&k.key.algorithm.name==='AES-GCM'&&(k.key.algorithm as AesKeyAlgorithm).length===256&&k.key.usages.includes(usage);}
export async function sealNote(scope:NoteScope,text:NoteText,k:NoteKey):Promise<SealedNote>{if(!validKey(k,'encrypt'))return fail();const keyRef=k.keyRef,key=k.key,additionalData=aad(scope,keyRef),raw=plaintext(text),iv=crypto.getRandomValues(new Uint8Array(12));try{const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData,tagLength:128},key,raw)),payload=new Uint8Array(12+cipher.length);payload.set(iv);payload.set(cipher,12);return {version:1,keyRef,payload:encode(payload)};}finally{raw.fill(0);}}
export async function openNote(scope:NoteScope,sealed:SealedNote,k:NoteKey):Promise<NoteText>{const bytes=envelopeBytes(sealed);if(!bytes||!validKey(k,'decrypt')||k.keyRef!==sealed.keyRef)return fail();const additionalData=aad(scope,k.keyRef);let raw:Uint8Array|null=null,canonical:Uint8Array|null=null;try{raw=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),additionalData,tagLength:128},k.key,bytes.subarray(12)));const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));canonical=plaintext(value);if(canonical.length!==raw.length||!canonical.every((b,i)=>b===raw![i]))return fail();return value as NoteText;}finally{raw?.fill(0);canonical?.fill(0);}}
function receiptMatches(r:unknown,id:string,revision:number):r is NoteReceipt{return exact(r,['id','revision'])&&r.id===id&&r.revision===revision;}
export function createNotesClient(scope:ClientScope,keys:NoteKeys,port:NotePort){
 if(!opaque(scope.ownerScope)||!opaque(scope.instanceKey))return fail();const bound=Object.freeze({...scope}),controller=new AbortController(),signal=controller.signal;let busy=false,allocationHeld=false,pending:Readonly<{key:string;id:string;revision:number}>|null=null;
 async function current(){if(signal.aborted||await port.current(bound,signal)!==true||signal.aborted)return fail();}
 async function exclusive<T>(action:()=>Promise<T>):Promise<T>{if(busy||signal.aborted)return fail();busy=true;try{return await action();}finally{busy=false;}}
 async function list(cursor:string|null=null):Promise<{items:readonly OpenNote[];nextCursor:string|null}>{return exclusive(async()=>{if(cursor!==null&&!cursorOk(cursor))return fail();await current();const page=await port.list(cursor,signal);await current();if(!exact(page,['items','nextCursor'])||!Array.isArray(page.items)||page.items.length>10||!(page.nextCursor===null||cursorOk(page.nextCursor)&&page.nextCursor!==cursor))return fail();const seen=new Set<string>(),items:OpenNote[]=[];for(const item of page.items){if(!exact(item,['id','revision','createdAt','updatedAt','sealed'])||!opaque(item.id)||!positive(item.revision)||!instant(item.createdAt)||!instant(item.updatedAt)||item.updatedAt<item.createdAt||seen.has(item.id)||!envelopeBytes(item.sealed))return fail();const sealed=structuredClone(item.sealed) as SealedNote,id=item.id,revision=item.revision,createdAt=item.createdAt,updatedAt=item.updatedAt;seen.add(id);const key=await keys.read(bound,sealed.keyRef);await current();if(!key)return fail();const text=await openNote({ownerScope:bound.ownerScope,id,revision},sealed,key);await current();items.push({id,revision,createdAt,updatedAt,text});}await current();return {items,nextCursor:page.nextCursor};});}
 async function change(op:'create'|'replace'|'delete',id:string,expected:number|null,text?:NoteText):Promise<NoteReceipt>{return exclusive(async()=>{if(pending||allocationHeld||(op==='create'?expected!==null:!allocId(id)||!positive(expected)||expected===Number.MAX_SAFE_INTEGER))return fail();await current();if(await port.status(signal)!=='clear')return fail();await current();const revision=expected===null?1:expected+1;let command:NoteCommand,grant:NoteAllocation|null=null;
 if(op==='delete')command={op,id};else{if(!text)return fail();const key=await keys.write(bound);await current();if(!key||!validKey(key,'encrypt'))return fail();
 if(op==='create'){if(!port.allocate)return fail();allocationHeld=true;const value=structuredClone(await port.allocate(signal));await current();if(!exact(value,['noteId','allocationId','expiresAtMs'])||!allocId(value.noteId)||!opaque(value.allocationId)||!positive(value.expiresAtMs)||value.expiresAtMs<=Date.now())return fail();grant=value as NoteAllocation;id=grant.noteId;}
 command={op,id,sealed:await sealNote({ownerScope:bound.ownerScope,id,revision},text,key)};}
 await current();if(grant&&Date.now()>=grant.expiresAtMs)return fail();const key=grant?grant.allocationId:crypto.randomUUID();pending=Object.freeze({key,id,revision});const receipt=await port.submit(command,key,expected,signal);await current();if(!receiptMatches(receipt,id,revision))return fail();pending=null;allocationHeld=false;return receipt;});}
 async function discover(){if(!pending&&!allocationHeld&&port.pendingNote){const a=await port.pendingNote(signal);await current();if(a!==null){if(!exact(a,['key','id','revision'])||!opaque(a.key)||!opaque(a.id)||!positive(a.revision))return fail();pending=Object.freeze({...a});}}}
 return Object.freeze({list,async syncAdmission(){return exclusive(async()=>{await current();await discover();return !pending&&!allocationHeld&&await port.status(signal)==='clear'&&(await current(),true);});},create:(text:NoteText)=>change('create','',null,text),replace:(id:string,revision:number,text:NoteText)=>change('replace',id,revision,text),remove:(id:string,revision:number)=>change('delete',id,revision),blocked:()=>signal.aborted||allocationHeld||pending!==null,async reconcile(){return exclusive(async()=>{await current();await discover();if(!pending)return fail();const attempt=pending;const receipt=await port.reconcile(attempt.key,signal);await current();if(!receiptMatches(receipt,attempt.id,attempt.revision))return fail();pending=null;allocationHeld=false;return receipt;});},retire(){controller.abort();}});
}
export type NotesClient=ReturnType<typeof createNotesClient>;
