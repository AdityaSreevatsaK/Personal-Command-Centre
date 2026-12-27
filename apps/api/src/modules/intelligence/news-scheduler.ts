// Works without a session, by its own token, and can do nothing but refresh public headlines.
import {isSchedulerCall,schedulerReply} from '../../core/scheduler-call';
import {refreshScheduledNews,type PublicNewsCachePort} from './public-news-cache';
export const NEWS_SCHEDULE_PATH='/api/v1/scheduler/news';
export async function handleNewsSchedule(request:Request,options:Readonly<{origin:string;token:string|null;port:PublicNewsCachePort|null;clock:()=>number}>):Promise<Response>{
 try{
  const {origin,token,port,clock}=options;
  if(!token||!port||!await isSchedulerCall(request,origin+NEWS_SCHEDULE_PATH,token))return schedulerReply(404);
  const result=await refreshScheduledNews(port,request.signal,clock);
  return result?schedulerReply(200,{ok:true,...result}):schedulerReply(404);
 }catch{return schedulerReply(503);}
}
