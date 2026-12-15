import {isUtcInstant,revisionHeader,type ErrorCode} from '../../../../packages/shared-core/contracts';
import {FEATURE_IDS,object,preferences,summary,type FeatureId,type ApplicationHome,type ApplicationSession,type Preferences} from '../../../api/src/core/application-contract';
export class ApplicationError extends Error{constructor(readonly code:ErrorCode|'REQUEST_FAILED'){super(code);}}
const errorCodes=['INVALID_INPUT','UNAUTHENTICATED','FORBIDDEN','NOT_FOUND','STEP_UP_REQUIRED','CONFLICT','PRECONDITION_FAILED','PRECONDITION_REQUIRED','RATE_LIMITED','UNAVAILABLE','INTERNAL'] as const;
const capability=(v:unknown):v is FeatureId=>FEATURE_IDS.some(x=>x===v);
export function createApplicationClient(transport:typeof fetch=fetch){
 async function call(path:string,init:RequestInit):Promise<unknown>{
  if(/[\r\n]/.test(path)||!/^\/api\/v1\/[a-z]+(?:\/[A-Za-z0-9_-]{1,128}){0,4}(?:\?[^#\r\n]{1,2047})?$/.test(path))throw new ApplicationError('INVALID_INPUT');
  let r:Response;try{r=await transport(path,{...init,credentials:'same-origin',redirect:'error',cache:'no-store'});}catch{throw new ApplicationError('REQUEST_FAILED');}
  const reader=r.body?.getReader();if(!reader)throw new ApplicationError('REQUEST_FAILED');const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;if(size>262144){await reader.cancel();throw new ApplicationError('REQUEST_FAILED');}chunks.push(x.value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
  let v:unknown;try{v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApplicationError('REQUEST_FAILED');}
  if(r.ok&&object(v)&&v.ok===true&&Object.hasOwn(v,'data'))return v.data;
  if(!r.ok&&object(v)&&v.ok===false&&object(v.error)){const code=v.error.code;if(errorCodes.some(c=>c===code))throw new ApplicationError(code as ErrorCode);}
  throw new ApplicationError('REQUEST_FAILED');
 }
 return Object.freeze({
  async session(signal?:AbortSignal):Promise<ApplicationSession>{const v=await call('/api/v1/me',{method:'GET',...(signal?{signal}:{})});if(!object(v)||!Array.isArray(v.capabilities)||!v.capabilities.every(capability)||new Set(v.capabilities).size!==v.capabilities.length||typeof v.csrf!=='string'||v.csrf.length<32||v.csrf.length>128||/[^A-Za-z0-9_-]/.test(v.csrf)||typeof v.expiresAtMs!=='number'||!Number.isSafeInteger(v.expiresAtMs)||v.expiresAtMs<=Date.now())throw new ApplicationError('REQUEST_FAILED');return {capabilities:v.capabilities,csrf:v.csrf,expiresAtMs:v.expiresAtMs};},
  async home(signal?:AbortSignal):Promise<ApplicationHome>{const v=await call('/api/v1/home',{method:'GET',...(signal?{signal}:{})});if(!object(v)||!isUtcInstant(v.generatedAt)||!Array.isArray(v.features)||v.features.length!==FEATURE_IDS.length)throw new ApplicationError('REQUEST_FAILED');const p=preferences(v.preferences);if(!p)throw new ApplicationError('REQUEST_FAILED');const now=Date.parse(v.generatedAt),entries=FEATURE_IDS.map(id=>{const matches=(v.features as unknown[]).filter(x=>object(x)&&x.id===id),f=matches[0];if(matches.length!==1||!object(f)||typeof f.enabled!=='boolean')throw new ApplicationError('REQUEST_FAILED');return {id,enabled:f.enabled,summary:f.enabled?summary(f.summary,now):summary(null,now)};});return {preferences:p,generatedAt:v.generatedAt,features:entries};},
  async updatePreferences(current:Preferences,values:Omit<Preferences,'revision'>,csrf:string):Promise<Preferences>{if(!csrf||!preferences({...values,revision:current.revision}))throw new ApplicationError('INVALID_INPUT');const v=preferences(await call('/api/v1/preferences',{method:'PATCH',headers:{'Content-Type':'application/json','If-Match':revisionHeader(current.revision),'X-CSRF-Token':csrf},body:JSON.stringify(values)}));if(!v)throw new ApplicationError('REQUEST_FAILED');return v;},
  // Module-owned decoders validate data. Never automatically retry or invent success.
  async read<T>(path:string,decode:(v:unknown)=>T,signal?:AbortSignal):Promise<T>{return decode(await call(path,{method:'GET',...(signal?{signal}:{})}));}
 });
}
