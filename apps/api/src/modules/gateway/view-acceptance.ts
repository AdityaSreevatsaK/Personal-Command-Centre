import {httpsUrl,LIMITS,searchDirectory,type Category,type Link,type Directory} from './domain';

// Unmounted acceptance boundary. Only a trusted adapter may supply verified scope,
// completeness and per-record visibility. These are not browser credentials or auth.
export type ViewScope = Readonly<{ownerId:string; viewKey:string; authorityEpoch:number; visibility:'approved'}>;
export const VIEW_BYTES = 1024*1024; // assembled directory, not the per-page wire limit
const unsafeText=/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
function record(x:unknown):x is Record<string,unknown>{return typeof x==='object'&&x!==null&&!Array.isArray(x)&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null)}
function opaque(x:unknown):x is string{return typeof x==='string'&&x.length>0&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x)}
function positive(x:unknown):x is number{return typeof x==='number'&&Number.isSafeInteger(x)&&x>0}
function order(x:unknown):x is number{return typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=LIMITS.order}
function label(x:unknown,max:number):x is string{return typeof x==='string'&&x.length>0&&x.length<=max*2&&x.trim()===x&&!unsafeText.test(x)&&[...x].length<=max}
function exact(x:Record<string,unknown>,keys:readonly string[]):boolean{return Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))}
const scopeKeys=['ownerId','viewKey','authorityEpoch','visibility'];
export function validScope(x:unknown):x is ViewScope{return record(x)&&exact(x,scopeKeys)&&opaque(x.ownerId)&&opaque(x.viewKey)&&positive(x.authorityEpoch)&&x.visibility==='approved'}
export function same(a:ViewScope,b:ViewScope):boolean{return a.ownerId===b.ownerId&&a.viewKey===b.viewKey&&a.authorityEpoch===b.authorityEpoch}
const categoryKeys=['ownerId','visibility','id','label','order','revision'];
const linkKeys=[...categoryKeys,'categoryId','url'];
function row(x:unknown,scope:ViewScope,keys:readonly string[],max:number):x is Record<string,unknown>&Category{return record(x)&&exact(x,keys)&&x.ownerId===scope.ownerId&&x.visibility==='approved'&&opaque(x.id)&&label(x.label,max)&&order(x.order)&&positive(x.revision)}

// Input is parsed JSON from the trusted reader; reject the entire view on a
// malformed/incomplete/mixed-scope result, never present partial data as complete.
export function projectDirectory(scope:unknown,input:unknown):Directory|null{
 if(!validScope(scope)||!record(input)||!exact(input,['scope','complete','categories','links'])||!validScope(input.scope)||!same(scope,input.scope)||input.complete!==true)return null;
 if(!Array.isArray(input.categories)||!Array.isArray(input.links)||input.categories.length>LIMITS.categories||input.links.length>LIMITS.links)return null;
 const ids=new Set<string>(),categoryIds=new Set<string>(),categories:Category[]=[],links:Link[]=[];
 for(const c of input.categories){if(!row(c,scope,categoryKeys,LIMITS.categoryLabel)||ids.has(c.id))return null;ids.add(c.id);categoryIds.add(c.id);categories.push(Object.freeze({id:c.id,label:c.label,order:c.order,revision:c.revision}));}
 for(const l of input.links){if(!row(l,scope,linkKeys,LIMITS.linkLabel)||ids.has(l.id)||!opaque(l.categoryId)||!categoryIds.has(l.categoryId))return null;const safe=httpsUrl(l.url);if(!safe)return null;ids.add(l.id);links.push(Object.freeze({id:l.id,categoryId:l.categoryId,label:l.label,url:safe.url,order:l.order,revision:l.revision}));}
 const sorted=searchDirectory({categories,links},'');
 const directory=Object.freeze({categories:Object.freeze(sorted.categories),links:Object.freeze(sorted.links)});
 return new TextEncoder().encode(JSON.stringify(directory)).length<=VIEW_BYTES?directory:null;
}

