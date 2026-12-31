// Link icons in their own optional table. Cosmetic and idempotent: the last save
// wins and repeating one is harmless, so they stay outside the directory ledger.
import type {ApplicationContext} from '../../core/application';
import type {AdmissionDatabase} from '../../core/productivity-admission';
import {canonicalProductivityGuard} from '../../core/productivity-canonical-guard';
import {ICON_LIMITS,parseIcon,type IconChange} from '../../../../../packages/shared-core/link-icons';
export type StoredIcons=Readonly<{available:boolean;icons:readonly Readonly<{linkId:string;icon:string}>[]}>;
type Row=Record<string,unknown>;
// An icon counts only while its link exists.
const LIVE="EXISTS(SELECT 1 FROM gateway_directory_rows d WHERE d.owner_id=i.owner AND d.id=i.link_id AND d.kind='link')";
export function createLinkIconStorage(db:AdmissionDatabase){
 async function run(statements:Parameters<AdmissionDatabase['batch']>[0]){
  const out=await db.batch(statements);
  if(out.length!==statements.length||out.some(r=>r?.success!==true))throw Error('UNAVAILABLE');
  return out;
 }
 // False until the reviewed migration has been applied. A trip of its own, so it is asked only after a failure.
 async function ready():Promise<boolean>{
  const [r]=await run([db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='table' AND name=?").bind('gateway_link_icon')]);
  return (r!.results?.[0] as Row|undefined)?.n===1;
 }
 // Every statement repeats the planner's session and scope check in SQL.
 async function list(c:ApplicationContext,deadline:number):Promise<StoredIcons>{
  try{return await stored(c,deadline);}catch(error){if(await ready())throw error;return {available:false,icons:[]};}
 }
 async function stored(c:ApplicationContext,deadline:number):Promise<StoredIcons>{
  const g=canonicalProductivityGuard(c,deadline);
  const [r]=await run([db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END AS current,i.link_id,i.media,i.data FROM (SELECT 1) one LEFT JOIN gateway_link_icon i ON i.owner=? AND ${LIVE} ORDER BY i.link_id LIMIT ${ICON_LIMITS.links}`).bind(...g.args,c.principal.ownerId)]);
  const rows=(r!.results??[]) as Row[];
  if(!rows.length||rows.some(x=>x.current!==1))throw Error('UNAVAILABLE');
  const icons=rows.flatMap(x=>{const icon='data:'+x.media+';base64,'+x.data;return typeof x.link_id==='string'&&parseIcon(icon)?[{linkId:x.link_id,icon}]:[];});
  return {available:true,icons};
 }
 async function save(c:ApplicationContext,changes:readonly IconChange[],deadline:number):Promise<'saved'|'full'|'unset'>{
  try{return await store(c,changes,deadline);}catch(error){if(await ready())throw error;return 'unset';}
 }
 async function store(c:ApplicationContext,changes:readonly IconChange[],deadline:number):Promise<'saved'|'full'>{
  const owner=c.principal.ownerId,g=canonicalProductivityGuard(c,deadline),ids=JSON.stringify(changes.map(x=>x.linkId));
  const added=changes.flatMap(x=>{const icon=x.icon===null?null:parseIcon(x.icon);return icon?[{linkId:x.linkId,...icon}]:[];});
  if(added.length){
   const [r]=await run([db.prepare(`SELECT COUNT(*) AS n FROM gateway_link_icon i WHERE i.owner=? AND ${LIVE} AND i.link_id NOT IN(SELECT value FROM json_each(?))`).bind(owner,ids)]);
   const kept=(r!.results?.[0] as Row|undefined)?.n;
   if(typeof kept!=='number')throw Error('UNAVAILABLE');
   if(kept+added.length>ICON_LIMITS.links)return 'full';
  }
  // One transaction: clear the named links and any deleted ones, then add.
  await run([
   db.prepare(`DELETE FROM gateway_link_icon AS i WHERE i.owner=? AND (i.link_id IN(SELECT value FROM json_each(?)) OR NOT ${LIVE}) AND ${g.sql}`).bind(owner,ids,...g.args),
   db.prepare(`INSERT INTO gateway_link_icon(owner,link_id,media,data) SELECT d.owner_id,d.id,json_extract(q.value,'$.media'),json_extract(q.value,'$.data') FROM json_each(?) q JOIN gateway_directory_rows d ON d.owner_id=? AND d.id=json_extract(q.value,'$.linkId') AND d.kind='link' WHERE ${g.sql}`).bind(JSON.stringify(added),owner,...g.args)
  ]);
  return 'saved';
 }
 return Object.freeze({list,save});
}
