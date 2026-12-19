// One fail-closed metadata contract for read-only preflight and both sides of publish.
// Legacy settings are optional projections; require complete authoritative active
// version and Worker evidence. Never print responses, IDs, or binding values.
const worker='pcc-hosted-synthetic-pilot';
export const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const refs=['dispatch_namespace_outbounds','domains','durable_objects','queues','workers'];
const secrets=['PCC_AUTH_KEY_HEX','PCC_OIDC_CLIENT_SECRET','PCC_PILOT_CONFIG'];
const names=['DB','ASSETS',...secrets];
export const noInboundReferences=w=>object(w)&&w.name===worker&&object(w.references)&&Object.keys(w.references).length===refs.length&&refs.every(k=>Object.hasOwn(w.references,k)&&Array.isArray(w.references[k])&&w.references[k].length===0);
const offSub=x=>object(x)&&x.enabled===false&&x.previews_enabled===false;
// Fixed four-field evidence: legacy enabled/preview, modern enabled/preview.
// A=absent, F=false, T=true, M=malformed. Never emit provider values.
export function subdomainEvidence(legacy,modern){
 const field=(x,k)=>x===undefined?'A':x===null||typeof x!=='object'||Array.isArray(x)?'M':!Object.hasOwn(x,k)?'A':x[k]===false?'F':x[k]===true?'T':'M';
 return [field(legacy,'enabled'),field(legacy,'previews_enabled'),field(modern,'enabled'),field(modern,'previews_enabled')].join('');
}
export function safeSubdomainEvidence(x){return typeof x==='string'&&/^[AFMT]{4}$/.test(x)&&x!=='FFFF';}
const exactFlags=x=>Array.isArray(x)&&x.length===1&&x[0]==='fetch_redirect_error';
const empty=x=>Array.isArray(x)&&x.length===0;
const noObs=x=>object(x)&&x.enabled===false&&['issues','logs','traces'].every(k=>x[k]==null||(object(x[k])&&(x[k].enabled===undefined||x[k].enabled===false)&&(x[k].destinations===undefined||empty(x[k].destinations))));
const optionalObs=x=>x==null||noObs(x);
function bindingStatus(b,db,complete){
 if(!Array.isArray(b))return 'TARGET_BINDINGS_UNVERIFIED';
 if(b.length>names.length||b.some(x=>!object(x)||!names.includes(x.name))||new Set(b.map(x=>x.name)).size!==b.length)return 'TARGET_BINDING_SET_UNVERIFIED';
 if(complete&&b.length!==names.length)return 'TARGET_BINDING_SET_UNVERIFIED';
 for(const x of b){
  if(x.name==='DB'){if(x.type!=='d1'||(!Object.hasOwn(x,'database_id')&&!Object.hasOwn(x,'id'))||(Object.hasOwn(x,'database_id')&&x.database_id!==db)||(Object.hasOwn(x,'id')&&x.id!==db))return 'TARGET_DB_UNVERIFIED';}
  else if(x.name==='ASSETS'){if(x.type!=='assets')return 'TARGET_ASSETS_BINDING_UNVERIFIED';}
  else if(x.type!=='secret_text')return 'TARGET_SECRET_TYPE_UNVERIFIED';
 }
 return 'OK';
}
export function activeDeployment(d){
 const a=d?.deployments?.[0];
 return Array.isArray(d?.deployments)&&object(a)&&uuid(a.id)&&Array.isArray(a.versions)&&a.versions.length===1&&uuid(a.versions[0]?.version_id)&&a.versions[0].percentage===100?{id:a.id,version:a.versions[0].version_id}:null;
}
export function targetStatus({workerInfo,settings,sub,script,schedules,version,active},db){
 if(!uuid(db))return 'TARGET_DB_UNVERIFIED';
 if(!noInboundReferences(workerInfo))return 'INBOUND_REFERENCES_UNVERIFIED';
 if(!offSub(sub)||!offSub(workerInfo.subdomain))return 'TARGET_SUBDOMAIN_UNVERIFIED';
 if(!noObs(workerInfo.observability)||!optionalObs(settings?.observability)||!optionalObs(script?.observability))return 'TARGET_OBSERVABILITY_UNVERIFIED';
 if(workerInfo.logpush!==false||!empty(workerInfo.tail_consumers)||!object(script)||(script.logpush!==undefined&&script.logpush!==false)||(script.tail_consumers!=null&&!empty(script.tail_consumers))||(settings?.logpush!==undefined&&settings.logpush!==false)||(settings?.tail_consumers!=null&&!empty(settings.tail_consumers)))return 'TARGET_LOG_EXPORT_UNVERIFIED';
 if(!empty(schedules?.schedules))return 'TRIGGERS_UNVERIFIED';
 if(!object(settings))return 'TARGET_SETTINGS_UNVERIFIED';
 if(!active||!object(version)||version.id!==active.version)return 'TARGET_VERSION_UNVERIFIED';
 if(version.compatibility_date!=='2025-12-01'||(settings.compatibility_date!==undefined&&settings.compatibility_date!=='2025-12-01'))return 'TARGET_COMPATIBILITY_DATE_UNVERIFIED';
 if(!exactFlags(version.compatibility_flags)||(settings.compatibility_flags!==undefined&&!exactFlags(settings.compatibility_flags)))return 'TARGET_COMPATIBILITY_FLAGS_UNVERIFIED';
 let b=bindingStatus(version.bindings,db,true);if(b!=='OK')return b;
 if(version.env!==undefined){if(!object(version.env))return 'TARGET_ENV_UNVERIFIED';const entries=Object.entries(version.env);if(entries.some(([,x])=>!object(x)||Object.hasOwn(x,'name')))return 'TARGET_ENV_UNVERIFIED';b=bindingStatus(entries.map(([name,x])=>({...x,name})),db,true);if(b!=='OK')return b;}
 // Legacy projection may omit a binding; the deployed version must prove every
 // binding independently. Present contradictory or extra bindings always deny.
 if(settings.bindings!==undefined){b=bindingStatus(settings.bindings,db,false);if(b!=='OK')return b;}
 const c=version.assets?.config;
 if(!object(c)||!(c.run_worker_first===true||(Array.isArray(c.run_worker_first)&&c.run_worker_first.length===1&&c.run_worker_first[0]==='/*'))||(c.not_found_handling!==undefined&&c.not_found_handling!=='none')||(c.base_path!==undefined&&c.base_path!=='/'))return 'TARGET_ASSETS_ROUTING_UNVERIFIED';
 return 'OK';
}
const stages=['REFERENCES','SETTINGS','SUBDOMAIN','SCRIPT_SETTINGS','SCHEDULES','DEPLOYMENTS','VERSION','DEPLOYMENTS_RECHECK'];
export async function inspectScopedTarget({account,token,db,transport=fetch,diagnoseSubdomain=false}){
 if(!/^[a-f0-9]{32}$/.test(account)||typeof token!=='string'||token.length<20||token.length>4096||!uuid(db))return {status:'CONFIG_DENIED'};
 const base='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/',modern=base+'workers/'+worker,legacy=base+'scripts/'+worker;
 let stage='REFERENCES';
 const get=async(url,next,allowNonObject=false)=>{stage=next;const r=await transport(url,{method:'GET',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(15000)});if(r.status!==200||r.redirected||!r.body)throw Error('DENIED');const reader=r.body.getReader();let total=0,body='';const decoder=new TextDecoder('utf-8',{fatal:true});try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.byteLength;if(total>262144)throw Error('DENIED');body+=decoder.decode(x.value,{stream:true});}body+=decoder.decode();}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}const j=JSON.parse(body);if(j?.success!==true||(!allowNonObject&&!object(j.result)))throw Error('DENIED');return j.result;};
 try{
  const workerInfo=await get(modern,'REFERENCES');if(!noInboundReferences(workerInfo))return {status:'INBOUND_REFERENCES_UNVERIFIED'};
  const settings=await get(legacy+'/settings','SETTINGS'),sub=await get(legacy+'/subdomain','SUBDOMAIN',diagnoseSubdomain===true);
  if(!offSub(sub)||!offSub(workerInfo.subdomain))return diagnoseSubdomain===true?{status:'TARGET_SUBDOMAIN_UNVERIFIED',subdomainEvidence:subdomainEvidence(sub,workerInfo.subdomain)}:{status:'TARGET_SUBDOMAIN_UNVERIFIED'};
  const script=await get(legacy+'/script-settings','SCRIPT_SETTINGS'),schedules=await get(legacy+'/schedules','SCHEDULES');
  const active=activeDeployment(await get(legacy+'/deployments','DEPLOYMENTS'));if(!active)return {status:'DEPLOYMENTS_UNVERIFIED'};
  const version=await get(modern+'/versions/'+active.version,'VERSION');
  const status=targetStatus({workerInfo,settings,sub,script,schedules,version,active},db);if(status!=='OK')return {status};
  const current=activeDeployment(await get(legacy+'/deployments','DEPLOYMENTS_RECHECK'));if(!current||current.id!==active.id||current.version!==active.version)return {status:'DEPLOYMENT_CHANGED'};
  return {status:'OK',active};
 }catch{return {status:stages.includes(stage)?stage+'_UNAVAILABLE':'TARGET_METADATA_UNAVAILABLE'};}
}
