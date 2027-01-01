// Pages advanced mode: all requests pass this exact-origin gate before the
// unchanged hosted application can read D1, serve assets or begin OAuth.
import {createHostedPilot,type PilotBindings} from './hosted-pilot';
import {readPilotConfig,pilotDenied} from './auth/pilot-readiness';
import type {SmtpConnect} from './modules/notifications/smtp';
// Loaded on first use, so that only the Workers runtime ever resolves the module.
const workerConnect:SmtpConnect=async(address,options)=>(await import('cloudflare:sockets')).connect(address,options);
export function createPagesApplication(transport:typeof fetch=fetch,clock:()=>number=Date.now,mail:SmtpConnect=workerConnect){
 const app=createHostedPilot(transport,clock,mail);
 return Object.freeze({async fetch(request:Request,env:PilotBindings):Promise<Response>{
  try{
   const url=new URL(request.url),raw=env.PCC_PILOT_CONFIG,c=readPilotConfig(raw,clock());
   // Exactly one canonical project label. Deployment hashes and branch aliases
   // have extra labels. No custom domain, workers.dev or request-derived origin.
   if(!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.pages\.dev$/.test(url.origin)||url.username||url.password||url.hash)return pilotDenied(request,403);
   if(typeof raw!=='string'||!c||c.mode!=='owner-read-only')return pilotDenied(request);
   if(url.origin!==c.origin)return pilotDenied(request,403);
   const key=env.PCC_AUTH_KEY_HEX;if(typeof key!=='string')return pilotDenied(request);
   // Forward only the explicitly proposed ordinary-task policy, never arbitrary
   // environment bindings. Absent/malformed policy cannot grant a domain.
   const policy=env.PCC_OWNER_PRIMARY_TASKS_POLICY;
   return await app.fetch(request,{DB:env.DB,ASSETS:env.ASSETS,PCC_PILOT_CONFIG:raw,PCC_AUTH_KEY_HEX:key,...(typeof policy==='string'?{PCC_OWNER_PRIMARY_TASKS_POLICY:policy}:{}),...(typeof env.PCC_OWNER_PRESENTATION==='string'?{PCC_OWNER_PRESENTATION:env.PCC_OWNER_PRESENTATION}:{}),...(typeof env.PCC_WEATHER_LOCATION==='string'?{PCC_WEATHER_LOCATION:env.PCC_WEATHER_LOCATION}:{}),...(typeof env.PCC_GOOGLE_CALENDAR_ICS_URL==='string'?{PCC_GOOGLE_CALENDAR_ICS_URL:env.PCC_GOOGLE_CALENDAR_ICS_URL}:{}),...(typeof env.PCC_PRIVATE_DATA_KEY==='string'?{PCC_PRIVATE_DATA_KEY:env.PCC_PRIVATE_DATA_KEY}:{}),...(typeof env.PCC_NEWS_SCHEDULER_TOKEN==='string'?{PCC_NEWS_SCHEDULER_TOKEN:env.PCC_NEWS_SCHEDULER_TOKEN}:{}),...(typeof env.PCC_BACKUP_DATASET==='string'?{PCC_BACKUP_DATASET:env.PCC_BACKUP_DATASET}:{}),...(typeof env.PCC_BACKUP_HF_TOKEN==='string'?{PCC_BACKUP_HF_TOKEN:env.PCC_BACKUP_HF_TOKEN}:{}),...(typeof env.PCC_BACKUP_PUBLIC_KEY==='string'?{PCC_BACKUP_PUBLIC_KEY:env.PCC_BACKUP_PUBLIC_KEY}:{}),...(typeof env.PCC_BACKUP_SCHEDULER_TOKEN==='string'?{PCC_BACKUP_SCHEDULER_TOKEN:env.PCC_BACKUP_SCHEDULER_TOKEN}:{}),...(typeof env.PCC_TASK_EMAIL_SCHEDULER_TOKEN==='string'?{PCC_TASK_EMAIL_SCHEDULER_TOKEN:env.PCC_TASK_EMAIL_SCHEDULER_TOKEN}:{}),...(typeof env.PCC_TASK_EMAIL_SENDER==='string'?{PCC_TASK_EMAIL_SENDER:env.PCC_TASK_EMAIL_SENDER}:{}),...(typeof env.PCC_TASK_EMAIL_APP_PASSWORD==='string'?{PCC_TASK_EMAIL_APP_PASSWORD:env.PCC_TASK_EMAIL_APP_PASSWORD}:{}),...(typeof env.PCC_TASK_EMAIL_RECIPIENT==='string'?{PCC_TASK_EMAIL_RECIPIENT:env.PCC_TASK_EMAIL_RECIPIENT}:{}),...(typeof env.PCC_PUBLIC_NEWS_POLICY==='string'?{PCC_PUBLIC_NEWS_POLICY:env.PCC_PUBLIC_NEWS_POLICY}:{}),...(typeof env.PCC_OWNER_PRIMARY_GATEWAY_POLICY==='string'?{PCC_OWNER_PRIMARY_GATEWAY_POLICY:env.PCC_OWNER_PRIMARY_GATEWAY_POLICY}:{})});
  }catch{return pilotDenied(request);}
 }});
}
export default createPagesApplication();
