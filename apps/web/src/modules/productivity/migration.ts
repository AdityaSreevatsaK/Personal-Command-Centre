import type {Detail,Receipt} from '../../../../api/src/modules/productivity/handler';
import type {Kind} from '../../../../api/src/modules/productivity/domain';
import type {FormData,ProductivityClient} from './client';
export type MigrationRow=Readonly<FormData&{kind:Kind}>;
type ExportData=Readonly<{json:string;included:number;excluded:number}>;
export type ImportPlan=Readonly<{rows:readonly MigrationRow[];adds:readonly MigrationRow[];duplicates:number;baseline:string;backup:ExportData}>;
export type ImportResult={confirmed:readonly Detail[];status:'complete'|'unverified';attempted:number};
const maxRows=50,maxBytes=65536;
function deny():never{throw Error('MIGRATION_UNAVAILABLE')}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const fields=(v:Record<string,unknown>,ks:string[])=>Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const text=(v:unknown,n:number):v is string=>typeof v==='string'&&v.length<=n&&v.trim().length>0&&!/[\x00-\x1f\x7f]/.test(v);
const utc=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
function row(v:unknown):MigrationRow{
 if(!object(v)||!fields(v,['kind','title','due','priority','category'])||(v.kind!=='task'&&v.kind!=='goal')||!text(v.title,200)||!(v.due===null||utc(v.due))||(v.priority!=='low'&&v.priority!=='normal'&&v.priority!=='high')||!(v.category===null||text(v.category,64)))return deny();
 return {kind:v.kind,title:v.title.trim(),due:v.due,priority:v.priority,category:v.category===null?null:v.category.trim()};
}
const projection=(d:Detail):MigrationRow=>row({kind:d.kind,title:d.title,due:d.due,priority:d.priority,category:d.category});
const key=(r:MigrationRow)=>JSON.stringify([r.kind,r.title,r.due,r.priority,r.category]);
const identity=(d:Detail)=>d.kind+':'+d.id;
const current=(signal:AbortSignal)=>{if(signal.aborted)deny()};
export function parseMigration(raw:string):readonly MigrationRow[]{
 if(typeof raw!=='string'||new TextEncoder().encode(raw).length>maxBytes)return deny();
 const x:unknown=JSON.parse(raw);if(!object(x)||!fields(x,['format','records'])||x.format!=='pcc-productivity-v1'||!Array.isArray(x.records)||x.records.length>maxRows)return deny();
 return x.records.map(row);
}
async function inventory(client:ProductivityClient,signal:AbortSignal):Promise<Detail[]>{
 const out:Detail[]=[];
 for(const kind of ['task','goal'] as const){let cursor:string|null=null,previous='';const seen=new Set<string>();
  for(let page=0;;page++){
   current(signal);if(page>=8)deny();const p=await client.list(kind,cursor,signal);current(signal);
   if(!p||!Array.isArray(p.items)||p.items.length>25||!(p.nextCursor===null||(typeof p.nextCursor==='string'&&/^[A-Za-z0-9_-]{1,128}\.[a-f0-9]{64}$/.test(p.nextCursor)&&!/[^A-Za-z0-9_.-]/.test(p.nextCursor))))deny();
   for(const d of p.items){if(!d||d.kind!==kind||!opaque(d.id)||d.id<=previous||!Number.isSafeInteger(d.revision)||d.revision<1||(d.status!=='open'&&d.status!=='complete')||!Array.isArray(d.milestones)||d.milestones.length>50||(kind==='task'&&d.milestones.length!==0))deny();projection(d);previous=d.id;out.push(d);}
   if(p.nextCursor===null)break;if(p.items.length!==25||p.nextCursor.split('.')[0]!==previous||seen.has(p.nextCursor))deny();seen.add(p.nextCursor);cursor=p.nextCursor;
  }
 }return out;
}
const baseline=(rows:readonly Detail[])=>JSON.stringify(rows.map(d=>[identity(d),d.revision,key(projection(d)),d.status,d.milestones.length]));
export async function prepareImport(client:ProductivityClient,rows:readonly MigrationRow[],signal:AbortSignal):Promise<ImportPlan>{
 if(rows.length>maxRows)deny();const input=rows.map(row),existing=await inventory(client,signal),seen=new Set(existing.map(d=>key(projection(d)))),adds:MigrationRow[]=[];
 for(const r of input){const k=key(r);if(!seen.has(k)){adds.push(r);seen.add(k)}}
 for(const kind of ['task','goal'] as const)if(existing.filter(d=>d.kind===kind).length+adds.filter(d=>d.kind===kind).length>200)deny();
 return {rows:input,adds,duplicates:input.length-adds.length,baseline:baseline(existing),backup:exportRows(existing)};
}
function exportRows(existing:readonly Detail[]):ExportData{
 const records=existing.filter(d=>d.status==='open'&&d.milestones.length===0).map(projection);
 if(records.length>maxRows)deny();const json=JSON.stringify({format:'pcc-productivity-v1',records},null,2);parseMigration(json);return {json,included:records.length,excluded:existing.length-records.length};
}
export async function exportMigration(client:ProductivityClient,signal:AbortSignal):Promise<ExportData>{return exportRows(await inventory(client,signal))}
function matches(d:Detail,r:MigrationRow,receipt:Receipt){return d.kind===r.kind&&d.id===receipt.id&&d.revision===1&&d.status==='open'&&d.milestones.length===0&&key(projection(d))===key(r)}
export async function executeImport(client:ProductivityClient,plan:ImportPlan,signal:AbortSignal):Promise<ImportResult>{
 const fresh=await prepareImport(client,plan.rows,signal);if(fresh.baseline!==plan.baseline)deny();
 const ids=new Set<string>((JSON.parse(fresh.baseline) as [string,number,string,string,number][]).map(x=>x[0]));
 const acknowledged:{row:MigrationRow;receipt:Receipt}[]=[];let attempted=0,uncertain=false;
 for(const r of fresh.adds){
  if(signal.aborted){uncertain=true;break;}
  try{attempted++;const {kind,...form}=r,receipt=await client.create(kind,form);current(signal);
   if(!receipt||receipt.kind!==kind||!opaque(receipt.id)||receipt.revision!==1||ids.has(kind+':'+receipt.id))deny();
   ids.add(kind+':'+receipt.id);acknowledged.push({row:r,receipt});
  }catch{uncertain=true;break;}
 }
 const confirmed:Detail[]=[];
 try{const now=await inventory(client,signal);for(const a of acknowledged){const d=now.find(x=>x.kind===a.row.kind&&x.id===a.receipt.id);if(d&&matches(d,a.row,a.receipt))confirmed.push(d);else uncertain=true;}}
 catch{uncertain=true;}
 return {confirmed,status:uncertain?'unverified':'complete',attempted};
}
// Only live, verified receipts from this mounted import session may be rolled back.
// Never accept a rollback file, delete a changed item, or retry an ambiguous DELETE.
export async function rollbackImport(client:ProductivityClient,confirmed:readonly Detail[],signal:AbortSignal):Promise<{remaining:readonly Detail[];status:'complete'|'unverified'}>{
 if(confirmed.length>maxRows)deny();const remaining=[...confirmed],acknowledged=new Set<string>();let uncertain=false;
 try{const before=await inventory(client,signal);for(const original of [...confirmed].reverse()){
  current(signal);const d=before.find(x=>identity(x)===identity(original));if(!d||!matches(d,projection(original),{id:original.id,kind:original.kind,revision:1}))deny();
  const receipt=await client.remove(d);current(signal);if(!receipt||receipt.id!==d.id||receipt.kind!==d.kind||receipt.revision!==2)deny();acknowledged.add(identity(d));
 }}catch{uncertain=true;}
 try{const after=await inventory(client,signal);for(let i=remaining.length-1;i>=0;i--){const d=remaining[i]!;if(acknowledged.has(identity(d))&&!after.some(x=>identity(x)===identity(d)))remaining.splice(i,1);}}
 catch{uncertain=true;}
 return {remaining,status:uncertain||remaining.length?'unverified':'complete'};
}
