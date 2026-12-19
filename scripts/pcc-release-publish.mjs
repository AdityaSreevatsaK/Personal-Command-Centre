// Restricted existing-worker deployment only. The workflow must establish
// protected refs, successful verify/CodeQL and artifact identity first. No
// secret/config renewal, route activation, database writes, or resource creation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {verify,makeConfig} from './pcc-release-package.mjs';
import {inspectScopedTarget,uuid,safeSubdomainEvidence} from './pcc-release-target.mjs';
// Closed fixed-enum stage errors: no CLI output, identifiers, or raw error text.
const targetStages=new Set(["CONFIG_DENIED","DEPLOYMENTS_RECHECK_UNAVAILABLE","DEPLOYMENTS_UNAVAILABLE","DEPLOYMENTS_UNVERIFIED","DEPLOYMENT_CHANGED","INBOUND_REFERENCES_UNVERIFIED","REFERENCES_UNAVAILABLE","SCHEDULES_UNAVAILABLE","SCRIPT_SETTINGS_UNAVAILABLE","SETTINGS_UNAVAILABLE","SUBDOMAIN_UNAVAILABLE","TARGET_ASSETS_BINDING_UNVERIFIED","TARGET_ASSETS_ROUTING_UNVERIFIED","TARGET_BINDINGS_UNVERIFIED","TARGET_BINDING_SET_UNVERIFIED","TARGET_COMPATIBILITY_DATE_UNVERIFIED","TARGET_COMPATIBILITY_FLAGS_UNVERIFIED","TARGET_DB_UNVERIFIED","TARGET_ENV_UNVERIFIED","TARGET_LOG_EXPORT_UNVERIFIED","TARGET_METADATA_UNAVAILABLE","TARGET_OBSERVABILITY_UNVERIFIED","TARGET_SECRET_TYPE_UNVERIFIED","TARGET_SETTINGS_UNVERIFIED","TARGET_SUBDOMAIN_UNVERIFIED","TARGET_VERSION_UNVERIFIED","TRIGGERS_UNVERIFIED","VERSION_UNAVAILABLE"]);
const fixedStages=new Set(['APPROVAL_DENIED','INPUT_DENIED','PACKAGE_UNVERIFIED','PREFLIGHT_UNAVAILABLE','LOCAL_PREPARATION_UNAVAILABLE','UPLOAD_INVOCATION_UNVERIFIED','UPLOAD_TIMEOUT_UNVERIFIED','UPLOAD_EXIT_UNVERIFIED','UPLOAD_RESULT_UNVERIFIED','VERSION_OUTPUT_UNVERIFIED','POSTFLIGHT_UNAVAILABLE','POSTFLIGHT_ACTIVE_UNCHANGED','POSTFLIGHT_VERSION_UNCHANGED','POSTFLIGHT_VERSION_MISMATCH','CLEANUP_BEFORE_UPLOAD_UNAVAILABLE','CLEANUP_AFTER_UPLOAD_UNVERIFIED']);
const targetStage=s=>targetStages.has(s)||(typeof s==='string'&&s.startsWith('TARGET_SUBDOMAIN_UNVERIFIED_')&&safeSubdomainEvidence(s.slice('TARGET_SUBDOMAIN_UNVERIFIED_'.length)));
const safeStage=s=>fixedStages.has(s)||typeof s==='string'&&['PREFLIGHT_','POSTFLIGHT_'].some(p=>s.startsWith(p)&&targetStage(s.slice(p.length)))?s:'PUBLISH_UNVERIFIED';
class PublishFailure extends Error{constructor(stage){super(safeStage(stage));this.stage=safeStage(stage);}}
const deny=stage=>{throw new PublishFailure(stage);};
const detailedStatus=x=>x?.status==='TARGET_SUBDOMAIN_UNVERIFIED'&&safeSubdomainEvidence(x.subdomainEvidence)?x.status+'_'+x.subdomainEvidence:x?.status;
const statusStage=(prefix,status)=>prefix+(targetStage(status)?status:'UNAVAILABLE');
export async function publish({dir,source,tree,lock,digest,account,token,db,targetsConfirmed=false,transport=fetch,execute=spawnSync}){
 let stage='INPUT_DENIED',state,attempted=false,failure;
 try{
  if(targetsConfirmed!==true||!/^[a-f0-9]{32}$/.test(account)||typeof token!=='string'||token.length<20||token.length>4096||!uuid(db))deny(stage);
  stage='PACKAGE_UNVERIFIED';verify(dir,source,tree,lock,digest);
  stage='PREFLIGHT_UNAVAILABLE';const prior=await inspectScopedTarget({account,token,db,transport,diagnoseSubdomain:true});if(prior?.status!=='OK')deny(statusStage('PREFLIGHT_',detailedStatus(prior)));
  stage='LOCAL_PREPARATION_UNAVAILABLE';state=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-deploy-'));
  const config=path.join(state,'wrangler.json');fs.writeFileSync(config,JSON.stringify(makeConfig(dir,db)),{flag:'wx',mode:0o600});
  stage='UPLOAD_INVOCATION_UNVERIFIED';attempted=true;
  const r=execute(path.resolve('node_modules/.bin/wrangler'),['deploy','--no-bundle','--config',config,'--message','pcc-verified-'+source],{env:{PATH:process.env.PATH,HOME:state,TMPDIR:state,CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false',CLOUDFLARE_INCLUDE_PROCESS_ENV:'false',CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token},encoding:'utf8',maxBuffer:512*1024,timeout:180000});
  if(!r||typeof r!=='object')deny('UPLOAD_RESULT_UNVERIFIED');
  if(r.error?.code==='ETIMEDOUT')deny('UPLOAD_TIMEOUT_UNVERIFIED');
  if(r.error||r.signal||!Number.isInteger(r.status))deny('UPLOAD_RESULT_UNVERIFIED');
  if(r.status!==0)deny('UPLOAD_EXIT_UNVERIFIED');
  stage='VERSION_OUTPUT_UNVERIFIED';
  if(typeof r.stdout!=='string')deny(stage);
  const matches=[...r.stdout.matchAll(/Current Version ID:\s*([a-f0-9-]{36})/g)];if(matches.length!==1||!uuid(matches[0][1]))deny(stage);
  stage='POSTFLIGHT_UNAVAILABLE';const after=await inspectScopedTarget({account,token,db,transport,diagnoseSubdomain:true});
  if(after?.status!=='OK')deny(statusStage('POSTFLIGHT_',detailedStatus(after)));
  if(after.active.id===prior.active.id)deny('POSTFLIGHT_ACTIVE_UNCHANGED');
  if(after.active.version===prior.active.version)deny('POSTFLIGHT_VERSION_UNCHANGED');
  if(after.active.version!==matches[0][1])deny('POSTFLIGHT_VERSION_MISMATCH');
 }catch(e){failure=e instanceof PublishFailure?e:new PublishFailure(stage);}
 finally{if(state)try{fs.rmSync(state,{recursive:true,force:true});}catch{if(!failure)failure=new PublishFailure(attempted?'CLEANUP_AFTER_UPLOAD_UNVERIFIED':'CLEANUP_BEFORE_UPLOAD_UNAVAILABLE');}}
 if(failure)throw failure;return true;
}
if(process.argv[1]&&path.resolve(process.argv[1])===new URL(import.meta.url).pathname){
 try{const [dir,source,tree,lock,digest]=process.argv.slice(2);
  if(process.env.PCC_DISABLED_RELEASE_APPROVED!=='true')deny('APPROVAL_DENIED');
  await publish({dir,source,tree,lock,digest,account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,db:process.env.PCC_CF_D1_ID,targetsConfirmed:process.env.PCC_DISABLED_TARGETS_CONFIRMED==='true'});
  console.log('PCC_DISABLED_DEPLOYMENT_VERIFIED');
 }catch(e){console.error('PCC_DEPLOYMENT_'+(e instanceof PublishFailure?safeStage(e.stage):'PUBLISH_UNVERIFIED'));process.exitCode=1;}
}
