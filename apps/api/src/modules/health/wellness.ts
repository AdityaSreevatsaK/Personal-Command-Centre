// Wellness records shared by the browser and the server: shapes, limits and the
// rules for combining days. Pure functions: no storage, network or logging.
// The limits are technical bounds, not clinical ranges or advice.
import {date,opaque,validValue} from './domain';
// Blood sugar (fasting, post prandial and random) is in mg/dL, blood pressure in mmHg.
// Technical input limits that catch a slip or another unit; not clinical ranges.
export const VITALS={fbs:{min:10,max:1000},pp:{min:10,max:1000},rbs:{min:10,max:1000},systolic:{min:40,max:300},diastolic:{min:20,max:200}} as const;
export type Vital=keyof typeof VITALS;
export const VITAL_KEYS=Object.freeze(Object.keys(VITALS)) as readonly Vital[];
export type WellnessMetric='weightG'|'steps'|Vital;
export const METRICS:readonly WellnessMetric[]=Object.freeze(['weightG','steps',...VITAL_KEYS]);
// Null means not recorded. A recorded zero stays zero. A reading that was not taken
// has no key at all, so days saved before readings existed are unchanged.
export type WellnessDay=Readonly<{date:string;weightG:number|null;steps:number|null;log?:readonly Sitting[]}>&Readonly<Partial<Record<Vital,number>>>;
export const TAGS=['fasting','after-meal','poor-sleep','medicine','unwell','exercise'] as const;
export type Tag=typeof TAGS[number];
export type Pressure=readonly [systolic:number,diastolic:number];
// One moment of measuring: a time in India, or null when it is not known, any tags, and
// what was read. Blood pressure may be read twice. A day's own fields stay filled beside
// its log, so graphs and imports never need the log. A release that cannot write a log can
// change those fields, so the two may differ and that is not an error.
export type Sitting=Readonly<{at:string|null;tags:readonly Tag[];weightG?:number;fbs?:number;pp?:number;rbs?:number;bp?:readonly Pressure[]}>;
export const MAX_SITTINGS=12;
export const validReading=(metric:WellnessMetric,v:unknown):v is number=>metric==='weightG'||metric==='steps'?validValue(metric,v):typeof v==='number'&&Number.isSafeInteger(v)&&v>=VITALS[metric].min&&v<=VITALS[metric].max;
// Blood pressure is one reading: both numbers or neither, the systolic one higher.
export const validPressure=(systolic:unknown,diastolic:unknown)=>systolic===undefined?diastolic===undefined:typeof systolic==='number'&&typeof diastolic==='number'&&systolic>diastolic;
// Height and targets are per profile and sealed together with its name. Null means not set.
export type BodyTargets=Readonly<{heightMm:number|null;targetWeightG:number|null;targetSteps:number|null}>;
// The person's own good range for random sugar, in mg/dL, both ends included. A profile
// without one has no such key at all, so profiles saved before it are unchanged.
export type SugarRange=Readonly<{low:number;high:number}>;
// The person's own ranges for the other readings, both ends included. Blood pressure needs
// all four numbers. Only the ones that were set have a key.
export type PressureRange=Readonly<{systolic:SugarRange;diastolic:SugarRange}>;
export type OwnRanges=Readonly<{fbs?:SugarRange;pp?:SugarRange;bp?:PressureRange}>;
export type ProfileContent=Readonly<{name:string;rbsRange?:SugarRange;ranges?:OwnRanges}>&BodyTargets;
export type WellnessProfile=Readonly<{id:string;slot:1|2;revision:number}>&ProfileContent;
export type WellnessOverview=Readonly<{state:'unavailable'}>|Readonly<{state:'ready';profiles:readonly WellnessProfile[]}>;
// Days are stored one calendar month to a record, so each month has one revision.
export type WellnessDays=Readonly<{profileId:string;revisions:Readonly<Record<string,number>>;days:readonly WellnessDay[]}>;
export type MedicalKind='health-condition'|'health-medicine';
export type Ailment=Readonly<{name:string;onset:string|null;status:'active'|'resolved';notes:string}>;
export type Medicine=Readonly<{name:string;dosage:string;schedule:string;start:string|null;end:string|null;status:'active'|'stopped';notes:string}>;
export type MedicalData=Ailment|Medicine;
export type MedicalRecord<T extends MedicalData=MedicalData>=Readonly<{id:string;revision:number;data:T}>;
export type WellnessMedical=Readonly<{profileId:string;ailments:readonly MedicalRecord<Ailment>[];medicines:readonly MedicalRecord<Medicine>[]}>;
export type ImportRow=Readonly<{date:string;metric:WellnessMetric;value:number}>;
export type ImportConflict=Readonly<{date:string;metric:WellnessMetric;saved:number;value:number}>;
// Expected is the revision the browser last read, or zero for a new record.
export type WellnessCommand=
 |Readonly<{command:'save-profile';profileId:string|null;slot:1|2;name:string;expected:number}>
 // Without rbsRange or ranges, as from a page opened before they existed, the saved ones stay. Null removes them.
 |Readonly<{command:'save-targets';profileId:string;targets:BodyTargets;rbsRange?:SugarRange|null;ranges?:OwnRanges|null;expected:number}>
 // The log travels beside the day, by the same rule: left out it stays, null removes it.
 |Readonly<{command:'save-day';profileId:string;day:WellnessDay;log?:readonly Sitting[]|null;expected:number}>
 |Readonly<{command:'delete-day';profileId:string;date:string;expected:number}>
 |Readonly<{command:'import-days';profileId:string;rows:readonly ImportRow[]}>
 |Readonly<{command:'save-medical';profileId:string;kind:MedicalKind;id:string|null;data:MedicalData;expected:number}>
 |Readonly<{command:'delete-medical';profileId:string;kind:MedicalKind;id:string;expected:number}>;
