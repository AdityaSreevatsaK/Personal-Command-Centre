import type {ModuleHandler} from '../../core/application';
import {GITHUB_GROUP_IDS,GITHUB_ITEM_LIMIT,GITHUB_LOGIN,GITHUB_TITLE_LIMIT,githubLink,type GitHubFailure,type GitHubGroup,type GitHubGroupId,type GitHubItem} from '../../../../../packages/shared-core/github-attention';
// Unauthenticated search allows ten requests a minute per address, and Worker
// addresses are shared, so one refresh is three requests at most every five minutes.
const FRESH=5*60000,KEEP=60*60000,RETRY=60000,LONGEST_PAUSE=15*60000,TIMEOUT=8000,MAX_BYTES=2*1024*1024;
const QUERIES:Readonly<Record<GitHubGroupId,string>>={
 authored:'is:open is:pr archived:false author:'+GITHUB_LOGIN,
 review:'is:open is:pr archived:false review-requested:'+GITHUB_LOGIN,
 assigned:'is:open archived:false assignee:'+GITHUB_LOGIN
};
type Listing=Readonly<{total:number;incomplete:boolean;items:readonly GitHubItem[]}>;
type Failed=Readonly<{failure:GitHubFailure;pause:number}>;
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
// Titles are written by anyone: no control or text-direction characters.
const plain=(value:string)=>value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g,' ').trim().slice(0,GITHUB_TITLE_LIMIT)||'(no title)';
function readItem(x:unknown):GitHubItem|null{
 if(!record(x))return null;
 const link=githubLink(x.html_url),{title,created_at:createdAt,draft}=x;
 if(!link||x.number!==link.number||typeof title!=='string'||typeof createdAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(createdAt)||!Number.isFinite(Date.parse(createdAt)))return null;
 return {repo:link.repo,number:link.number,kind:link.kind,title:plain(title),url:link.url,createdAt,draft:draft===true};
}
// One unexpected row refuses the whole answer: a partly read list could look complete.
export function readSearch(x:unknown):Listing|null{
 if(!record(x)||typeof x.total_count!=='number'||!Number.isSafeInteger(x.total_count)||x.total_count<0||typeof x.incomplete_results!=='boolean'||!Array.isArray(x.items)||x.items.length>GITHUB_ITEM_LIMIT)return null;
 const items:GitHubItem[]=[];
 for(const row of x.items){const item=readItem(row);if(!item)return null;items.push(item);}
 return {total:x.total_count,incomplete:x.incomplete_results,items};
}
// GitHub says when to come back. The wait is bounded either way.
function pauseFor(headers:Headers,now:number):number{
 const after=Number(headers.get('Retry-After')),reset=Number(headers.get('X-RateLimit-Reset'));
 const wait=after>0?after*1000:reset>0?reset*1000-now:RETRY;
 return Math.min(LONGEST_PAUSE,Math.max(RETRY,wait));
}
async function search(query:string,transport:typeof fetch,signal:AbortSignal,now:number):Promise<Listing|Failed>{
 const unavailable:Failed={failure:'unavailable',pause:RETRY};
 try{
  const url='https://api.github.com/search/issues?sort=updated&order=desc&per_page='+GITHUB_ITEM_LIMIT+'&q='+encodeURIComponent(query);
  // No Authorization header, so only public data can come back.
  const response=await transport(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{Accept:'application/vnd.github+json','User-Agent':'taiyou-home','X-GitHub-Api-Version':'2022-11-28'},signal});
  const limited=response.status===429||response.status===403&&(response.headers.get('X-RateLimit-Remaining')==='0'||response.headers.has('Retry-After'));
  if(response.status!==200||response.redirected||!response.body||response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json'){void response.body?.cancel().catch(()=>{});return limited?{failure:'rate_limited',pause:pauseFor(response.headers,now)}:unavailable;}
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8'),parts:string[]=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES||signal.aborted)return unavailable;parts.push(decoder.decode(value,{stream:true}));}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return readSearch(JSON.parse(parts.join('')+decoder.decode()))??unavailable;
 }catch{return unavailable;}
}
type Slot={listing:Listing|null;at:number;failure:GitHubFailure|null;until:number};
// Kept in one Worker isolate's memory only. A failed refresh returns the earlier
// list, marked with the failure and its time, for up to an hour.
export function createGitHubRead(transport:typeof fetch,clock:()=>number):ModuleHandler{
 const slots=new Map<GitHubGroupId,Slot>();let limitedUntil=0;
 return async request=>{
  const deadline=AbortSignal.timeout(TIMEOUT),signal=AbortSignal.any([request.signal,deadline]),groups:GitHubGroup[]=[];
  for(const id of GITHUB_GROUP_IDS){
   const now=clock();let slot=slots.get(id)??{listing:null,at:0,failure:null,until:0};
   if(now>=slot.until){
    const result=now<limitedUntil?{failure:'rate_limited' as const,pause:limitedUntil-now}:await search(QUERIES[id],transport,signal,now);
    if(!('failure' in result))slot={listing:result,at:now,failure:null,until:now+FRESH};
    else{
     if(result.failure==='rate_limited')limitedUntil=now+result.pause;
     slot={...slot,failure:result.failure,until:now+result.pause};
    }
    // A visitor who leaves mid-read is not evidence that GitHub is failing.
    if(!request.signal.aborted)slots.set(id,slot);
   }
   const kept=slot.listing&&clock()-slot.at<=KEEP?slot.listing:null;
   groups.push({id,observedAt:kept?new Date(slot.at).toISOString():null,failure:slot.failure??(kept?null:'unavailable'),total:kept?.total??0,incomplete:kept?.incomplete??false,items:kept?.items??[]});
  }
  return Response.json({ok:true,data:{groups}});
 };
}
