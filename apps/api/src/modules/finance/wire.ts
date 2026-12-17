import {canonicalCommand,digest} from './durable.js';
import {date,nextDue,type Draft,type Ledger} from './commitments.js';
export type Review=Readonly<{revision:number;rows:readonly {draft:Draft;status:'new'|'duplicate'|'review'|'conflict'}[];digest:string}>;
export const exact=(x:unknown,k:readonly string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
export const MAX_RESPONSE_BYTES=262144;
export function responseText(data:unknown){const raw=JSON.stringify({ok:true,data});if(new TextEncoder().encode(raw).length>MAX_RESPONSE_BYTES)throw Error('UNAVAILABLE');return raw;}
// Reject unknown fields and bound every row before serialising or displaying it.
export function ledgerWire(r:unknown):Ledger {
 if(!exact(r,['revision','nextId','items'])||!Number.isSafeInteger(r.revision)||Number(r.revision)<0||!Number.isSafeInteger(r.nextId)||Number(r.nextId)<1||!Array.isArray(r.items)||r.items.length>500)throw Error('UNAVAILABLE');
 const ids=new Set<string>(),external=new Set<string>(),items:Ledger['items'][number][]=[];
 for(const row of r.items){
  if(!exact(row,['kind','label','currency','minor','due','frequency','externalId','id','revision','anchor','cycle','settled'])||typeof row.id!=='string'||!/^c[1-9][0-9]*$/.test(row.id)||!Number.isSafeInteger(Number(row.id.slice(1)))||Number(row.id.slice(1))>=Number(r.nextId)||ids.has(row.id)||typeof row.anchor!=='string'||!date(row.anchor)||!Number.isSafeInteger(row.cycle)||Number(row.cycle)<0||typeof row.settled!=='boolean')throw Error('UNAVAILABLE');
  const c=canonicalCommand({expected:r.revision,action:{kind:'edit',id:row.id,revision:row.revision,entry:{kind:row.kind,label:row.label,currency:row.currency,minor:row.minor,due:row.due,frequency:row.frequency,externalId:row.externalId}}});
  if(c.action.kind!=='edit'||c.action.revision>Number(r.revision)||(c.action.entry.frequency==='once'?(row.cycle!==0||row.anchor!==row.due):(row.settled||nextDue(row.anchor,c.action.entry.frequency,Number(row.cycle))!==row.due)))throw Error('UNAVAILABLE');
  const e=c.action.entry;if(e.externalId!==null){if(external.has(e.externalId))throw Error('UNAVAILABLE');external.add(e.externalId);}ids.add(row.id);
  items.push({...e,id:c.action.id,revision:c.action.revision,anchor:row.anchor,cycle:Number(row.cycle),settled:row.settled});
 }
 const data={revision:Number(r.revision),nextId:Number(r.nextId),items};responseText(data);return data;
}
export async function reviewWire(r:unknown,entries:readonly Draft[]):Promise<Review>{
 if(!exact(r,['revision','rows','digest'])||!Number.isSafeInteger(r.revision)||Number(r.revision)<0||typeof r.digest!=='string'||!/^[a-f0-9]{64}$/.test(r.digest)||!Array.isArray(r.rows)||entries.length<1||entries.length>100||r.rows.length!==entries.length)throw Error('UNAVAILABLE');
 const rows:Review['rows'][number][]=[];
 for(const [i,x] of r.rows.entries()){
  if(!exact(x,['draft','status'])||(x.status!=='new'&&x.status!=='duplicate'&&x.status!=='review'&&x.status!=='conflict')||JSON.stringify(x.draft)!==JSON.stringify(entries[i]))throw Error('UNAVAILABLE');
  rows.push({draft:structuredClone(entries[i]!),status:x.status});
 }
 const data={revision:Number(r.revision),rows,digest:r.digest};responseText(data);
 if(data.digest!==await digest([data.revision,data.rows]))throw Error('UNAVAILABLE');return data;
}
