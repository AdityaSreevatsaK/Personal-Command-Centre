// Restricted existing-worker deployment only. The workflow must establish
// protected refs, successful verify/CodeQL and artifact identity first. No
// secret/config renewal, route activation, database writes, or resource creation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {verify,makeConfig} from './pcc-release-package.mjs';
import {inspectScopedTarget,uuid} from './pcc-release-target.mjs';
const deny=()=>{throw Error('PCC_DEPLOY_DENIED');};
export async function publish({dir,source,tree,lock,digest,account,token,db,targetsConfirmed=false,transport=fetch,execute=spawnSync}){
 if(targetsConfirmed!==true||!/^[a-f0-9]{32}$/.test(account)||typeof token!=='string'||token.length<20||token.length>4096||!uuid(db))deny();
 verify(dir,source,tree,lock,digest);
 const prior=await inspectScopedTarget({account,token,db,transport});if(prior.status!=='OK')deny();
 const state=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-deploy-'));try{
  const config=path.join(state,'wrangler.json');fs.writeFileSync(config,JSON.stringify(makeConfig(dir,db)),{flag:'wx',mode:0o600});
  const r=execute(path.resolve('node_modules/.bin/wrangler'),['deploy','--no-bundle','--config',config,'--message','pcc-verified-'+source],{env:{PATH:process.env.PATH,HOME:state,TMPDIR:state,CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false',CLOUDFLARE_INCLUDE_PROCESS_ENV:'false',CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token},encoding:'utf8',maxBuffer:512*1024,timeout:180000});
  if(r.status!==0)deny();
  const matches=[...(r.stdout??'').matchAll(/Current Version ID:\s*([a-f0-9-]{36})/g)];if(matches.length!==1||!uuid(matches[0][1]))deny();
  const after=await inspectScopedTarget({account,token,db,transport});
  if(after.status!=='OK'||after.active.id===prior.active.id||after.active.version!==matches[0][1])deny();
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
