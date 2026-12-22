// Pages advanced mode: all requests pass this exact-origin gate before the
// unchanged hosted application can read D1, serve assets or begin OAuth.
import {createHostedPilot,type PilotBindings} from './hosted-pilot';
import {readPilotConfig,pilotDenied} from './auth/pilot-readiness';
import {readPublicNewsPolicy,handleMorningNewsRefresh} from './modules/intelligence/public-news-cache';
import {PUBLIC_NEWS_ROUTES} from './modules/intelligence/public-news-routes';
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
   if(url.pathname===PUBLIC_NEWS_ROUTES.refreshMorningNews){
    const p=readPublicNewsPolicy(env.PCC_PUBLIC_NEWS_POLICY,c,clock());
    if(!p||typeof env.PCC_NEWS_SCHEDULE_TOKEN!=='string')return pilotDenied(request,404);
    // Project only public acquisition policy, not the owner identity or auth key.
    return handleMorningNewsRefresh(request,{db:env.DB,policy:{origin:p.origin,revision:p.revision,validUntil:p.validUntil},fetcher:transport},env.PCC_NEWS_SCHEDULE_TOKEN,clock);
   }
   const key=env.PCC_AUTH_KEY_HEX;if(typeof key!=='string')return pilotDenied(request);
   // Forward only the explicitly proposed ordinary-task policy, never arbitrary
   // environment bindings. Absent/malformed policy cannot grant a domain.
   const policy=env.PCC_OWNER_PRIMARY_TASKS_POLICY;
   return await app.fetch(request,{DB:env.DB,ASSETS:env.ASSETS,PCC_PILOT_CONFIG:raw,PCC_AUTH_KEY_HEX:key,...(typeof policy==='string'?{PCC_OWNER_PRIMARY_TASKS_POLICY:policy}:{}),...(typeof env.PCC_OWNER_PRESENTATION==='string'?{PCC_OWNER_PRESENTATION:env.PCC_OWNER_PRESENTATION}:{}),...(typeof env.PCC_PUBLIC_NEWS_POLICY==='string'?{PCC_PUBLIC_NEWS_POLICY:env.PCC_PUBLIC_NEWS_POLICY}:{}),...(typeof env.PCC_OWNER_PRIMARY_GATEWAY_POLICY==='string'?{PCC_OWNER_PRIMARY_GATEWAY_POLICY:env.PCC_OWNER_PRIMARY_GATEWAY_POLICY}:{})});
  }catch{return pilotDenied(request);}
 }});
}
export default createPagesApplication();
