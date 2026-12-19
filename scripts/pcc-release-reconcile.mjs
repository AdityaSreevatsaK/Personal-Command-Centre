// Incident reconciliation only. Same scoped Worker, existing credential,
// no uploads, resource writes, raw metadata, IDs or retries. One bounded
// version page is evidence, never proof that no upload occurred.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {inspectScopedTarget,activeDeployment,safeSubdomainEvidence} from './pcc-release-target.mjs';
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const worker='pcc-hosted-synthetic-pilot';
const known=new Set(['CONFIG_DENIED','DEPLOYMENTS_RECHECK_UNAVAILABLE','DEPLOYMENTS_UNAVAILABLE','DEPLOYMENTS_UNVERIFIED','DEPLOYMENT_CHANGED','INBOUND_REFERENCES_UNVERIFIED','REFERENCES_UNAVAILABLE','SCHEDULES_UNAVAILABLE','SCRIPT_SETTINGS_UNAVAILABLE','SETTINGS_UNAVAILABLE','SUBDOMAIN_UNAVAILABLE','TARGET_ASSETS_BINDING_UNVERIFIED','TARGET_ASSETS_ROUTING_UNVERIFIED','TARGET_BINDINGS_UNVERIFIED','TARGET_BINDING_SET_UNVERIFIED','TARGET_COMPATIBILITY_DATE_UNVERIFIED','TARGET_COMPATIBILITY_FLAGS_UNVERIFIED','TARGET_DB_UNVERIFIED','TARGET_ENV_UNVERIFIED','TARGET_LOG_EXPORT_UNVERIFIED','TARGET_METADATA_UNAVAILABLE','TARGET_OBSERVABILITY_UNVERIFIED','TARGET_SECRET_TYPE_UNVERIFIED','TARGET_SETTINGS_UNVERIFIED','TARGET_SUBDOMAIN_UNVERIFIED','TARGET_VERSION_UNVERIFIED','TRIGGERS_UNVERIFIED','VERSION_UNAVAILABLE']);
// Optional evidence-only classifier for a bounded read-only version inventory.
// An annotation is NOT code identity. No result authorises a retry or deployment.
export function reconcileVersionEvidence({activeBefore,activeAfter,versions,source,startedAt,endedAt}){
 const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x), valid=a=>!!a&&uuid(a.id)&&uuid(a.version);
 if(!valid(activeBefore)||!valid(activeAfter)||typeof source!=='string'||!/^[a-f0-9]{64}$/.test(source)||!Number.isSafeInteger(startedAt)||!Number.isSafeInteger(endedAt)||endedAt<startedAt||!Array.isArray(versions)||versions.length>100)return 'VERSION_EVIDENCE_UNAVAILABLE';
 if(activeBefore.id!==activeAfter.id||activeBefore.version!==activeAfter.version)return 'ACTIVE_CHANGED_UNVERIFIED';
 const seen=new Set(),matches=[];
 for(const v of versions){
  if(!v||!uuid(v.id)||seen.has(v.id)||typeof v.created_on!=='string')return 'VERSION_EVIDENCE_UNAVAILABLE';
  seen.add(v.id);const t=Date.parse(v.created_on);
  if(!Number.isFinite(t))return 'VERSION_EVIDENCE_UNAVAILABLE';
  if(t<startedAt||t>endedAt)continue;
  if(v.annotations?.['workers/message']==='pcc-verified-'+source)matches.push(v);
 }
 if(matches.length>1)return 'VERSION_MATCH_AMBIGUOUS';
 if(matches.length===0)return 'NO_MATCH_OBSERVED_WRITE_UNKNOWN';
 return matches[0].id===activeAfter.version?'MATCH_ACTIVE_IDENTITY_UNVERIFIED':'MATCH_INACTIVE_IDENTITY_UNVERIFIED';
}

const validWindow=(p,now)=>object(p)&&typeof p.source==='string'&&/^[a-f0-9]{64}$/.test(p.source)&&Number.isSafeInteger(p.startedAt)&&Number.isSafeInteger(p.endedAt)&&p.startedAt>=0&&p.endedAt>p.startedAt&&p.endedAt-p.startedAt<=300000&&Number.isSafeInteger(now)&&p.endedAt<=now;
export async function reconcileFailedRelease({account,token,db,incident,transport=fetch,clock=Date.now}){
 if(!validWindow(incident,clock()))return 'RECONCILIATION_INPUT_DENIED';
 let stage='TARGET_METADATA_UNAVAILABLE';
 try{
  const prior=await inspectScopedTarget({account,token,db,transport,diagnoseSubdomain:true});
  if(prior.status==='TARGET_SUBDOMAIN_UNVERIFIED'&&safeSubdomainEvidence(prior.subdomainEvidence))return 'PREFLIGHT_TARGET_SUBDOMAIN_UNVERIFIED_'+prior.subdomainEvidence;
  if(prior.status!=='OK')return 'PREFLIGHT_'+(known.has(prior.status)?prior.status:'UNAVAILABLE');
  // The inspector has already validated credentials and exact disabled scope.
  // Fixed existing Worker paths only; no include=modules or other account data.
  const base='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/';
  const get=async url=>{
   const r=await transport(url,{method:'GET',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(15000)});
   if(r.status!==200||r.redirected||!r.body)throw Error('UNAVAILABLE');
   const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let total=0,body='';
   try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.byteLength;if(total>262144)throw Error('UNAVAILABLE');body+=decoder.decode(x.value,{stream:true});}body+=decoder.decode();}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
   const j=JSON.parse(body);if(!object(j)||j.success!==true)throw Error('UNAVAILABLE');return j.result;
  };
  stage='VERSION_EVIDENCE_UNAVAILABLE';
  const versions=await get(base+'workers/'+worker+'/versions?page=1&per_page=10');
  if(!Array.isArray(versions)||versions.length>10)return stage;
  stage='ACTIVE_RECHECK_UNAVAILABLE';
  const current=activeDeployment(await get(base+'scripts/'+worker+'/deployments'));
  if(!current)return stage;
  return reconcileVersionEvidence({activeBefore:prior.active,activeAfter:current,versions,source:incident.source,startedAt:incident.startedAt,endedAt:incident.endedAt});
 }catch{return stage;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let result='RECONCILIATION_INPUT_DENIED';
 try{
  if(process.env.PCC_AUTOMATED_DISABLED_RELEASES==='true'||process.env.PCC_DISABLED_TARGETS_CONFIRMED==='true')throw Error('DENIED');
  const policy=JSON.parse(fs.readFileSync(path.resolve('config/pcc-disabled-release-policy.json'),'utf8')),incident=policy.reconciliation;
  if(!object(incident)||incident.source!=='ac756efb7a155d02c9fbc4aae96375cdbe083d2fa026b52c22c4f6a9592c9b45')throw Error('DENIED');
  result=await reconcileFailedRelease({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,db:process.env.PCC_CF_D1_ID,incident});
 }catch{/* fixed denial */}
 console.log('PCC_RECONCILIATION_'+result);
 if(!['MATCH_ACTIVE_IDENTITY_UNVERIFIED','MATCH_INACTIVE_IDENTITY_UNVERIFIED','NO_MATCH_OBSERVED_WRITE_UNKNOWN'].includes(result))process.exitCode=1;
}
