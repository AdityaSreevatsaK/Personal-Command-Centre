// Allocated notes HTTP boundary. S01 supplies the independently authorised, shared-ledger port.
// No default authority, key storage, ledger, or production mount.
export type Binding=Readonly<{owner:string;recipient:string;sessionId:string;issuer:string;subject:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;sessionExpiresAtMs:number;scopeExpiresAtMs:number}>;
export type Context=Readonly<{principal:Readonly<{kind:'owner';ownerId:string;sessionId:string;issuer:string;subject:string;expiresAtMs:number;revoked:boolean;csrf:string}>;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;requestNowMs:number;scopeExpiresAtMs:number}>;
export type Sealed=Readonly<{version:1;keyRef:string;payload:string}>;
export type Command=Readonly<{op:'create'|'replace';id:string;sealed:Sealed}>|Readonly<{op:'delete';id:string}>;
export type Receipt=Readonly<{id:string;revision:number}>;
export type Attempt=Readonly<{key:string;id:string;revision:number}>;
export type Status=Readonly<{state:'clear'|'blocked';pending:Attempt|null}>;
export type Page=Readonly<{items:readonly {id:string;revision:number;createdAt:string;updatedAt:string;sealed:Sealed}[];nextCursor:string|null}>;
export type NoteAllocation=Readonly<{noteId:string;allocationId:string;expiresAtMs:number}>;
export interface NotesRoutePort {
 allocate?(signal:AbortSignal):Promise<NoteAllocation>;
 // Read both fields from one independently current durable owner-wide admission snapshot.
 statusSnapshot(signal:AbortSignal):Promise<Status>;
 list(after:string|null,signal:AbortSignal):Promise<Page>;
 submit(command:Command,key:string,expected:number|null,signal:AbortSignal):Promise<Receipt>;
 // Return only an exact retained original terminal receipt. No write or replay.
 reconcile(key:string,signal:AbortSignal):Promise<Receipt|null>;
}
export type OpenNotes=(binding:Binding,signal:AbortSignal,deadlineMs:number)=>Promise<NotesRoutePort|null>;
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const reserved=(id:string)=>id==='write-status'||id==='reconcile'||id==='create-target';
const noteId=(v:unknown):v is string=>opaque(v)&&!reserved(v);
const receipt=(v:unknown):v is Receipt=>exact(v,['id','revision'])&&noteId(v.id)&&positive(v.revision);
const attempt=(v:unknown):v is Attempt=>exact(v,['key','id','revision'])&&opaque(v.key)&&noteId(v.id)&&positive(v.revision);
const status=(v:unknown):v is Status=>exact(v,['state','pending'])&&(v.state==='clear'||v.state==='blocked')&&(v.pending===null||attempt(v.pending))&&(v.state!=='clear'||v.pending===null);
// Envelope policy is the reviewed structural decoder. Inject the exact note-envelope.envelopeBytes at composition.
// Current key approval, retained target and allocation remain shared guard obligations.
type EnvelopeValidator=(value:unknown)=>Uint8Array|null;
class BadInput extends Error {}
async function json(request:Request,max:number,signal:AbortSignal):Promise<unknown>{
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')??'')||!request.body)throw new BadInput();
 const length=request.headers.get('Content-Length');if(length!==null&&(!/^\d+$/.test(length)||Number(length)>max))throw new BadInput();
 const reader=request.body.getReader(),parts:Uint8Array[]=[];let size=0;
 const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
 try{while(true){if(signal.aborted)throw Error('UNAVAILABLE');const n=await reader.read();if(signal.aborted)throw Error('UNAVAILABLE');if(n.done)break;size+=n.value.byteLength;if(size>max){await reader.cancel();throw new BadInput();}parts.push(n.value);}}finally{signal.removeEventListener('abort',cancel);reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;for(const part of parts){bytes.set(part,at);at+=part.length;}try{const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes),value:unknown=JSON.parse(raw);if(JSON.stringify(value)!==raw)throw new BadInput();return value;}catch{throw new BadInput();}
}
// Workerd may represent a zero-byte HTTP DELETE as a non-null body stream.
// Preserve the no-body contract: only EOF, no non-empty chunk, with a bounded
// read and the existing absolute request cancellation. Never parse DELETE data.
async function emptyDelete(request:Request,signal:AbortSignal):Promise<boolean>{
 const length=request.headers.get('Content-Length');
 if(signal.aborted||(length!==null&&length!=='0')||request.headers.has('Transfer-Encoding'))return false;
 if(request.body===null)return true;
 const reader=request.body.getReader(),cancel=()=>{void reader.cancel().catch(()=>{});};
 signal.addEventListener('abort',cancel,{once:true});
 try{
  for(let i=0;i<4;i++){
   if(signal.aborted)return false;
   const n=await reader.read();if(signal.aborted)return false;
   if(n.done)return true;
   if(n.value.byteLength!==0)return false;
  }
  return false;
 }catch{return false;}finally{signal.removeEventListener('abort',cancel);cancel();reader.releaseLock();}
}
function page(v:unknown,after:string|null,validate:EnvelopeValidator):v is Page{
 if(!exact(v,['items','nextCursor'])||!Array.isArray(v.items)||v.items.length>10||!(v.nextCursor===null||noteId(v.nextCursor)))return false;
 let last=after??'';for(const item of v.items){if(!exact(item,['id','revision','createdAt','updatedAt','sealed'])||!noteId(item.id)||item.id<=last||!positive(item.revision)||!instant(item.createdAt)||!instant(item.updatedAt)||item.updatedAt<item.createdAt||!validate(item.sealed))return false;last=item.id;}
 return v.nextCursor===null||(v.items.length===10&&v.nextCursor===last);
}
function bind(c:Context):Binding{return Object.freeze({owner:c.principal.ownerId,recipient:c.recipientScope,sessionId:c.principal.sessionId,issuer:c.principal.issuer,subject:c.principal.subject,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,sessionExpiresAtMs:c.principal.expiresAtMs,scopeExpiresAtMs:c.scopeExpiresAtMs});}
function valid(c:Context,now:number){const p=c.principal;return p.kind==='owner'&&p.revoked===false&&opaque(p.ownerId)&&opaque(p.sessionId)&&opaque(c.recipientScope)&&opaque(p.csrf)&&p.csrf.length>=32&&typeof p.issuer==='string'&&p.issuer.length>0&&typeof p.subject==='string'&&p.subject.length>0&&[c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs,p.expiresAtMs].every(positive)&&Number.isSafeInteger(now)&&Number.isSafeInteger(c.requestNowMs)&&c.requestNowMs>=0&&now>=c.requestNowMs&&now<c.scopeExpiresAtMs&&c.scopeExpiresAtMs<=p.expiresAtMs;}
const err=(code:'INVALID_INPUT'|'FORBIDDEN'|'PRECONDITION_REQUIRED'|'UNAVAILABLE',id:string)=>Response.json({ok:false,error:{code,correlationId:id}},{status:{INVALID_INPUT:400,FORBIDDEN:403,PRECONDITION_REQUIRED:428,UNAVAILABLE:503}[code],headers:{'Cache-Control':'private, no-store'}});
const ok=(data:unknown,statusCode=200,revision?:number)=>Response.json({ok:true,data},{status:statusCode,headers:{'Cache-Control':'private, no-store',...(revision===undefined?{}:{ETag:'"'+revision+'"'})}});
export function createNotesRoute(open:OpenNotes,resolve:(r:Request)=>Promise<Context|null>,validate:EnvelopeValidator,origin:string,clock:()=>number=Date.now,maxRequestMs=5000){
 const u=new URL(origin);if(u.protocol!=='https:'||u.origin!==origin||!positive(maxRequestMs)||maxRequestMs>5000)throw Error('canonical HTTPS required');
 async function work(r:Request,ctx:Context,id:string,signal:AbortSignal,deadlineMs:number):Promise<Response>{
  try{
   const url=new URL(r.url),path=url.pathname,method=r.method,c=structuredClone(ctx),b=bind(c);
   if(url.origin!==origin||(r.headers.get('Origin')!==null&&r.headers.get('Origin')!==origin)||!valid(c,clock())||signal.aborted||clock()>=deadlineMs)return err('FORBIDDEN',id);
   const fresh=async()=>{if(signal.aborted||clock()>=deadlineMs)return false;const n=await resolve(r),now=clock();return !signal.aborted&&now<deadlineMs&&!!n&&valid(c,now)&&valid(n,now)&&n.requestNowMs>=c.requestNowMs&&JSON.stringify(bind(n))===JSON.stringify(b)&&n.principal.csrf===c.principal.csrf;};
   const collection=path==='/api/v1/notes',isStatus=path==='/api/v1/notes/write-status',isReconcile=path==='/api/v1/notes/reconcile',isAllocate=path==='/api/v1/notes/create-target',m=/^\/api\/v1\/notes\/([A-Za-z0-9_-]{1,128})$/.exec(path),target=m&&noteId(m[1])?m[1]:null;
   if(method==='GET'){
    if(!collection&&!isStatus)return err('INVALID_INPUT',id);
    let after:string|null=null;
    if(isStatus){if(url.search)return err('INVALID_INPUT',id);}else{const params:string[]=[];url.searchParams.forEach((_v,k)=>params.push(k));after=url.searchParams.get('cursor');if(params.some(k=>k!=='limit'&&k!=='cursor')||url.searchParams.getAll('limit').length!==1||url.searchParams.get('limit')!=='10'||url.searchParams.getAll('cursor').length>1||(after!==null&&!noteId(after)))return err('INVALID_INPUT',id);}
    if(!await fresh())return err('UNAVAILABLE',id);const port=await open(b,signal,deadlineMs);if(!port||!await fresh())return err('UNAVAILABLE',id);
    if(isStatus){const result=structuredClone(await port.statusSnapshot(signal));if(!status(result)||!await fresh())return err('UNAVAILABLE',id);return ok(result);}
    const result=structuredClone(await port.list(after,signal));if(!page(result,after,validate)||!await fresh())return err('UNAVAILABLE',id);return ok(result);
   }
   if(url.search||!((isReconcile||isAllocate)&&method==='POST'||collection&&method==='POST'||target!==null&&(method==='PATCH'||method==='DELETE')))return err('INVALID_INPUT',id);
   if(r.headers.get('Origin')!==origin||r.headers.get('X-CSRF-Token')!==c.principal.csrf)return err('FORBIDDEN',id);
   if(isAllocate){if(r.headers.has('If-Match')||r.headers.has('Idempotency-Key')||!exact(await json(r,128,signal),[]))return err('INVALID_INPUT',id);if(!await fresh())return err('UNAVAILABLE',id);const port=await open(b,signal,deadlineMs);if(!port?.allocate||!await fresh())return err('UNAVAILABLE',id);const result=structuredClone(await port.allocate(signal));if(!exact(result,['noteId','allocationId','expiresAtMs'])||!noteId(result.noteId)||!opaque(result.allocationId)||!positive(result.expiresAtMs)||result.expiresAtMs>c.scopeExpiresAtMs||!await fresh()||clock()>=result.expiresAtMs)return err('UNAVAILABLE',id);return ok(result);}
   let command:Command|null=null,key:string,expected:number|null=null;
   if(isReconcile){if(r.headers.has('If-Match')||r.headers.has('Idempotency-Key'))return err('INVALID_INPUT',id);const v=await json(r,1024,signal);if(!exact(v,['key'])||!opaque(v.key))return err('INVALID_INPUT',id);key=v.key;}
   else{
    const rawKey=r.headers.get('Idempotency-Key');if(!opaque(rawKey))return err('INVALID_INPUT',id);key=rawKey;
    if(method==='POST'){if(r.headers.has('If-Match'))return err('INVALID_INPUT',id);}else{const raw=r.headers.get('If-Match');if(raw===null)return err('PRECONDITION_REQUIRED',id);if(!/^"[1-9][0-9]{0,15}"$/.test(raw))return err('INVALID_INPUT',id);expected=Number(raw.slice(1,-1));if(!positive(expected)||expected===Number.MAX_SAFE_INTEGER)return err('INVALID_INPUT',id);}
    if(method==='DELETE'){if(!target||!await emptyDelete(r,signal))return err('INVALID_INPUT',id);command={op:'delete',id:target};}
    else{const v=await json(r,16384,signal);if(!exact(v,['op','id','sealed'])||!noteId(v.id)||v.op!==(method==='POST'?'create':'replace')||(method==='PATCH'&&v.id!==target)||!validate(v.sealed))return err('INVALID_INPUT',id);command=structuredClone(v) as Command;}
   }
   if(!await fresh())return err('UNAVAILABLE',id);const port=await open(b,signal,deadlineMs);if(!port||!await fresh())return err('UNAVAILABLE',id);
   if(isReconcile){const result=structuredClone(await port.reconcile(key,signal));if(!receipt(result)||!await fresh())return err('UNAVAILABLE',id);return ok({key,receipt:result});}
   if(!command)return err('INVALID_INPUT',id);const result=structuredClone(await port.submit(command,key,expected,signal));if(!receipt(result)||result.id!==command.id||result.revision!==(expected===null?1:expected+1)||!await fresh())return err('UNAVAILABLE',id);return ok(result,method==='POST'?201:200,result.revision);
  }catch(e){return err(e instanceof BadInput?'INVALID_INPUT':'UNAVAILABLE',id);}
 }
 // The race bounds release even if an injected port ignores cancellation. Shared SQL must
 // independently enforce the passed absolute deadline; late commits are never retried here.
 async function handle(r:Request,c:Context,id:string):Promise<Response>{
  const now=clock(),deadlineMs=Math.min(c.scopeExpiresAtMs,c.requestNowMs+maxRequestMs);if(!positive(deadlineMs)||deadlineMs<=now||r.signal.aborted)return err('UNAVAILABLE',id);
  const controller=new AbortController(),signal=AbortSignal.any([r.signal,controller.signal]),timer=setTimeout(()=>controller.abort(),deadlineMs-now);
  let stop:()=>void=()=>{};const stopped=new Promise<Response>(resolve=>{stop=()=>resolve(err('UNAVAILABLE',id));if(signal.aborted)stop();else signal.addEventListener('abort',stop,{once:true});});
  try{return await Promise.race([work(r,c,id,signal,deadlineMs),stopped]);}finally{clearTimeout(timer);signal.removeEventListener('abort',stop);controller.abort();}
 }
 return Object.freeze({read:handle,mutate:handle});
}
