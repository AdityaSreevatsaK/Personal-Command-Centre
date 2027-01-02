// The owner's own list of other computers: read it, create a one-time link, cancel access,
// take an ended computer off the list.
// The dispatcher has already checked the session, the origin and, for a change, the CSRF value.
import {HTTP_STATUS,type ErrorCode} from '../../../../packages/shared-core/contracts';
import {ACCESS_CANCEL_PATH,ACCESS_DISMISS_PATH,ACCESS_PATH,computerId,type AccessLink,type AccessReply} from '../../../../packages/shared-core/computer-access';
import {isRememberedSession,type RememberedBrowsers} from '../auth/remembered-browsers';
import {JOIN_PATH} from './remembered-http';
import type {ModuleHandler} from './application';
const BODY_BYTES=512;
const fail=(code:ErrorCode,id:string)=>Response.json({ok:false,error:{code,correlationId:id}},{status:HTTP_STATUS[code]});
const ok=(data:AccessReply|AccessLink|Readonly<{cancelled:true}>|Readonly<{dismissed:true}>)=>Response.json({ok:true,data});
// Exactly one named field, or null.
async function field(request:Request,name:string):Promise<unknown>{
 if(request.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!request.body)return null;
 const reader=request.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>BODY_BYTES){await reader.cancel();return null;}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
 try{const body:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));return body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===1&&Object.hasOwn(body,name)?(body as Record<string,unknown>)[name]:null;}catch{return null;}
}
export function createAccessRoute(browsers:RememberedBrowsers,origin:string):ModuleHandler{
 return async(request,context,id)=>{
  const {sessionId}=context.principal;
  // A remembered computer may use the whole app but never decide who else may.
  if(isRememberedSession(sessionId))return fail('FORBIDDEN',id);
  try{
   const path=new URL(request.url).pathname;
   if(path===ACCESS_PATH){
    if(!await browsers.ready())return ok({available:false});
    const [recent,computers]=await Promise.all([browsers.recent(sessionId),browsers.list()]);
    return ok({available:true,recent,computers});
   }
   if(path===ACCESS_CANCEL_PATH){
    const target=await field(request,'id');if(!computerId(target))return fail('INVALID_INPUT',id);
    return await browsers.cancel(target,'owner')?ok({cancelled:true}):fail('NOT_FOUND',id);
   }
   if(path===ACCESS_DISMISS_PATH){
    const target=await field(request,'id');if(!computerId(target))return fail('INVALID_INPUT',id);
    // It can still be used, so it stays on the list.
    return await browsers.dismiss(target)?ok({dismissed:true}):fail('CONFLICT',id);
   }
   const name=await field(request,'name'),made=await browsers.create(name,sessionId,context.authorityEpoch);
   if(made.state==='created')return ok({link:origin+JOIN_PATH+'?k='+made.token,expiresAtMs:made.expiresAtMs});
   return fail(made.state==='stale'?'STEP_UP_REQUIRED':made.state==='full'?'CONFLICT':'INVALID_INPUT',id);
  }catch{return fail('UNAVAILABLE',id);}
 };
}
