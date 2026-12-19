// Owner-triggered read-only scoped credential compatibility. No deployment,
// token disclosure, response logging, database access, route changes or retries.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {inspectScopedTarget,noInboundReferences,safeSubdomainEvidence} from './pcc-release-target.mjs';
export {noInboundReferences};
const worker='pcc-hosted-synthetic-pilot';
export async function scopedPreflight({account,token,db,transport=fetch,execute=spawnSync}){
 let stage='TARGET_METADATA';
 try{
  const inspected=await inspectScopedTarget({account,token,db,transport,diagnoseSubdomain:true});if(inspected.status==='TARGET_SUBDOMAIN_UNVERIFIED'&&safeSubdomainEvidence(inspected.subdomainEvidence))return inspected.status+'_'+inspected.subdomainEvidence;if(inspected.status!=='OK')return inspected.status;
  const active=inspected.active;
  stage='WRANGLER_LIST';
  const state=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-read-only-'));try{
   const cfg=path.join(state,'wrangler.json');fs.writeFileSync(cfg,JSON.stringify({name:worker,compatibility_date:'2025-12-01',compatibility_flags:['fetch_redirect_error'],workers_dev:false,preview_urls:false,routes:[],observability:{enabled:false}}),{flag:'wx',mode:0o600});
   const r=execute(path.resolve('node_modules/.bin/wrangler'),['deployments','list','--config',cfg],{env:{PATH:process.env.PATH,HOME:state,TMPDIR:state,CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false',CLOUDFLARE_INCLUDE_PROCESS_ENV:'false',CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token},encoding:'utf8',maxBuffer:512*1024,timeout:60000});
   if(r.status!==0||typeof r.stdout!=='string'||!r.stdout.includes(active.version))return 'WRANGLER_LIST_UNVERIFIED';
  }finally{fs.rmSync(state,{recursive:true,force:true});}
  return 'SCOPED_READ_ONLY_READY';
 }catch{return stage==='WRANGLER_LIST'?'WRANGLER_LIST_UNAVAILABLE':'PREFLIGHT_UNAVAILABLE';}
}
if(process.argv[1]&&path.resolve(process.argv[1])===new URL(import.meta.url).pathname){
 const result=await scopedPreflight({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,db:process.env.PCC_CF_D1_ID});
 console.log(result);if(result!=='SCOPED_READ_ONLY_READY')process.exitCode=1;
}
