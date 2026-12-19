// Restricted existing-worker deployment only. The workflow must establish
// protected refs, successful verify/CodeQL and artifact identity first. No
// secret/config renewal, route activation, database writes, or resource creation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {verify,makeConfig} from './pcc-release-package.mjs';
const worker='pcc-hosted-synthetic-pilot',deny=()=>{throw Error('PCC_DEPLOY_DENIED');};
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
export function checkedTarget(settings,sub,db){
 if(!settings||!sub||sub.enabled!==false||sub.previews_enabled!==false||settings.compatibility_date!=='2025-12-01'||!Array.isArray(settings.compatibility_flags)||settings.compatibility_flags.length!==1||settings.compatibility_flags[0]!=='fetch_redirect_error'||settings.observability?.enabled!==false||!Array.isArray(settings.bindings))return false;
 const b=settings.bindings, names=b.map(x=>x.name), required=['DB','ASSETS','PCC_AUTH_KEY_HEX','PCC_OIDC_CLIENT_SECRET','PCC_PILOT_CONFIG'];
 if(new Set(names).size!==names.length||names.some(n=>!required.includes(n))||!required.every(n=>names.includes(n)))return false;
 return b.some(x=>x.name==='DB'&&x.type==='d1'&&x.id===db||x.name==='DB'&&x.type==='d1'&&x.database_id===db)&&b.some(x=>x.name==='ASSETS'&&x.type==='assets')&&required.slice(2).every(n=>b.some(x=>x.name===n&&x.type==='secret_text'));
}
export function disabledTriggers(script,schedules){return !!script&&script.logpush===false&&Array.isArray(script.tail_consumers)&&script.tail_consumers.length===0&&script.observability?.enabled===false&&Array.isArray(schedules?.schedules)&&schedules.schedules.length===0;}
export async function publish({dir,source,tree,lock,digest,account,token,db,targetsConfirmed=false,transport=fetch,execute=spawnSync}){
 if(targetsConfirmed!==true||!/^[a-f0-9]{32}$/.test(account)||typeof token!=='string'||token.length<20||token.length>4096||!uuid(db))deny();
 verify(dir,source,tree,lock,digest);
 const base='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+worker;
 const get=async suffix=>{const r=await transport(base+suffix,{method:'GET',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(15000)});if(r.status!==200||r.redirected)deny();const body=await r.text();if(body.length>262144)deny();const j=JSON.parse(body);if(j.success!==true||!j.result)deny();return j.result;};
 if(!checkedTarget(await get('/settings'),await get('/subdomain'),db)||!disabledTriggers(await get('/script-settings'),await get('/schedules')))deny();
 const prior=await get('/deployments');if(!Array.isArray(prior.deployments)||prior.deployments.length===0)deny();
 const state=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-deploy-'));try{
  const config=path.join(state,'wrangler.json');fs.writeFileSync(config,JSON.stringify(makeConfig(dir,db)),{flag:'wx',mode:0o600});
  const r=execute(path.resolve('node_modules/.bin/wrangler'),['deploy','--no-bundle','--config',config,'--message','pcc-verified-'+source],{env:{PATH:process.env.PATH,HOME:state,TMPDIR:state,CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false',CLOUDFLARE_INCLUDE_PROCESS_ENV:'false',CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token},encoding:'utf8',maxBuffer:512*1024,timeout:180000});
  if(r.status!==0)deny();
  const matches=[...(r.stdout??'').matchAll(/Current Version ID:\s*([a-f0-9-]{36})/g)];if(matches.length!==1||!uuid(matches[0][1]))deny();
  if(!checkedTarget(await get('/settings'),await get('/subdomain'),db)||!disabledTriggers(await get('/script-settings'),await get('/schedules')))deny();
  const after=await get('/deployments'),active=after.deployments?.[0];
  if(!active||active.id===prior.deployments[0].id||active.versions?.length!==1||active.versions[0].version_id!==matches[0][1]||active.versions[0].percentage!==100)deny();
  return true;
 }finally{fs.rmSync(state,{recursive:true,force:true});}
}
if(process.argv[1]&&path.resolve(process.argv[1])===new URL(import.meta.url).pathname){
 try{const [dir,source,tree,lock,digest]=process.argv.slice(2);
  if(process.env.PCC_DISABLED_RELEASE_APPROVED!=='true')deny();
  await publish({dir,source,tree,lock,digest,account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,db:process.env.PCC_CF_D1_ID,targetsConfirmed:process.env.PCC_DISABLED_TARGETS_CONFIRMED==='true'});
  console.log('PCC_DISABLED_DEPLOYMENT_VERIFIED');
 }catch{console.error('PCC_DEPLOYMENT_UNAVAILABLE_OR_UNVERIFIED');process.exitCode=1;}
}
