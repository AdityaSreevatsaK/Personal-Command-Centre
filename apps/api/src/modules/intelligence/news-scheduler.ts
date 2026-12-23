// The only route that works without a session. It accepts one method, one exact
// URL, one secret and no input, and can do nothing but refresh public headlines.
import {emptyBody} from '../../core/empty-body';
import {refreshScheduledNews,type PublicNewsCachePort} from './public-news-cache';
export const NEWS_SCHEDULE_PATH='/api/v1/scheduler/news';
export const newsSchedulerToken=(raw:unknown):string|null=>typeof raw==='string'&&/^[a-f0-9]{64}$/.test(raw)&&raw!=='0'.repeat(64)?raw:null;
// Digests have equal length, so comparing them takes the same time for any guess.
async function sameSecret(given:string,expected:string):Promise<boolean>{
 const [x,y]=await Promise.all([given,expected].map(async v=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)))));
 let difference=0;for(let i=0;i<x!.length;i++)difference|=x![i]!^y![i]!;
 return difference===0;
}
const reply=(status:number,body?:Readonly<{ok:true;claimed:number;published:number}>)=>new Response(body?JSON.stringify(body):null,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...(body?{'Content-Type':'application/json'}:{})}});
export async function handleNewsSchedule(request:Request,options:Readonly<{origin:string;token:string|null;port:PublicNewsCachePort|null;clock:()=>number}>):Promise<Response>{
 try{
  const {origin,token,port,clock}=options;
  // Every refusal looks alike, so a caller learns nothing about the setup.
  if(!token||!port||request.method!=='POST'||request.url!==origin+NEWS_SCHEDULE_PATH||!await sameSecret(request.headers.get('Authorization')??'','Bearer '+token)||!await emptyBody(request))return reply(404);
  const result=await refreshScheduledNews(port,request.signal,clock);
  return result?reply(200,{ok:true,...result}):reply(404);
 }catch{return reply(503);}
}
