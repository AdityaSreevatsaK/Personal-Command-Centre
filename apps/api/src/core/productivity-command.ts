// Inactive mutation bridge. A trusted resolver supplies the verified binding; never accept
// identity or epochs from request JSON. This decoder and planner are bound to the same command.
import {parseIfMatch, type ErrorCode} from '../../../../packages/shared-core/contracts';
import {authorize} from '../auth/context';
import {create, mutate, newChecklist, type Item, type Occurrence, type Plan, type Result} from '../modules/productivity/domain';
import type {CommitInput} from '../modules/productivity/handler';
import {emptyBody} from './empty-body';
import type {ArmEvidence, RequestBinding} from './productivity-transaction';
import {MAX_STORED_BYTES} from './task-content';
export type DecodedMutation = Readonly<{
  input:CommitInput; arm:ArmEvidence|null;
  plan:(source:Item|null, occurrence:Occurrence|null, allocatedId:string)=>Result<Plan>;
}>;
const fail=(code:ErrorCode):Result<never>=>({ok:false,code});
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
// A new item may bring its checklist, so it may be as long as a stored item. Other commands stay short.
async function commandBody(request:Request):Promise<Record<string,unknown>> {
  if(request.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json')throw Error('type');
  const creates=request.method==='POST',limit=creates?MAX_STORED_BYTES:4096,reader=request.body?.getReader();if(!reader)throw Error('body');const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw Error('size')}chunks.push(value)}}finally{reader.releaseLock()}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
  const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('shape');
  const {milestones,...cmd}=value as Record<string,unknown>,checklist=milestones===undefined?[]:creates?newChecklist(milestones):null;
  // No numeric command fields; reject overflow before canonicalisation can turn it into null.
  if(!checklist||Object.keys(cmd).length>8||Object.values(cmd).some(v=>v!==null&&!['string','boolean'].includes(typeof v)))throw Error('shape');
  return milestones===undefined?cmd:{...cmd,milestones:checklist};
}
async function commandDigest(command:Readonly<Record<string,unknown>>,expected:number|null):Promise<string>{
  const canonical=JSON.stringify([expected,Object.keys(command).sort().map(k=>[k,command[k]])]);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical))),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function decodeProductivityMutation(binding:RequestBinding, request:Request):Promise<Result<DecodedMutation>> {
  try{
    const p=binding.principal,now=binding.requestNowMs;
    const auth=authorize(p,{kind:'owner'},{ownerId:p.ownerId},now);if(auth!=='allow')return fail(auth);
    if(p.kind!=='owner'||!opaque(p.ownerId)||!opaque(p.sessionId)||!opaque(binding.recipientScope))return fail('FORBIDDEN');
    const url=new URL(request.url),match=/^\/api\/v1\/(tasks|goals)(?:\/([A-Za-z0-9_-]{1,128}))?$/.exec(url.pathname);
    if(!match)return fail('NOT_FOUND');if(url.search)return fail('INVALID_INPUT');
    const kind=match[1]==='tasks'?'task':'goal',id=match[2]??null;
    if(!(id?['PATCH','DELETE']:['POST']).includes(request.method))return fail('INVALID_INPUT');
    if(request.headers.get('Origin')!==url.origin||!p.csrf||request.headers.get('X-CSRF-Token')!==p.csrf)return fail('FORBIDDEN');
    let expected:number|null=null;if(id){const rev=parseIfMatch(request.headers.get('If-Match'));if(!rev.ok)return fail(rev.code);expected=rev.revision;}
    const key=request.headers.get('Idempotency-Key');if(!opaque(key))return fail('INVALID_INPUT');
    let body:Record<string,unknown>;
    if(request.method==='DELETE'){if(!await emptyBody(request))return fail('INVALID_INPUT');body={op:'delete'};}
    else{try{body=await commandBody(request)}catch{return fail('INVALID_INPUT');}}
    if(id===null){if(Object.hasOwn(body,'kind'))return fail('INVALID_INPUT');body={...body,kind};}
    const command=Object.freeze({...body}),operation=request.method+':'+kind+':'+(id??'collection');
    const input:CommitInput=Object.freeze({ownerScope:p.ownerId,kind,id,operation,key,digest:await commandDigest(command,expected),expectedRevision:expected});
    const isArm=request.method==='PATCH'&&id!==null&&expected!==null&&command.op==='arm';
    if(isArm&&(Object.keys(command).length!==2||typeof command.confirmDuplicateRisk!=='boolean'))return fail('INVALID_INPUT');
    const arm:ArmEvidence|null=isArm&&expected!==null&&typeof command.confirmDuplicateRisk==='boolean'?Object.freeze({ownerScope:p.ownerId,recipientScope:binding.recipientScope,sessionId:p.sessionId,operation,key,digest:input.digest,expectedRevision:expected,confirmDuplicateRisk:command.confirmDuplicateRisk}):null;
    const ctx=Object.freeze({ownerScope:p.ownerId,recipientScope:binding.recipientScope,now:new Date(now).toISOString()});
    const plan:DecodedMutation['plan']=(source,occurrence,allocatedId)=>{
      if(id!==null){if(!source||source.id!==id||source.kind!==kind||source.ownerScope!==ctx.ownerScope)return fail('NOT_FOUND');return mutate(ctx,source,expected,command,occurrence);}
      if(source||occurrence)return fail('CONFLICT');return create(ctx,allocatedId,command);
    };
    return {ok:true,data:Object.freeze({input,arm,plan})};
  }catch{return fail('UNAVAILABLE');}
}
