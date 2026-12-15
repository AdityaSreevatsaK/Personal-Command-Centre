import type {ApiResult} from '../../../../../packages/shared-core/contracts';
import type {Metric,Value,Summary} from '../../../../api/src/modules/health/domain';
import type {Receipt} from '../../../../api/src/modules/health/service';
export type HealthCommand=Readonly<{profileId:string;day:string;metric:Metric;value:Value;expected:number|null}>;
export type HealthWriteStatus='ready'|'held'|'unavailable';
/** Trusted authenticated owner-wide admission port supplied by S01. No per-profile
 * local lock may substitute for durable admission. submit owns the immutable command,
 * key/fingerprint, single-use execution and exact terminal receipt. status checks
 * current owner admission even after reload/rebind; reconcile verifies exact committed
 * or authoritative no-effect and fresh admission. A GET or missing receipt is not proof.
 * No automatic replay. No port means read-only. */
export interface HealthWriteAdmission {
 status():Promise<HealthWriteStatus>;
 submit(command:HealthCommand):Promise<Receipt>;
 reconcile():Promise<HealthWriteStatus>;
}
export interface HealthClient {
 read(profileId:string,days:7|30,signal:AbortSignal):Promise<Summary>;
 record(profileId:string,day:string,metric:Metric,value:Value,expected:number|null):Promise<Receipt>;
 writeStatus():Promise<HealthWriteStatus>;
 reconcileWrite():Promise<HealthWriteStatus>;
}
const path=(id:string)=>{if(!id||id.length>128||/[^A-Za-z0-9_-]/.test(id))throw Error('INVALID_INPUT');return '/api/v1/health/'+id};
export function createHealthClient(admission:HealthWriteAdmission|null,transport:typeof fetch=fetch):HealthClient{
 let held=false,busy=false,checkVersion=0;
 const checked=(s:HealthWriteStatus):HealthWriteStatus=>s==='ready'||s==='held'?s:'unavailable';
 async function status(reconcile:boolean):Promise<HealthWriteStatus>{
  if(!admission)return 'unavailable';if(busy||(!reconcile&&held))return 'held';
  const version=++checkVersion;try{const s=checked(await (reconcile?admission.reconcile():admission.status()));if(version!==checkVersion||busy)return 'held';if(reconcile)held=s!=='ready';return held?'held':s}catch{return held?'held':'unavailable'}
 }
 return {async read(id,days,signal){const r=await transport(path(id)+'/summary?days='+days,{method:'GET',signal,credentials:'same-origin',cache:'no-store',redirect:'error'});const b=await r.json() as ApiResult<Summary>;if(!r.ok||!b.ok||b.data.profileId!==id||b.data.window.days!==days)throw Error('UNAVAILABLE');return b.data;},
 writeStatus:()=>status(false),reconcileWrite:()=>status(true),
 async record(id,day,metric,value,expected){path(id);if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!['steps','distanceMm','weightG','waterMl','supplement'].includes(metric)||(expected!==null&&(!Number.isSafeInteger(expected)||expected<1)))throw Error('INVALID_INPUT');
 if(!admission||busy||held)throw Error('WRITE_HELD');busy=true;++checkVersion;
 try{if(checked(await admission.status())!=='ready')throw Error('WRITE_HELD');held=true;
 const r=await admission.submit(Object.freeze({profileId:id,day,metric,value,expected}));
 if(r.profileId!==id||r.date!==day||r.metric!==metric||r.revision!==(expected??0)+1)throw Error('UNAVAILABLE');
 // Exact committed receipt is necessary but fresh owner-wide admission is also required.
 try{held=checked(await admission.status())!=='ready'}catch{held=true}return r;
 }catch{held=true;throw Error('WRITE_HELD')}finally{busy=false}}
 };
}
