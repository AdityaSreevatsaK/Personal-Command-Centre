// Device-only canonical wire validation. Never grants authority or writes storage.
export type Metric='steps'|'distanceMm';
export type Day=Readonly<{localDate:string;startUtcMs:number;endUtcMs:number;value:number|null}>;
export type ActivityBatch=Readonly<{version:1;profileId:string;deviceId:string;authorityEpoch:number;metric:Metric;zone:string;firstDay:string;lastDay:string;batchId:string;sequence:number;expectedPriorRevision:number;days:readonly Day[]}>;
// Derived exclusively from verified enrolled device, consent and current independent authority.
export type ActivityScope=Readonly<Pick<ActivityBatch,'profileId'|'deviceId'|'authorityEpoch'|'metric'|'zone'|'firstDay'|'lastDay'>>;
// Trusted policy/time-zone resolver, independent of the request. Must compute exact
// start-of-day boundaries using the approved zone database, including DST/skipped dates.
export type ResolveDay=(zone:string,day:string)=>Readonly<{startUtcMs:number;endUtcMs:number}>|null;
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const int=(x:unknown,min=0,max=Number.MAX_SAFE_INTEGER):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const date=(x:unknown):x is string=>typeof x==='string'&&x.length===10&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&x>='1900-01-01'&&Number.isFinite(Date.parse(x+'T00:00:00.000Z'))&&new Date(x+'T00:00:00.000Z').toISOString().slice(0,10)===x;
const fields=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const rootKeys=['version','profileId','deviceId','authorityEpoch','metric','zone','firstDay','lastDay','batchId','sequence','expectedPriorRevision','days'];
const dayKeys=['localDate','startUtcMs','endUtcMs','value'];
const zoneOk=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_+./-]/.test(x);
const enc=new TextEncoder();
export async function decodeActivityWire(bytes:Uint8Array,digest:unknown,scope:ActivityScope,resolveDay:ResolveDay):Promise<ActivityBatch|null>{
 try{
  if(bytes.byteLength<1||bytes.byteLength>65536||typeof digest!=='string'||digest.length!==64||/[^a-f0-9]/.test(digest))return null;
  const captured=bytes.slice(),s=structuredClone(scope),raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(captured),x:unknown=JSON.parse(raw);
  if(!fields(x,rootKeys)||x.version!==1||!opaque(x.profileId)||!opaque(x.deviceId)||!opaque(x.batchId)||!int(x.authorityEpoch,1)||!int(x.sequence,1)||!int(x.expectedPriorRevision)||!(x.metric==='steps'||x.metric==='distanceMm')||!zoneOk(x.zone)||!date(x.firstDay)||!date(x.lastDay)||x.firstDay>x.lastDay||Date.parse(x.lastDay)-Date.parse(x.firstDay)>=30*86400000||!Array.isArray(x.days)||x.days.length<1||x.days.length>30)return null;
  if(x.profileId!==s.profileId||x.deviceId!==s.deviceId||x.authorityEpoch!==s.authorityEpoch||x.metric!==s.metric||x.zone!==s.zone||x.firstDay!==s.firstDay||x.lastDay!==s.lastDay)return null;
  const days:Day[]=[];let previous='';
  for(const d of x.days){
   if(!fields(d,dayKeys)||!date(d.localDate)||d.localDate< x.firstDay||d.localDate>x.lastDay||d.localDate<=previous||!int(d.startUtcMs,-Number.MAX_SAFE_INTEGER)||!int(d.endUtcMs,-Number.MAX_SAFE_INTEGER)||d.startUtcMs>=d.endUtcMs||!(d.value===null||int(d.value,0,x.metric==='steps'?1000000:1000000000)))return null;
   const expected=resolveDay(s.zone,d.localDate);if(!expected||expected.startUtcMs!==d.startUtcMs||expected.endUtcMs!==d.endUtcMs)return null;
   previous=d.localDate;days.push(Object.freeze({localDate:d.localDate,startUtcMs:d.startUtcMs,endUtcMs:d.endUtcMs,value:d.value}));
  }
  const canonical:ActivityBatch=Object.freeze({version:1,profileId:x.profileId,deviceId:x.deviceId,authorityEpoch:x.authorityEpoch,metric:x.metric,zone:x.zone,firstDay:x.firstDay,lastDay:x.lastDay,batchId:x.batchId,sequence:x.sequence,expectedPriorRevision:x.expectedPriorRevision,days:Object.freeze(days)});
  // Reject duplicates, extra fields, whitespace, alternate integer spellings and BOM.
  const canonicalText=JSON.stringify(canonical);if(canonicalText!==raw||enc.encode(canonicalText).byteLength!==captured.byteLength)return null;
  const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',captured)),b=>b.toString(16).padStart(2,'0')).join('');
  return actual===digest?canonical:null;
 }catch{return null;}
}
