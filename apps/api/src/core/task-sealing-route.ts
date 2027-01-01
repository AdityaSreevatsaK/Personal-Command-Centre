// Converts tasks and goals stored before the switch, a few at a time, when the owner asks.
// GET tries one page without writing; POST converts it. GET with part=check opens every sealed
// item, to find one that cannot be opened. With the switch on, plain rows are
// sealed; with the switch off, sealed rows are opened again, which is what a rollback needs.
// Running it again continues where it stopped, because converted rows no longer match.
import type {ApplicationContext,ModuleHandler} from './application';
import type {AdmissionDatabase} from './productivity-admission';
import {noBlockingAttempts} from './productivity-attempt-integrity';
import type {PrivateRecordBox,PrivateRecordScope} from './private-records';
import {attemptMark,isSealed,keyFits,MAX_STORED_BYTES,openTask,SEALING_ON,sealingFrom,sealingRead,sealTask,storedBytes,taskKeyId} from './task-content';
import {emptyBody} from './empty-body';
import type {Item} from '../modules/productivity/domain';
import {isRememberedSession} from '../auth/remembered-browsers';
import {HTTP_STATUS,type ErrorCode} from '../../../../packages/shared-core/contracts';
export const TASK_SEALING_PATH='/api/v1/productivity/sealing';
type Value=string|number|null;
type Guard=Readonly<{sql:string;args:readonly Value[]}>;
type Row=Record<string,unknown>;
type Part='items'|'digests'|'check';
// Small enough for the free plan's limit on statements in one request.
const PAGE={items:15,digests:40,check:40};
const fail=(code:ErrorCode,id:string)=>Response.json({ok:false,error:{code,correlationId:id}},{status:HTTP_STATUS[code]});
const slots=(n:number)=>Array(n).fill('?').join(',');
const same=(x:Row,y:Row)=>Object.keys(x).length===Object.keys(y).length&&Object.keys(x).every(k=>JSON.stringify(x[k])===JSON.stringify(y[k]));
// The other form of one stored row, proven to open to exactly the same item. Null if it cannot be.
async function converted(row:Row,owner:string,box:PrivateRecordBox):Promise<string|null>{
 try{
  const stored:unknown=JSON.parse(String(row.payload)),item=await openTask(stored,box) as Row;
  if(typeof item.title!=='string'||!Array.isArray(item.milestones)||item.ownerScope!==owner||row.source_key!==JSON.stringify([owner,item.kind,item.id])||item.revision!==row.revision||item.generation!==row.generation)return null;
  const next=isSealed(stored)?JSON.stringify(item):await sealTask(item as unknown as Item,box);
  return storedBytes(next)<=MAX_STORED_BYTES&&same(await openTask(JSON.parse(next),box) as Row,item)?next:null;
 }catch{return null;}
}
// A committed save keeps a digest of its command. Ones from before the switch are replaced by
// a mark that says nothing about the text, together in the attempt and in its receipt. One
// without the other keeps the old digest and is reported: the two can only change together.
async function remarked(row:Row,box:PrivateRecordBox):Promise<Value[]|null|undefined>{
 const key=String(row.receipt_key),old=String(row.digest),next=await attemptMark(box,key);
 if(old===next)return undefined;
 try{
  const {data}=JSON.parse(String(row.payload)) as Row,payload=(digest:string)=>JSON.stringify({recordKey:key,digest,data});
  return row.payload===payload(old)&&row.receipt_digest===old?[key,old,next,payload(next),await box.mark(JSON.stringify(['task-capture',key]))]:null;
 }catch{return null;}
}
export function createTaskSealing(port:Readonly<{db:AdmissionDatabase;box:PrivateRecordBox|null;owner:string;origin:string;guard:(c:ApplicationContext)=>Guard;admitted:(r:Request,c:ApplicationContext)=>boolean;released:(r:Request,c:ApplicationContext)=>Promise<boolean>}>):ModuleHandler{
 const {db,box,owner}=port;
 async function run(statements:Parameters<AdmissionDatabase['batch']>[0]){
  const out=await db.batch(statements);if(out.length!==statements.length||out.some(x=>x.success!==true))throw Error('sealing');return out;
 }
 // Notes, where their table exists, are sealed with the same key. If it cannot open one, it
 // is not the key to seal tasks with. Null when there is no note to try.
 async function opensNote(box:PrivateRecordBox):Promise<boolean|null>{
  const [note]=await run([db.prepare('SELECT owner,kind,id,revision,sealed FROM private_record WHERE owner=? AND deleted=0 LIMIT 1').bind(owner)]),row=note!.results?.[0] as Row|undefined;
  return row?await box.open(row as unknown as PrivateRecordScope,String(row.sealed))!==null:null;
 }
 // Null: refused, because there is no note to prove the key.
 async function step(c:ApplicationContext,box:PrivateRecordBox,part:Part,after:number,write:boolean){
  const g=port.guard(c),keyId=await taskKeyId(box),fits=part==='check'?{sql:'1',args:[]}:keyFits(owner,keyId),guarded=`${g.sql} AND ${fits.sql}`,args=[...g.args,...fits.args];
  const page=part==='digests'
   ?db.prepare(`SELECT t.rowid AS place,t.kind,COALESCE(t.target_id,json_extract(r.source_key,'$[2]')) AS id,t.receipt_key,t.digest,r.digest AS receipt_digest,r.payload FROM tx_attempt t LEFT JOIN tx_receipt r ON r.record_key=t.receipt_key WHERE t.owner=? AND t.kind IN('task','goal') AND t.state<>'open' AND t.rowid>? AND ${SEALING_ON}=1 ORDER BY t.rowid LIMIT ?`)
   :db.prepare(`SELECT s.rowid AS place,s.kind,s.id,s.source_key,s.revision,s.generation,s.payload FROM tx_source s WHERE s.owner=? AND s.kind IN('task','goal') AND s.rowid>? AND (json_extract(s.payload,'$.sealedBy') IS NULL)=${part==='check'?'0':SEALING_ON} ORDER BY s.rowid LIMIT ?`);
  // Receipts whose attempt is missing: they are in no page, so the last page names them.
  const unpaired=part==='digests'?[db.prepare(`SELECT s.kind,s.id FROM tx_receipt r JOIN tx_source s ON s.source_key=r.source_key WHERE r.owner=? AND s.kind IN('task','goal') AND ${SEALING_ON}=1 AND NOT EXISTS(SELECT 1 FROM tx_attempt t WHERE t.receipt_key=r.record_key) ORDER BY r.rowid`).bind(owner)]:[];
  const [allowed,on,found,notes,alone]=await run([db.prepare('SELECT 1 AS ok WHERE '+guarded).bind(...args),db.prepare(sealingRead).bind(),page.bind(owner,after,PAGE[part]),db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='table' AND name='private_record'").bind(),...unpaired]);
  const proven=(notes!.results?.[0] as Row).n===0?null:await opensNote(box);
  // A key that could not open the note never seals anything. A dry run reports it instead, and
  // going back needs no note: an item that opens proves the key itself.
  const sealing=sealingFrom(on);
  if(allowed!.results?.length!==1||write&&sealing&&proven===false)throw Error('sealing');
  const rows=(found!.results??[]) as Row[],place=rows.at(-1)?.place;
  const results=await Promise.all(rows.map(async row=>part==='digests'?remarked(row,box):part==='items'?converted(row,owner,box):await converted(row,owner,box)===null?null:undefined));
  const next=rows.length===PAGE[part]&&typeof place==='number'?place:null;
  const problemItems=[...rows.filter((_,i)=>results[i]===null),...(next===null?(alone?.results??[]) as Row[]:[])].map(({kind,id})=>({kind,id})),problems=problemItems.length,ready=results.flatMap((x,i)=>x===null||x===undefined?[]:[{row:rows[i]!,next:x}]);
  // `done` speaks for the rows from `after` on: a whole part is done when every page from 0 is clear.
  const report={switch:sealing?'on':'off',part,ready:ready.length,problems,changed:0,next,done:!ready.length&&!problems&&next===null,problemItems,keyId,keyProven:proven===true};
  if(write&&sealing&&proven!==true)return null;
  if(!write||!ready.length)return report;
  // All of the ready rows or none; one that cannot be converted exactly stays as it is. No
  // save may be open, so none can lose the exact row it is about to replace.
  const check=(id:number,sql:string,values:readonly Value[])=>db.prepare(`INSERT INTO tx_batch_guard(id,ok) VALUES(${id},CASE WHEN ${sql} THEN 1 ELSE 0 END)`).bind(...values);
  let changes,settled;
  if(part==='items'){
   const keys=ready.map(x=>String(x.row.source_key));
   changes=ready.map(x=>db.prepare('UPDATE tx_source SET payload=? WHERE source_key=? AND owner=? AND payload=?').bind(x.next as string,String(x.row.source_key),owner,String(x.row.payload)));
   settled=check(2,`(SELECT COUNT(*) FROM tx_source WHERE source_key IN(${slots(keys.length)}) AND json_extract(payload,'$.sealedBy') IS ${sealing?'NOT ':''}NULL)=${keys.length}`,keys);
  }else{
   const list=JSON.stringify(ready.map(x=>x.next)),at=(i:number)=>`json_extract(j.value,'$[${i}]')`;
   changes=[db.prepare(`UPDATE tx_receipt SET digest=${at(2)},payload=${at(3)} FROM json_each(?) j WHERE record_key=${at(0)} AND digest=${at(1)}`).bind(list),
    db.prepare(`UPDATE tx_attempt SET digest=${at(2)},capture_binding_digest=${at(4)} FROM json_each(?) j WHERE receipt_key=${at(0)} AND digest=${at(1)} AND state='committed'`).bind(list)];
   settled=check(2,`(SELECT COUNT(*) FROM json_each(?) j JOIN tx_attempt t ON t.receipt_key=${at(0)} AND t.digest=${at(2)} AND t.capture_binding_digest=${at(4)} JOIN tx_receipt r ON r.record_key=t.receipt_key AND r.digest=t.digest AND r.payload=${at(3)})=${ready.length}`,[list]);
  }
  await run([check(1,`${guarded} AND ${SEALING_ON}=${sealing?1:0} AND ${noBlockingAttempts()}`,[...args,owner]),...changes,settled,db.prepare('DELETE FROM tx_batch_guard WHERE id IN(1,2)').bind()]);
  return {...report,changed:ready.length};
 }
 return async(r,c,id)=>{try{
  // Converting everything that is stored is for the owner's own sign-in, never for a second computer.
  if(isRememberedSession(c.principal.sessionId))return fail('FORBIDDEN',id);
  const u=new URL(r.url),part=u.searchParams.get('part'),after=u.searchParams.get('after')??'0',write=r.method==='POST';
  let unknown=false;u.searchParams.forEach((_v,k)=>{if(k!=='part'&&k!=='after')unknown=true;});
  if(u.pathname!==TASK_SEALING_PATH||!write&&r.method!=='GET'||(part!=='items'&&part!=='digests'&&(part!=='check'||write))||unknown||!/^(0|[1-9][0-9]{0,14})$/.test(after)||write&&!await emptyBody(r))return fail('INVALID_INPUT',id);
  if(write&&(r.headers.get('Origin')!==port.origin||r.headers.get('X-CSRF-Token')!==c.principal.csrf))return fail('FORBIDDEN',id);
  if(!box||!port.admitted(r,c))return fail('UNAVAILABLE',id);
  const report=await step(c,box,part,Number(after),write);
  if(!await port.released(r,c))return fail('UNAVAILABLE',id);
  return report?Response.json({ok:true,data:report}):fail('CONFLICT',id);
 }catch{return fail('UNAVAILABLE',id);}};
}
