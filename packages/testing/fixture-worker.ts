import {createWorker,type Bindings} from '../../apps/api/src/worker';
interface FixtureBindings extends Bindings {FIXTURE_TOKEN?:string;FIXTURE_CSRF?:string;FIXTURE_RUN_MARKER?:string}
// Test entry only, never the default Worker. Process-generated credentials are required.
const loopback=(request:Request)=>new URL(request.url).hostname==='127.0.0.1';
const worker=createWorker<FixtureBindings>(async(request,env)=>{
 if(!loopback(request))return null;
 if(!env.FIXTURE_TOKEN||env.FIXTURE_TOKEN.length<32||!env.FIXTURE_CSRF||request.headers.get('Authorization')!==`Bearer ${env.FIXTURE_TOKEN}`)return null;
 return {kind:'owner',ownerId:'fixture-owner',sessionId:'fixture-session',issuer:'fixture',subject:'fixture',revoked:false,expiresAtMs:Date.now()+60_000,csrf:env.FIXTURE_CSRF,elevation:null};
});
export default {async fetch(request:Request,env:FixtureBindings):Promise<Response>{
 const url=new URL(request.url);
 // Independent non-secret readiness proof, only in this synthetic entry. Never echo request values.
 if(loopback(request)&&request.method==='GET'&&url.pathname==='/__fixture_ready'&&!url.search&&!request.headers.has('Authorization')&&typeof env.FIXTURE_RUN_MARKER==='string'&&/^[a-f0-9]{64}$/.test(env.FIXTURE_RUN_MARKER)&&env.FIXTURE_RUN_MARKER.length===64){
  return new Response(null,{status:204,headers:{'X-Fixture-Run':env.FIXTURE_RUN_MARKER,'Cache-Control':'private, no-store'}});
 }
 return worker.fetch(request,env);
}};