export type ImportCounts=Readonly<{added:number;duplicates:number;conflicts:number}>;
export type WellnessReceipt=Readonly<{saved:true;imported?:ImportCounts}>;
export const WELLNESS_PATH='/api/v1/health/wellness';
export const MAX_COMMAND_BYTES=65536,MAX_IMPORT_MONTHS=12,MAX_IMPORT_ROWS=MAX_IMPORT_MONTHS*31*2,MAX_MEDICAL_RECORDS=100,MAX_MONTHS=1200;
// The most bytes of one request. The largest workout plan and the largest workout that the rules
// allow fit, in any script. Everything else is small.
export const commandBytes=(command:unknown)=>command==='save-workout-plan'||command==='raise-workout-plan'||command==='import-workout-plan'||command==='save-workout-session'||command==='complete-workout-session'?400*1024:MAX_COMMAND_BYTES;
export const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
// The optional keys a value has, for the exact shape checks.
const present=(v:unknown,keys:readonly string[]):readonly string[]=>v&&typeof v==='object'?keys.filter(key=>Object.hasOwn(v,key)):[];
const text=(v:unknown,min:number,max:number,lines=false):v is string=>typeof v==='string'&&v.trim()===v&&v.length>=min&&v.length<=max&&!(lines?/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u:/[\u0000-\u001f\u007f-\u009f]/u).test(v);
const expectedRevision=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const optionalDate=(v:unknown):v is string|null=>v===null||date(v);
export const NO_TARGETS:BodyTargets=Object.freeze({heightMm:null,targetWeightG:null,targetSteps:null});
// Technical input limits that catch a wrong unit; not clinical ranges.
export const HEIGHT_MM={min:500,max:3000} as const;
// Random sugar outside these limits has a general label, Low or Slightly high and above,
// for everyone, so a personal range stays inside them.
export const RBS_RANGE={min:70,max:199} as const;
export const monthOf=(day:string)=>day.slice(0,7);
// The day currently in progress in India, which is where the owner's days are counted.
export const wellnessToday=(now:number)=>new Date(now+19800000).toISOString().slice(0,10);
export const validName=(v:unknown):v is string=>text(v,1,60);
export function decodeTargets(v:unknown):BodyTargets|null{
 if(!exact(v,['heightMm','targetWeightG','targetSteps']))return null;
 const {heightMm,targetWeightG,targetSteps}=v;
 if(heightMm!==null&&!(typeof heightMm==='number'&&Number.isSafeInteger(heightMm)&&heightMm>=HEIGHT_MM.min&&heightMm<=HEIGHT_MM.max))return null;
 if(targetWeightG!==null&&!validValue('weightG',targetWeightG)||targetSteps!==null&&!(validValue('steps',targetSteps)&&targetSteps!==0))return null;
 return Object.freeze({heightMm:heightMm as number|null,targetWeightG:targetWeightG as number|null,targetSteps:targetSteps as number|null});
}
export function decodeSugarRange(v:unknown):SugarRange|null{
 if(!exact(v,['low','high']))return null;
 const {low,high}=v,inside=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=RBS_RANGE.min&&x<=RBS_RANGE.max;
 return inside(low)&&inside(high)&&low<high?Object.freeze({low,high}):null;
}
// The same rule for the other readings: a range that is set stays between the general Low
// and Slightly high. Stored ranges are read within the wider technical limits.
export const RANGE_LIMITS={fbs:{min:70,max:125},pp:{min:70,max:199},systolic:{min:90,max:139},diastolic:{min:60,max:89}} as const;
export function decodeOwnRanges(v:unknown,limits:Readonly<Record<keyof typeof RANGE_LIMITS,Readonly<{min:number;max:number}>>>=VITALS):OwnRanges|null{
 const set=present(v,['fbs','pp','bp']);if(!set.length||!exact(v,set))return null;
 const range=(x:unknown,vital:keyof typeof RANGE_LIMITS):SugarRange|null=>exact(x,['low','high'])&&validReading(vital,x.low)&&validReading(vital,x.high)&&x.low<x.high&&x.low>=limits[vital].min&&x.high<=limits[vital].max?Object.freeze({low:x.low,high:x.high}):null;
 const ranges:{fbs?:SugarRange;pp?:SugarRange;bp?:PressureRange}={};
 for(const key of ['fbs','pp'] as const)if(set.includes(key)){const own=range(v[key],key);if(!own)return null;ranges[key]=own;}
 if(set.includes('bp')){
  if(!exact(v.bp,['systolic','diastolic']))return null;
  const systolic=range(v.bp.systolic,'systolic'),diastolic=range(v.bp.diastolic,'diastolic');
  if(!systolic||!diastolic)return null;
  ranges.bp=Object.freeze({systolic,diastolic});
 }
 return Object.freeze(ranges);
}
export const rangeKeys=(v:unknown)=>present(v,['rbsRange','ranges']);
// The decrypted content of a stored profile. Profiles saved before targets hold only
// a name, and a profile without any target or range is still written that way.
export function decodeProfileContent(v:unknown):ProfileContent|null{
 if(exact(v,['name']))return validName(v.name)?{name:v.name,...NO_TARGETS}:null;
 const ranged=rangeKeys(v);
 if(!exact(v,['name','heightMm','targetWeightG','targetSteps',...ranged])||!validName(v.name))return null;
 const targets=decodeTargets({heightMm:v.heightMm,targetWeightG:v.targetWeightG,targetSteps:v.targetSteps});
 if(!targets)return null;
 const rbsRange=decodeSugarRange(v.rbsRange),ranges=decodeOwnRanges(v.ranges);
 if(ranged.includes('rbsRange')&&!rbsRange||ranged.includes('ranges')&&!ranges)return null;
 return {name:v.name,...targets,...(rbsRange?{rbsRange}:{}),...(ranges?{ranges}:{})};
}
export function encodeProfileContent({name,heightMm,targetWeightG,targetSteps,rbsRange,ranges}:ProfileContent){
 if(rbsRange||ranges)return {name,heightMm,targetWeightG,targetSteps,...(rbsRange?{rbsRange}:{}),...(ranges?{ranges}:{})};
 return heightMm===null&&targetWeightG===null&&targetSteps===null?{name}:{name,heightMm,targetWeightG,targetSteps};
}
export function withTargets({rbsRange:savedRbs,ranges:savedRanges,...profile}:ProfileContent,{targets,rbsRange=savedRbs,ranges=savedRanges}:Readonly<{targets:BodyTargets;rbsRange?:SugarRange|null;ranges?:OwnRanges|null}>):ProfileContent{
 return {...profile,...targets,...(rbsRange?{rbsRange}:{}),...(ranges?{ranges}:{})};
}
function decodeSitting(v:unknown):Sitting|null{
 const read=present(v,['weightG','fbs','pp','rbs','bp']);
 if(!read.length||!exact(v,['at','tags',...read])||v.at!==null&&!(typeof v.at==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v.at)))return null;
 if(!Array.isArray(v.tags)||new Set(v.tags).size!==v.tags.length||v.tags.some(tag=>!TAGS.includes(tag)))return null;
 const values:{weightG?:number;fbs?:number;pp?:number;rbs?:number;bp?:readonly Pressure[]}={};
 for(const key of ['weightG','fbs','pp','rbs'] as const)if(read.includes(key)){const value=v[key];if(!validReading(key,value))return null;values[key]=value;}
 if(read.includes('bp')){
  if(!Array.isArray(v.bp)||v.bp.length<1||v.bp.length>2||v.bp.some(pair=>!Array.isArray(pair)||pair.length!==2||!validReading('systolic',pair[0])||!validReading('diastolic',pair[1])||!validPressure(pair[0],pair[1])))return null;
  values.bp=Object.freeze(v.bp.map((pair):Pressure=>Object.freeze([pair[0],pair[1]] as const)));
 }
 return Object.freeze({at:v.at as string|null,tags:Object.freeze([...v.tags]) as readonly Tag[],...values});
}
// In order of time, those without one first, so the newest is always last.
export function decodeLog(v:unknown):readonly Sitting[]|null{
 if(!Array.isArray(v)||v.length<1||v.length>MAX_SITTINGS)return null;
 const log:Sitting[]=[];
 for(const raw of v){const sitting=decodeSitting(raw),last=log.at(-1);if(!sitting||last&&(last.at??'')>(sitting.at??''))return null;log.push(sitting);}
 return Object.freeze(log);
}
export function decodeDay(v:unknown):WellnessDay|null{
 const taken=VITAL_KEYS.filter(key=>present(v,[key]).length),logged=present(v,['log']);
 if(!exact(v,['date','weightG','steps',...taken,...logged])||!date(v.date)||v.weightG===null&&v.steps===null&&taken.length===0)return null;
 if(v.weightG!==null&&!validValue('weightG',v.weightG)||v.steps!==null&&!validValue('steps',v.steps))return null;
 if(taken.some(key=>!validReading(key,v[key]))||!validPressure(v.systolic,v.diastolic))return null;
 const log=logged.length?decodeLog(v.log):undefined;if(log===null)return null;
 return Object.freeze({date:v.date,weightG:v.weightG as number|null,steps:v.steps as number|null,...Object.fromEntries(taken.map(key=>[key,v[key] as number])),...(log?{log}:{})});
}
// The decrypted content of one stored month. An emptied month stays an empty list.
export function decodeMonth(month:string,v:unknown):readonly WellnessDay[]|null{
 if(!exact(v,['days'])||!Array.isArray(v.days)||v.days.length>31)return null;
 const days:WellnessDay[]=[];
 for(const raw of v.days){const day=decodeDay(raw),last=days.at(-1);if(!day||monthOf(day.date)!==month||last&&last.date>=day.date)return null;days.push(day);}
 return Object.freeze(days);
}
const byDate=(a:WellnessDay,b:WellnessDay)=>a.date<b.date?-1:a.date>b.date?1:0;
export const withoutDay=(days:readonly WellnessDay[],day:string)=>days.filter(x=>x.date!==day);
// Replaces a day's own fields. Without a log the one it already has stays; null removes it.
export function withDay(days:readonly WellnessDay[],day:WellnessDay,log:readonly Sitting[]|null|undefined=days.find(x=>x.date===day.date)?.log):readonly WellnessDay[]{
 return [...withoutDay(days,day.date),{...day,...(log?{log}:{})}].sort(byDate);
}
export function decodeImportRow(v:unknown):ImportRow|null{
 if(!exact(v,['date','metric','value'])||!date(v.date))return null;
 const metric=METRICS.find(x=>x===v.metric);
 return metric&&validReading(metric,v.value)?Object.freeze({date:v.date,metric,value:v.value}):null;
}
// Fills only what is not recorded. A saved value is never replaced or added to.
export function planImport(days:readonly WellnessDay[],rows:readonly ImportRow[]){
 const found=new Map(days.map(day=>[day.date,day])),add:ImportRow[]=[],conflicts:ImportConflict[]=[];let duplicates=0;
 for(const row of rows){
  const day=found.get(row.date)??{date:row.date,weightG:null,steps:null},saved=day[row.metric]??null;
  if(saved===row.value)duplicates++;
  else if(saved!==null)conflicts.push(Object.freeze({...row,saved}));
  else{found.set(row.date,Object.freeze({...day,[row.metric]:row.value}));add.push(row);}
 }
 return Object.freeze({days:Object.freeze([...found.values()].sort(byDate)),add:Object.freeze(add),duplicates,conflicts:Object.freeze(conflicts)});
}
export function decodeMedical(kind:MedicalKind,v:unknown):MedicalData|null{
 if(kind==='health-condition')return exact(v,['name','onset','status','notes'])&&text(v.name,1,120)&&optionalDate(v.onset)&&(v.status==='active'||v.status==='resolved')&&text(v.notes,0,1200,true)?Object.freeze({name:v.name,onset:v.onset,status:v.status,notes:v.notes}):null;
 if(kind!=='health-medicine'||!exact(v,['name','dosage','schedule','start','end','status','notes'])||!text(v.name,1,120)||!text(v.dosage,0,120)||!text(v.schedule,0,120)||!optionalDate(v.start)||!optionalDate(v.end)||v.start!==null&&v.end!==null&&v.start>v.end||v.status!=='active'&&v.status!=='stopped'||!text(v.notes,0,1200,true))return null;
 return Object.freeze({name:v.name,dosage:v.dosage,schedule:v.schedule,start:v.start,end:v.end,status:v.status,notes:v.notes});
}
const medicalKind=(v:unknown):v is MedicalKind=>v==='health-condition'||v==='health-medicine';
export function decodeCommand(v:unknown,today:string):WellnessCommand|null{
 if(!v||typeof v!=='object'||Array.isArray(v))return null;
 const command=(v as Record<string,unknown>).command;
 if(command==='save-profile')return exact(v,['command','profileId','slot','name','expected'])&&(v.slot===1||v.slot===2)&&validName(v.name)&&expectedRevision(v.expected)&&(v.profileId===null?v.expected===0:opaque(v.profileId)&&v.expected>0)?{command,profileId:v.profileId as string|null,slot:v.slot,name:v.name,expected:v.expected}:null;
 if(command==='save-targets'){
  const ranged=rangeKeys(v);
  if(!exact(v,['command','profileId','targets','expected',...ranged])||!opaque(v.profileId)||!expectedRevision(v.expected)||v.expected===0)return null;
  const targets=decodeTargets(v.targets),rbsRange=decodeSugarRange(v.rbsRange),ranges=decodeOwnRanges(v.ranges,RANGE_LIMITS);
  if(!targets||ranged.includes('rbsRange')&&v.rbsRange!==null&&!rbsRange||ranged.includes('ranges')&&v.ranges!==null&&!ranges)return null;
  return {command,profileId:v.profileId,targets,...(ranged.includes('rbsRange')?{rbsRange}:{}),...(ranged.includes('ranges')?{ranges}:{}),expected:v.expected};
 }
 if(command==='save-day'){
  const logged=present(v,['log']);
  if(!exact(v,['command','profileId','day','expected',...logged])||!opaque(v.profileId)||!expectedRevision(v.expected))return null;
  const day=decodeDay(v.day),log=decodeLog(v.log);
  if(!day||day.log||day.date>today||logged.length&&v.log!==null&&!log)return null;
  return {command,profileId:v.profileId,day,...(logged.length?{log}:{}),expected:v.expected};
 }
 if(command==='delete-day')return exact(v,['command','profileId','date','expected'])&&opaque(v.profileId)&&date(v.date)&&expectedRevision(v.expected)&&v.expected>0?{command,profileId:v.profileId,date:v.date,expected:v.expected}:null;
 if(command==='import-days'){
  if(!exact(v,['command','profileId','rows'])||!opaque(v.profileId)||!Array.isArray(v.rows)||v.rows.length<1||v.rows.length>MAX_IMPORT_ROWS)return null;
  const rows:ImportRow[]=[],seen=new Set<string>(),months=new Set<string>();
  for(const raw of v.rows){const row=decodeImportRow(raw);if(!row||row.date>today||seen.has(row.date+row.metric))return null;seen.add(row.date+row.metric);months.add(monthOf(row.date));rows.push(row);}
  // Half a blood pressure would leave a day that can no longer be read.
  const pressure=(day:string,metric:'systolic'|'diastolic')=>rows.find(row=>row.date===day&&row.metric===metric)?.value;
  if(rows.some(row=>(row.metric==='systolic'||row.metric==='diastolic')&&!validPressure(pressure(row.date,'systolic'),pressure(row.date,'diastolic'))))return null;
  return months.size<=MAX_IMPORT_MONTHS?{command,profileId:v.profileId,rows}:null;
 }
 if(command==='save-medical'){
  if(!exact(v,['command','profileId','kind','id','data','expected'])||!opaque(v.profileId)||!medicalKind(v.kind)||!expectedRevision(v.expected)||(v.id===null?v.expected!==0:!opaque(v.id)||v.expected===0))return null;
  const data=decodeMedical(v.kind,v.data);return data?{command,profileId:v.profileId,kind:v.kind,id:v.id as string|null,data,expected:v.expected}:null;
 }
 if(command==='delete-medical')return exact(v,['command','profileId','kind','id','expected'])&&opaque(v.profileId)&&medicalKind(v.kind)&&opaque(v.id)&&expectedRevision(v.expected)&&v.expected>0?{command,profileId:v.profileId,kind:v.kind,id:v.id,expected:v.expected}:null;
 return null;
}