// Pure lifecycle fixture; actual React parent must remount/clear on verified
// authority changes and revalidate authority at every asynchronous completion.
// viewKey is a non-secret verified session/client instance identifier, not a bearer token.
// Each binding returns a fresh local handle: callbacks must capture it before I/O.
// No transport or automatic retries.
export type Draft = Readonly<{query:string;categoryLabel:string;linkLabel:string;url:string;editingId:string|null}>;
const EMPTY:Draft=Object.freeze({query:'',categoryLabel:'',linkLabel:'',url:'',editingId:null});
export type View = Readonly<{directory:Directory|null;draft:Draft;pending:boolean;notice:'saved'|'unavailable'|'not-applied'|null;writeBlocked:boolean}>;
type Mutation={ticket:symbol;receiptKey:string};
type Pending={ticket:symbol;kind:'load'|'reconcile'}|({kind:'mutation'}&Mutation);
export function createViewAcceptance(){
 let scope:ViewScope|null=null,closed=false,directory:Directory|null=null,draft=EMPTY,notice:View['notice']=null;
 let handle:symbol|null=null,pending:Pending|null=null,uncertain:Mutation|null=null,admitted=false;
 const clear=()=>{handle=null;scope=null;directory=null;draft=EMPTY;notice=null;pending=null;uncertain=null;admitted=false;};
 // A fresh binding defaults to read-only. Admission is a current trusted durable
 // assertion of no unresolved writes, not a result of loading the directory.
 function bind(next:unknown,admission?:'clear'|'blocked'):symbol|null{
  if(closed||!validScope(next)){clear();return null;}
  if(!scope||!same(scope,next)){clear();scope=Object.freeze({...next});handle=Symbol('view-binding');}
  if(!uncertain)admitted=admission==='clear';
  else if(admission!=='clear')admitted=false;
  return handle;
 }
 function begin(binding:symbol,kind:'load'|'mutation'|'reconcile',receiptKey?:string):symbol|null{
  if(closed||!scope||!handle||binding!==handle||pending)return null;
  if(kind==='mutation'&&(!directory||!admitted||uncertain||!opaque(receiptKey)))return null;
  if(kind==='reconcile'&&!uncertain)return null;
  const ticket=Symbol('view-operation');
  pending=kind==='mutation'&&opaque(receiptKey)?{ticket,kind,receiptKey}:{ticket,kind:kind==='reconcile'?'reconcile':'load'};
  if(!uncertain)notice=null;
  return ticket;
 }
 // Check ticket first: an old completion must not clear a newer session or request.
 function current(ticket:symbol,verified:unknown):boolean{
  if(closed||!pending||pending.ticket!==ticket)return false;
  if(!scope||!validScope(verified)||!same(scope,verified)){clear();return false;}
  return true;
 }
 function complete(ticket:symbol,verified:unknown,input:unknown):boolean{
  if(!current(ticket,verified)||pending?.kind==='reconcile')return false;
  const projected=projectDirectory(scope,input);
  if(!projected){clear();return false;}
  const mutation=pending?.kind==='mutation';pending=null;directory=projected;
  if(mutation){draft=EMPTY;notice='saved';}return true;
 }
 function fail(ticket:symbol,verified:unknown,code:'UNAUTHENTICATED'|'FORBIDDEN'|'UNAVAILABLE'):boolean{
  if(!current(ticket,verified))return false;
  if(code!=='UNAVAILABLE'){clear();return true;}
  if(pending?.kind==='mutation'){
   uncertain={ticket:pending.ticket,receiptKey:pending.receiptKey};admitted=false;
  }else if(pending?.kind==='load'){
   if(!uncertain){clear();return true;}
   directory=null;
  }
  pending=null;notice='unavailable';return true;
 }
 // Proof is produced only by the trusted durable adapter for the exact mutation
 // identity/fingerprint. A missing receipt is NOT a definitive not-applied result.
 // Reconciliation is separate from refresh and consumes its own operation ticket.
 function reconcile(ticket:symbol,verified:unknown,proof:unknown,input:unknown):boolean{
  if(!current(ticket,verified)||pending?.kind!=='reconcile'||!uncertain)return false;
  pending=null;
  if(!record(proof)||!exact(proof,['receiptKey','mutationTicket','outcome','writeAdmission'])||proof.writeAdmission!=='clear'||proof.receiptKey!==uncertain.receiptKey||proof.mutationTicket!==uncertain.ticket||(proof.outcome!=='committed'&&proof.outcome!=='not-applied'))return false;
  const projected=projectDirectory(scope,input);
  if(!projected){directory=null;return false;}
  directory=projected;uncertain=null;admitted=true;
  if(proof.outcome==='committed'){draft=EMPTY;notice='saved';}else notice='not-applied';
  return true;
 }
 function setDraft(binding:symbol,value:Draft):boolean{
  if(closed||!scope||!handle||binding!==handle||!directory||pending||uncertain||typeof value.query!=='string'||value.query.length>120||typeof value.categoryLabel!=='string'||value.categoryLabel.length>LIMITS.categoryLabel*2||typeof value.linkLabel!=='string'||value.linkLabel.length>LIMITS.linkLabel*2||typeof value.url!=='string'||value.url.length>LIMITS.url||(value.editingId!==null&&!opaque(value.editingId)))return false;
  draft=Object.freeze({query:value.query,categoryLabel:value.categoryLabel,linkLabel:value.linkLabel,url:value.url,editingId:value.editingId});return true;
 }
 return Object.freeze({bind,begin,complete,fail,reconcile,setDraft,revoke:clear,unmount:()=>{closed=true;clear();},view:():View=>Object.freeze({directory,draft,pending:pending!==null,notice,writeBlocked:!admitted||uncertain!==null})});
}
