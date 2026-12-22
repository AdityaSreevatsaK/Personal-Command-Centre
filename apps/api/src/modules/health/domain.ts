export type Metric = 'steps'|'distanceMm'|'weightG'|'waterMl'|'supplement';
export type Value = number|boolean;
export type Scope = Readonly<{ownerId:string;profileId:string}>;
export type Observation = Readonly<Scope & {date:string;metric:Metric;value:Value;revision:number;source:'manual'|'native'|'pacer';observedAt:string;importedAt:string}>;
export type DisplayObservation = Omit<Observation,'ownerId'|'profileId'>;
export type Goals = Readonly<{steps:number|null;waterMl:number|null;startWeightG:number|null;targetWeightG:number|null}>;
export type NativeStatus = Readonly<{status:'fresh'|'stale'|'unavailable';refreshCoverage:'complete'|'partial'|'unknown';lastSuccessfulAt:string|null}>;
export type Settings = Readonly<{heightMm:number|null;goals:Goals;nativeActivity:Readonly<Record<'steps'|'distanceMm',NativeStatus>>}>;
export type Day = {date:string;metrics:Record<Metric,DisplayObservation|null>;bmi:number|null};
export type Summary = ReturnType<typeof aggregate>;
export const metrics:readonly Metric[] = ['steps','distanceMm','weightG','waterMl','supplement'];
export const opaque = (v:unknown):v is string => typeof v==='string' && v.length<=128 && v.length>0 && !/[^A-Za-z0-9_-]/.test(v);
export const revision = (v:unknown):v is number => typeof v==='number' && Number.isSafeInteger(v) && v>0;
export const metric = (v:unknown):v is Metric => typeof v==='string' && metrics.includes(v as Metric);
export function date(v:unknown):v is string {
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'1900-01-01'||v>'9999-12-31')return false;
 const d=new Date(v+'T00:00:00.000Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
export function utc(v:unknown):v is string {
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))return false;
 const d=new Date(v);return Number.isFinite(d.getTime())&&d.toISOString()===v;
}
// Technical input limits, not clinical ranges or recommendations; review before schema freeze.
export function validValue(m:Metric,v:unknown):v is Value {
 if(m==='supplement')return typeof v==='boolean';
 const max={steps:1000000,distanceMm:1000000000,weightG:1000000,waterMl:100000}[m];
 return typeof v==='number'&&Number.isSafeInteger(v)&&v>=(m==='weightG'?1:0)&&v<=max;
}
export function shift(day:string,offset:number):string {
 if(!date(day)||!Number.isSafeInteger(offset)||Math.abs(offset)>31)throw Error('INVALID_INPUT');
 const d=new Date(day+'T00:00:00.000Z');d.setUTCDate(d.getUTCDate()+offset);const result=d.toISOString().slice(0,10);if(!date(result))throw Error('INVALID_INPUT');return result;
}
export function windowFor(today:string,days:7|30){if(days!==7&&days!==30)throw Error('INVALID_INPUT');return {from:shift(today,1-days),to:shift(today,1),days};}
function validObservation(o:Observation,s:Scope,from:string,to:string,now:number):boolean {
 return !!o&&o.ownerId===s.ownerId&&o.profileId===s.profileId&&date(o.date)&&o.date>=from&&o.date<to&&metric(o.metric)&&validValue(o.metric,o.value)&&revision(o.revision)&&(o.source==='manual'||(o.source==='native'&&(o.metric==='steps'||o.metric==='distanceMm'))||(o.source==='pacer'&&(o.metric==='steps'||o.metric==='weightG')))&&utc(o.observedAt)&&utc(o.importedAt)&&o.observedAt<=o.importedAt&&Date.parse(o.importedAt)<=now;
}
function checkSettings(s:Settings,now:number){
 if(!s||!s.goals||!(s.heightMm===null||(Number.isSafeInteger(s.heightMm)&&s.heightMm>0&&s.heightMm<=3000))||!s.nativeActivity)throw Error('UNAVAILABLE');
 for(const m of ['steps','distanceMm'] as const){const n=s.nativeActivity[m];if(!n||!['fresh','stale','unavailable'].includes(n.status)||!['complete','partial','unknown'].includes(n.refreshCoverage)||!(n.lastSuccessfulAt===null||(utc(n.lastSuccessfulAt)&&Date.parse(n.lastSuccessfulAt)<=now))||(n.status!=='unavailable'&&n.lastSuccessfulAt===null)||(n.status==='fresh'&&n.refreshCoverage!=='complete'))throw Error('UNAVAILABLE');}
 for(const [m,v] of [['steps',s.goals.steps],['waterMl',s.goals.waterMl],['weightG',s.goals.startWeightG],['weightG',s.goals.targetWeightG]] as const)if(v!==null&&!validValue(m,v))throw Error('UNAVAILABLE');
}
const pickNative=(n:NativeStatus):NativeStatus=>({status:n.status,refreshCoverage:n.refreshCoverage,lastSuccessfulAt:n.lastSuccessfulAt});
const round=(v:number,d=1)=>Math.round(v*10**d)/10**d;
export function aggregate(scope:Scope,today:string,range:7|30,settings:Settings,rows:readonly Observation[],now:number){
 const w=windowFor(today,range);checkSettings(settings,now);
 if(!Array.isArray(rows)||rows.length>range*metrics.length)throw Error('UNAVAILABLE');
 const days:Day[]=Array.from({length:range},(_,i)=>({date:shift(w.from,i),metrics:{steps:null,distanceMm:null,weightG:null,waterMl:null,supplement:null},bmi:null}));
 const byDate=new Map(days.map(d=>[d.date,d]));
 for(const o of rows as readonly Observation[]){if(!validObservation(o,scope,w.from,w.to,now)||(o.source==='native'&&(o.metric==='steps'||o.metric==='distanceMm')&&settings.nativeActivity[o.metric].status==='unavailable'))throw Error('UNAVAILABLE');const day=byDate.get(o.date);if(!day||day.metrics[o.metric])throw Error('UNAVAILABLE');day.metrics[o.metric]={date:o.date,metric:o.metric,value:o.value,revision:o.revision,source:o.source,observedAt:o.observedAt,importedAt:o.importedAt};}
 for(const d of days){const v=d.metrics.weightG?.value;d.bmi=typeof v==='number'&&settings.heightMm!==null?round((v/1000)/(settings.heightMm/1000)**2):null;}
 const nums=(m:Metric)=>days.flatMap(d=>{const v=d.metrics[m]?.value;return typeof v==='number'?[v]:[]});
 const sum=(a:number[])=>a.length?a.reduce((x,y)=>x+y,0):null;
 const avg=(a:number[])=>a.length?round(a.reduce((x,y)=>x+y,0)/a.length):null;
 const steps=nums('steps'),distance=nums('distanceMm'),weights=nums('weightG'),water=nums('waterMl');
 const supplement=days.flatMap(d=>{const v=d.metrics.supplement?.value;return typeof v==='boolean'?[v]:[]});
 const latestWeight=weights.at(-1)??null,firstWeight=weights[0]??null;
 const {startWeightG:start,targetWeightG:target}=settings.goals;
 const goalProgress=latestWeight!==null&&start!==null&&target!==null&&start!==target?Math.max(0,Math.min(100,round(100*(latestWeight-start)/(target-start),0))):null;
 return {profileId:scope.profileId,today,window:w,days,settings:{heightMm:settings.heightMm,goals:{steps:settings.goals.steps,waterMl:settings.goals.waterMl,startWeightG:settings.goals.startWeightG,targetWeightG:settings.goals.targetWeightG},nativeActivity:{steps:pickNative(settings.nativeActivity.steps),distanceMm:pickNative(settings.nativeActivity.distanceMm)}},coverage:Object.fromEntries(metrics.map(m=>[m,days.filter(d=>d.metrics[m]!==null).length])) as Record<Metric,number>,averageSteps:avg(steps),totalDistanceMm:sum(distance),averageWaterMl:avg(water),latestWeightG:latestWeight,weightChangeG:weights.length>=2&&latestWeight!==null&&firstWeight!==null?latestWeight-firstWeight:null,supplementCompleted:supplement.length?supplement.filter(Boolean).length:null,stepGoalDays:steps.length&&settings.goals.steps!==null?steps.filter(v=>v>=settings.goals.steps!).length:null,goalProgress};
}
// One effective observation per metric/day. Do not silently replace a native total with a manual one.
export function planManual(scope:Scope,current:Observation|null,day:string,m:Metric,value:Value,expected:number|null,now:number):Observation {
 if(!opaque(scope.ownerId)||!opaque(scope.profileId)||!date(day)||!metric(m)||!validValue(m,value)||!Number.isSafeInteger(now)||now<0)throw Error('INVALID_INPUT');
 if(current&&(!validObservation(current,scope,day,shift(day,1),now)||current.metric!==m))throw Error('UNAVAILABLE');
 if((current?.revision??null)!==expected)throw Error('PRECONDITION_FAILED');
 if(current&&current.source!=='manual')throw Error('CONFLICT');
 if(current&&current.revision>=Number.MAX_SAFE_INTEGER)throw Error('CONFLICT');
 const instant=new Date(now).toISOString();return {ownerId:scope.ownerId,profileId:scope.profileId,date:day,metric:m,value,revision:(current?.revision??0)+1,source:'manual',observedAt:instant,importedAt:instant};
}
