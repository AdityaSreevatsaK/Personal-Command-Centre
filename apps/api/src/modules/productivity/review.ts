// Current workload review, not historical completion analytics. No text or IDs in output.
type Kind='task'|'goal';
type Priority='low'|'normal'|'high';
type Row=Readonly<{id:string;kind:Kind;status:'open'|'complete';priority:Priority;due:string|null;revision:number;milestones:readonly {id:string;done:boolean}[]}>;
type Reader={list(kind:Kind,cursor:string|null,signal:AbortSignal):Promise<{items:readonly Row[];nextCursor:string|null}>};
type Counts={open:number;complete:number;overdue:number;dueWithin:number;dueLater:number;undated:number;openHigh:number;openNormal:number;openLow:number;highOverdue:number};
export type WorkloadReview=Readonly<{asOf:string;days:7|30;tasks:Counts;goals:Counts;milestones:{complete:number;total:number;percent:number|null}}>;
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&! /[^A-Za-z0-9_-]/.test(x);
const instant=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const zero=():Counts=>({open:0,complete:0,overdue:0,dueWithin:0,dueLater:0,undated:0,openHigh:0,openNormal:0,openLow:0,highOverdue:0});
export async function loadWorkloadReview(reader:Reader,days:7|30,signal:AbortSignal,now=Date.now()):Promise<WorkloadReview>{
 if((days!==7&&days!==30)||!Number.isSafeInteger(now)||now<0||now>8640000000000000-days*86400000)throw Error('REVIEW_UNAVAILABLE');
 const asOf=new Date(now).toISOString(),end=now+days*86400000,tasks=zero(),goals=zero();let complete=0,total=0;
 for(const kind of ['task','goal'] as const){
  const counts=kind==='task'?tasks:goals;let cursor:string|null=null,previous='';const seen=new Set<string>();
  for(let page=0;;page++){
   if(signal.aborted||page>=8)throw Error('REVIEW_UNAVAILABLE');
   const p=await reader.list(kind,cursor,signal);
   if(signal.aborted||!p||!Array.isArray(p.items)||p.items.length>25||!(p.nextCursor===null||(typeof p.nextCursor==='string'&&/^[A-Za-z0-9_-]{1,128}\.[a-f0-9]{64}$/.test(p.nextCursor))))throw Error('REVIEW_UNAVAILABLE');
   for(const r of p.items){
    if(!r||r.kind!==kind||!opaque(r.id)||r.id<=previous||!Number.isSafeInteger(r.revision)||r.revision<1||(r.status!=='open'&&r.status!=='complete')||(r.priority!=='high'&&r.priority!=='normal'&&r.priority!=='low')||!(r.due===null||instant(r.due))||!Array.isArray(r.milestones)||r.milestones.length>50||(kind==='task'&&r.milestones.length!==0))throw Error('REVIEW_UNAVAILABLE');
    previous=r.id;const mids=new Set<string>();
    for(const m of r.milestones){if(!m||!opaque(m.id)||mids.has(m.id)||typeof m.done!=='boolean')throw Error('REVIEW_UNAVAILABLE');mids.add(m.id);total++;if(m.done)complete++;}
    if(r.status==='complete'){counts.complete++;continue;}
    counts.open++;if(r.priority==='high')counts.openHigh++;else if(r.priority==='normal')counts.openNormal++;else counts.openLow++;
    if(r.due===null)counts.undated++;else {const due=Date.parse(r.due);if(due<now){counts.overdue++;if(r.priority==='high')counts.highOverdue++;}else if(due<end)counts.dueWithin++;else counts.dueLater++;}
   }
   if(p.nextCursor===null)break;
   if(p.items.length!==25||p.nextCursor.split('.')[0]!==previous||seen.has(p.nextCursor))throw Error('REVIEW_UNAVAILABLE');
   seen.add(p.nextCursor);cursor=p.nextCursor;
  }
 }
 if(signal.aborted)throw Error('REVIEW_UNAVAILABLE');
 return {asOf,days,tasks,goals,milestones:{complete,total,percent:total?Math.round(1000*complete/total)/10:null}};
}
