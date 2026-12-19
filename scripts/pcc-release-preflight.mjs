// Owner-triggered read-only scoped credential compatibility. No deployment,
// token disclosure, response logging, database access, route changes or retries.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {checkedTarget,disabledTriggers} from './pcc-release-publish.mjs';
const worker='pcc-hosted-synthetic-pilot',uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const referenceKeys=['dispatch_namespace_outbounds','domains','durable_objects','queues','workers'];
export const noInboundReferences=w=>!!w&&w.name===worker&&w.references!==null&&typeof w.references==='object'&&!Array.isArray(w.references)&&Object.keys(w.references).length===referenceKeys.length&&referenceKeys.every(k=>Object.hasOwn(w.references,k)&&Array.isArray(w.references[k])&&w.references[k].length===0);
const stages=['REFERENCES','SETTINGS','SUBDOMAIN','SCRIPT_SETTINGS','SCHEDULES','DEPLOYMENTS','WRANGLER_LIST'];
export async function scopedPreflight({account,token,db,transport=fetch,execute=spawnSync}){
 if(!/^[a-f0-9]{32}$/.test(account)||typeof token!=='string'||token.length<20||token.length>4096||!uuid(db))return 'CONFIG_DENIED';
 const base='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+worker;
 let stage='REFERENCES';
 try{
  const get=async(suffix,next)=>{stage=next;const url=next==='REFERENCES'?'https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/workers/'+worker:base+suffix;const r=await transport(url,{method:'GET',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(15000)});if(r.status!==200||r.redirected||!r.body)throw Error('DENIED');const reader=r.body.getReader();let total=0,body='';const decoder=new TextDecoder('utf-8',{fatal:true});try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.byteLength;if(total>262144)throw Error('DENIED');body+=decoder.decode(x.value,{stream:true});}body+=decoder.decode();}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}const j=JSON.parse(body);if(j.success!==true||!j.result)throw Error('DENIED');return j.result;};
  if(!noInboundReferences(await get('','REFERENCES')))return 'INBOUND_REFERENCES_UNVERIFIED';
  const settings=await get('/settings','SETTINGS'),sub=await get('/subdomain','SUBDOMAIN');
  if(!checkedTarget(settings,sub,db))return 'TARGET_UNVERIFIED';
  const script=await get('/script-settings','SCRIPT_SETTINGS'),schedules=await get('/schedules','SCHEDULES');
  if(!disabledTriggers(script,schedules))return 'TRIGGERS_UNVERIFIED';
  const d=await get('/deployments','DEPLOYMENTS'),active=d.deployments?.[0];
  if(!active||!uuid(active.id)||!Array.isArray(active.versions)||active.versions.length!==1||!uuid(active.versions[0].version_id)||active.versions[0].percentage!==100)return 'DEPLOYMENTS_UNVERIFIED';
  stage='WRANGLER_LIST';
  const state=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-read-only-'));try{
   const cfg=path.join(state,'wrangler.json');fs.writeFileSync(cfg,JSON.stringify({name:worker,compatibility_date:'2025-12-01',compatibility_flags:['fetch_redirect_error'],workers_dev:false,preview_urls:false,routes:[],observability:{enabled:false}}),{flag:'wx',mode:0o600});
   const r=execute(path.resolve('node_modules/.bin/wrangler'),['deployments','list','--config',cfg],{env:{PATH:process.env.PATH,HOME:state,TMPDIR:state,CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false',CLOUDFLARE_INCLUDE_PROCESS_ENV:'false',CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token},encoding:'utf8',maxBuffer:512*1024,timeout:60000});
   if(r.status!==0||typeof r.stdout!=='string'||!r.stdout.includes(active.versions[0].version_id))return 'WRANGLER_LIST_UNVERIFIED';
  }finally{fs.rmSync(state,{recursive:true,force:true});}
  return 'SCOPED_READ_ONLY_READY';
 }catch{return stages.includes(stage)?stage+'_UNAVAILABLE':'PREFLIGHT_UNAVAILABLE';}
}
if(process.argv[1]&&path.resolve(process.argv[1])===new URL(import.meta.url).pathname){
 const result=await scopedPreflight({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,db:process.env.PCC_CF_D1_ID});
 console.log(result);if(result!=='SCOPED_READ_ONLY_READY')process.exitCode=1;
}
