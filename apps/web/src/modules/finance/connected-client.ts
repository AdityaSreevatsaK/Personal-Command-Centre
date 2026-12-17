import {canonicalCommand,type Command,type Receipt} from '../../../../api/src/modules/finance/durable.js';
import {preview,empty,type Draft,type Ledger,type PreviewRow} from '../../../../api/src/modules/finance/commitments.js';
export type Review=Readonly<{revision:number;rows:readonly PreviewRow[];digest:string}>;
// S01 supplies request-bound, verified, same-origin shared admission transport.
// No URL, independent idempotency store, auto-retry or synthetic fallback here.
export interface FinancePort {
 read(signal:AbortSignal):Promise<Ledger>;
 // Trusted port validates the exact review digest and then rechecks its captured scope/token before release.
 review(entries:readonly Draft[],signal:AbortSignal):Promise<Review>;
 status(signal:AbortSignal):Promise<'clear'|'blocked'>;
 submit(key:string,command:Command,signal:AbortSignal):Promise<Receipt>;
 reconcile(key:string,command:Command,signal:AbortSignal):Promise<Receipt|null>;
}
type Pending=Readonly<{key:string;command:Command}>;
export function createFinanceClient(port:FinancePort,key:()=>string){
 let pending:Pending|null=null,busy=false,disposed=false,lastImport:Readonly<{key:string;revision:number}>|null=null;
 const remember=(p:Pending,r:Receipt)=>{if(p.command.action.kind==='import')lastImport={key:p.key,revision:r.revision};else if(p.command.action.kind==='rollback-import'&&lastImport?.key===p.command.action.importKey)lastImport=null;};
 const ensure=(s:AbortSignal)=>{if(disposed||s.aborted)throw Error('UNAVAILABLE');};
 const receipt=(r:Receipt,c:Command)=>{if(!r||r.revision!==c.expected+1||!Array.isArray(r.affected)||r.affected.length<1||r.affected.length>100||new Set(r.affected).size!==r.affected.length||r.affected.some(x=>typeof x!=='string'||!/^c[1-9][0-9]*$/.test(x)))throw Error('UNAVAILABLE');return {revision:r.revision,affected:[...r.affected]};};
 return {
  async read(s:AbortSignal){ensure(s);const value=await port.read(s);ensure(s);return value;},
  async status(s:AbortSignal){ensure(s);const state=await port.status(s);ensure(s);if(state!=='clear'&&state!=='blocked')throw Error('UNAVAILABLE');return state;},
  async review(csv:string,s:AbortSignal){ensure(s);const entries=preview(empty(),csv).rows.map(x=>x.draft);const r=await port.review(entries,s);ensure(s);if(!Number.isSafeInteger(r.revision)||r.revision<0||!Array.isArray(r.rows)||r.rows.length!==entries.length||r.rows.some((x,i)=>!['new','duplicate','review','conflict'].includes(x.status)||JSON.stringify(x.draft)!==JSON.stringify(entries[i]))||typeof r.digest!=='string'||!/^[a-f0-9]{64}$/.test(r.digest))throw Error('UNAVAILABLE');ensure(s);return r;},
  async submit(input:Command,s:AbortSignal){ensure(s);if(busy||pending)throw Error('UNRESOLVED');busy=true;try{const command=canonicalCommand(input);if(await port.status(s)!=='clear')throw Error('UNRESOLVED');ensure(s);const k=key();if(!/^[A-Za-z0-9_-]{1,128}$/.test(k))throw Error('UNAVAILABLE');pending={key:k,command};const r=receipt(await port.submit(k,structuredClone(command),s),command);ensure(s);remember(pending,r);pending=null;return r;}finally{busy=false;}},
  async reconcile(s:AbortSignal){ensure(s);if(busy||!pending)return null;busy=true;try{const p=pending,r=await port.reconcile(p.key,structuredClone(p.command),s);ensure(s);if(!r)return null;const confirmed=receipt(r,p.command);remember(p,confirmed);pending=null;return confirmed;}finally{busy=false;}},
  unresolved:()=>pending!==null,
  lastImport:()=>lastImport?{...lastImport}:null,
  dispose(){disposed=true;pending=null;lastImport=null;}
 };
}
