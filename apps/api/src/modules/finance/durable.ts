import {add,apply,change,draft,empty,date,nextDue,preview,totals,type Draft,type Ledger,type PreviewRow} from './commitments.js';
import {readMinor} from './finance-rules.js';
export type Claim=Readonly<{externalId:string;digest:string;recordId:string}>;
export type Snapshot=Readonly<{ledger:Ledger;claims:readonly Claim[]}>;
export type Receipt=Readonly<{revision:number;affected:readonly string[]}>;
export type Command=Readonly<{expected:number;action:Action}>;
export type Action={kind:'add';entry:Draft}|{kind:'edit';id:string;revision:number;entry:Draft}|{kind:'settle'|'remove';id:string;revision:number}|{kind:'rollback-import';importKey:string;importRevision:number}|{kind:'import';entries:readonly Draft[];reviewDigest:string;confirmReview:boolean};
export const initial=():Snapshot=>({ledger:empty(),claims:[]});
const hashOk=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const idOk=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const int=(v:unknown,min=0):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export async function digest(value:unknown){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');}
function canonical(value:unknown):Draft {
 if(!exact(value,['kind','label','currency','minor','due','frequency','externalId']))throw Error('INVALID_INPUT');
 const {kind,label,currency,minor,due,frequency,externalId}=value;
 if([kind,label,currency,minor,due,frequency].some(x=>typeof x!=='string')||(externalId!==null&&!idOk(externalId)))throw Error('INVALID_INPUT');
 const n=readMinor(minor);if(n<=0n)throw Error('INVALID_INPUT');
 const d=draft({kind:kind as string,label:label as string,currency:currency as string,amount:`${n/100n}.${(n%100n).toString().padStart(2,'0')}`,due:due as string,frequency:frequency as string,external_id:(externalId as string|null)??''});
 return d;
}
const entryOf=(r:Draft):Draft=>canonical({kind:r.kind,label:r.label,currency:r.currency,minor:r.minor,due:r.due,frequency:r.frequency,externalId:r.externalId});
// Stored source only, never an execution/admission ledger. Claims retain original import identity
// until security-approved purge/rollback is allocated; deletion cannot silently re-import a bill.
export function decodeSnapshot(raw:string):Snapshot {
 if(typeof raw!=='string'||new TextEncoder().encode(raw).length>262144)throw Error('UNAVAILABLE');
 const s:unknown=JSON.parse(raw);if(!exact(s,['ledger','claims'])||!exact(s.ledger,['revision','nextId','items'])||!int(s.ledger.revision)||!int(s.ledger.nextId,1)||!Array.isArray(s.ledger.items)||s.ledger.items.length>500||!Array.isArray(s.claims)||s.claims.length>1000)throw Error('UNAVAILABLE');
 const ids=new Set<string>(),claims=new Set<string>(),claimRecords=new Set<string>();
 for(const r of s.ledger.items){if(!exact(r,['kind','label','currency','minor','due','frequency','externalId','id','revision','anchor','cycle','settled'])||!idOk(r.id)||!/^c[1-9][0-9]*$/.test(r.id)||!int(Number(r.id.slice(1)),1)||Number(r.id.slice(1))>=s.ledger.nextId||ids.has(r.id)||!int(r.revision,1)||typeof r.anchor!=='string'||!date(r.anchor)||!int(r.cycle)||typeof r.settled!=='boolean')throw Error('UNAVAILABLE');const d=entryOf(r as unknown as Draft);if(d.frequency==='once'?(r.cycle!==0||r.anchor!==d.due):(r.settled||nextDue(r.anchor,d.frequency,r.cycle)!==d.due))throw Error('UNAVAILABLE');ids.add(r.id);}
 for(const c of s.claims){if(!exact(c,['externalId','digest','recordId'])||!idOk(c.externalId)||!hashOk(c.digest)||!idOk(c.recordId)||!/^c[1-9][0-9]*$/.test(c.recordId)||!int(Number(c.recordId.slice(1)),1)||Number(c.recordId.slice(1))>=s.ledger.nextId||claims.has(c.externalId)||claimRecords.has(c.recordId))throw Error('UNAVAILABLE');claims.add(c.externalId);claimRecords.add(c.recordId);}
 const result=s as unknown as Snapshot;
 for(const r of result.ledger.items){const c=result.claims.find(x=>x.recordId===r.id);if(r.externalId===null?!!c:!c||c.externalId!==r.externalId)throw Error('UNAVAILABLE');}
 return result;
}
export function encode(s:Snapshot){const raw=JSON.stringify(s);decodeSnapshot(raw);return raw;}
// Fixed source namespace: one commitments CSV format, not bank statement identities.
// Digest is bound to original canonical content, not the mutable due date or later edits.
export async function reviewEntries(s:Snapshot,entries:readonly Draft[]){
 if(!Array.isArray(entries)||entries.length<1||entries.length>100)throw Error('INVALID_INPUT');
 const seen=new Map(s.claims.map(c=>[c.externalId,c.digest])),existing=s.ledger.items.map(entryOf),rows:PreviewRow[]=[];
 for(const item of entries){const d=canonical(item);if(/^[=+\-@]/.test(d.label))throw Error('INVALID_INPUT');const fingerprint=await digest(d),prior=d.externalId===null?undefined:seen.get(d.externalId);
 const status=prior!==undefined?(prior===fingerprint?'duplicate':'conflict'):existing.some(x=>same({...x,externalId:null},{...d,externalId:null}))?'review':'new';rows.push({draft:d,status});if(status==='new'||status==='review'){existing.push(d);if(d.externalId!==null)seen.set(d.externalId,fingerprint);}}
 return {revision:s.ledger.revision,rows,digest:await digest([s.ledger.revision,rows])};
}
export async function reviewCsv(s:Snapshot,text:string){return reviewEntries(s,preview(empty(),text).rows.map(x=>x.draft));}
export function canonicalCommand(input:unknown):Command {
 if(!exact(input,['expected','action'])||!int(input.expected)||!input.action||typeof input.action!=='object')throw Error('INVALID_INPUT');const a=input.action as Record<string,unknown>;let action:Action;
 if(a.kind==='add'&&exact(a,['kind','entry'])){const d=canonical(a.entry);if(d.externalId!==null)throw Error('INVALID_INPUT');action={kind:'add',entry:d};}
 else if(a.kind==='edit'&&exact(a,['kind','id','revision','entry'])&&idOk(a.id)&&int(a.revision,1))action={kind:'edit',id:a.id,revision:a.revision,entry:canonical(a.entry)};
 else if((a.kind==='settle'||a.kind==='remove')&&exact(a,['kind','id','revision'])&&idOk(a.id)&&int(a.revision,1))action={kind:a.kind,id:a.id,revision:a.revision};
 else if(a.kind==='rollback-import'&&exact(a,['kind','importKey','importRevision'])&&idOk(a.importKey)&&int(a.importRevision,1)&&a.importRevision<=input.expected)action={kind:'rollback-import',importKey:a.importKey,importRevision:a.importRevision};
 else if(a.kind==='import'&&exact(a,['kind','entries','reviewDigest','confirmReview'])&&Array.isArray(a.entries)&&a.entries.length>=1&&a.entries.length<=100&&hashOk(a.reviewDigest)&&typeof a.confirmReview==='boolean')action={kind:'import',entries:a.entries.map(canonical),reviewDigest:a.reviewDigest,confirmReview:a.confirmReview};
 else throw Error('INVALID_INPUT');return {expected:input.expected,action};
}
export async function plan(s:Snapshot,input:Command,original?:Receipt){const c=canonicalCommand(input);if(c.expected!==s.ledger.revision)throw Error('PRECONDITION_FAILED');let ledger:Ledger,claims=[...s.claims],affected:string[];const a=c.action;
 if(a.kind==='import'){const r=await reviewEntries(s,a.entries);if(r.digest!==a.reviewDigest)throw Error('CONFLICT');ledger=apply(s.ledger,r,a.confirmReview);if(ledger===s.ledger)throw Error('CONFLICT');const added=ledger.items.slice(s.ledger.items.length);affected=added.map(x=>x.id);for(const x of added){if(x.externalId!==null)claims.push({externalId:x.externalId,digest:await digest(entryOf(x)),recordId:x.id});}}
 else if(a.kind==='rollback-import'){
  // Only a trusted, independently retained original IMPORT terminal receipt may enter here.
  if(!original||original.revision!==a.importRevision||!Array.isArray(original.affected)||original.affected.length<1||original.affected.length>100||new Set(original.affected).size!==original.affected.length||original.affected.some(id=>!idOk(id)))throw Error('UNAVAILABLE');
  const ids=new Set(original.affected);if(s.ledger.revision>=Number.MAX_SAFE_INTEGER||original.affected.some(id=>!s.ledger.items.some(x=>x.id===id&&x.revision===1&&!x.settled)))throw Error('CONFLICT');
  ledger={...s.ledger,revision:s.ledger.revision+1,items:s.ledger.items.filter(x=>!ids.has(x.id))};claims=claims.filter(x=>!ids.has(x.recordId));affected=[...original.affected];
 }
 else if(a.kind==='add'){ledger=add(s.ledger,a.entry,c.expected);affected=[ledger.items.at(-1)!.id];}
 else {const old=s.ledger.items.find(x=>x.id===a.id);if(!old||old.revision!==a.revision)throw Error('PRECONDITION_FAILED');ledger=change(s.ledger,a.id,a.revision,a.kind==='edit'?{kind:'edit',draft:a.entry}:{kind:a.kind});affected=[a.id];}
 const next={ledger,claims};encode(next);return {next,receipt:{revision:ledger.revision,affected} as Receipt};
}
export {totals};
