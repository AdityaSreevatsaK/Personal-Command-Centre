import type {ModuleHandler} from '../../core/application';
import {CALENDAR_DAYS,type CalendarData} from '../../../../../packages/shared-core/calendar';
import {readCalendarFeed} from './ics';
const TIMEOUT=5000,MAX_BYTES=2*1024*1024,FRESH=2*60000,DAY=86400000,IST=330*60000;
// Only Google's own secret iCal address. The whole address is a credential, so
// it is never logged, returned or put in an error.
const ADDRESS=/^https:\/\/calendar\.google\.com\/calendar\/ical\/[A-Za-z0-9._%+-]{1,256}\/private-[a-f0-9]{16,64}\/basic\.ics$/;
export function calendarAddress(raw:unknown):string|null{
 if(typeof raw!=='string'||raw.length>512||!ADDRESS.test(raw))return null;
 // Refuses anything a URL parser would rewrite, such as encoded dot segments.
 try{const url=new URL(raw);return url.href===raw&&url.hostname==='calendar.google.com'?raw:null;}catch{return null;}
}
type Failure='CALENDAR_SETTING'|'CALENDAR_FETCH'|'CALENDAR_CONTENT';
async function download(address:string,transport:typeof fetch,signal:AbortSignal):Promise<Readonly<{source:string}>|Failure>{
 try{
  // No redirect is followed, so the request cannot be sent anywhere else.
  const response=await transport(address,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{Accept:'text/calendar'},signal});
  if(response.status!==200||response.redirected||response.url!==address||!response.body||response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='text/calendar'){void response.body?.cancel().catch(()=>{});return 'CALENDAR_FETCH';}
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8'),parts:string[]=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES)return 'CALENDAR_CONTENT';if(signal.aborted)return 'CALENDAR_FETCH';parts.push(decoder.decode(value,{stream:true}));}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return {source:parts.join('')+decoder.decode()};
 }catch{return 'CALENDAR_FETCH';}
}
// Kept for two minutes in one Worker isolate's memory: never in D1 or a shared
// cache. After that a failed fetch is an error, not a quietly old list.
export function createCalendarRead(transport:typeof fetch,clock:()=>number):(setting:unknown)=>ModuleHandler{
 let saved:Readonly<{key:string;day:number;at:number;data:CalendarData}>|null=null;
 return setting=>async(request,_context,id)=>{
  const fail=(reason:Failure)=>Response.json({ok:false,error:{code:'UNAVAILABLE',correlationId:id}},{status:503,headers:{'X-PCC-Reason':reason}});
  if(setting===undefined||setting==='')return Response.json({ok:true,data:{connected:false}});
  const address=calendarAddress(setting);if(!address)return fail('CALENDAR_SETTING');
  const now=clock(),day=Math.floor((now+IST)/DAY);
  if(saved&&saved.key===address&&saved.day===day&&now>=saved.at&&now-saved.at<FRESH)return Response.json({ok:true,data:saved.data});
  const file=await download(address,transport,AbortSignal.any([request.signal,AbortSignal.timeout(TIMEOUT)]));
  if(typeof file==='string')return fail(file);
  try{
   const data:CalendarData={connected:true,observedAt:new Date(now).toISOString(),...readCalendarFeed(file.source,day,CALENDAR_DAYS)};
   saved={key:address,day,at:now,data};return Response.json({ok:true,data});
  }catch{return fail('CALENDAR_CONTENT');}
 };
}
