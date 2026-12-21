// Pages advanced mode: all requests pass this exact-origin gate before the
// unchanged hosted application can read D1, serve assets or begin OAuth.
import {createHostedPilot,type PilotBindings} from './hosted-pilot';
import {readPilotConfig,pilotDenied} from './auth/pilot-readiness';
export function createPagesApplication(transport:typeof fetch=fetch,clock:()=>number=Date.now){
 const app=createHostedPilot(transport,clock);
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
   return await app.fetch(request,{DB:env.DB,ASSETS:env.ASSETS,PCC_PILOT_CONFIG:raw,PCC_AUTH_KEY_HEX:key,...(typeof policy==='string'?{PCC_OWNER_PRIMARY_TASKS_POLICY:policy}:{}),...(typeof env.PCC_PUBLIC_NEWS_POLICY==='string'?{PCC_PUBLIC_NEWS_POLICY:env.PCC_PUBLIC_NEWS_POLICY}:{}),...(typeof env.PCC_OWNER_PRIMARY_GATEWAY_POLICY==='string'?{PCC_OWNER_PRIMARY_GATEWAY_POLICY:env.PCC_OWNER_PRIMARY_GATEWAY_POLICY}:{}),...(typeof env.PCC_PUBLIC_AI_POLICY==='string'?{PCC_PUBLIC_AI_POLICY:env.PCC_PUBLIC_AI_POLICY}:{}),...(typeof env.PCC_PUBLIC_AI_GROQ_KEY==='string'?{PCC_PUBLIC_AI_GROQ_KEY:env.PCC_PUBLIC_AI_GROQ_KEY}:{}),...(typeof env.PCC_PUBLIC_AI_CF_KEY==='string'?{PCC_PUBLIC_AI_CF_KEY:env.PCC_PUBLIC_AI_CF_KEY}:{}),...(typeof env.PCC_PUBLIC_AI_CF_ACCOUNT==='string'?{PCC_PUBLIC_AI_CF_ACCOUNT:env.PCC_PUBLIC_AI_CF_ACCOUNT}:{})});
  }catch{return pilotDenied(request);}
 }});
}
export default createPagesApplication();
