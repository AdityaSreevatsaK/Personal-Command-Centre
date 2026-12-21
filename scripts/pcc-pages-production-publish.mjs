// Trusted protected master only. Never run uploaded application code with credentials.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {spawnSync,execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';import {verify} from './pcc-pages-package.mjs';
import {exactPromotion,eligibleRun} from './pcc-pages-production.mjs';
import {api as apiForGate,pinnedFiles,verifyRemote,policyNames,optionalAI,target,cloudflareReply,providerFailureCodes} from './pcc-production-schema-gate.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),project='taiyou-home',branch='release-pilot-verified',origin='https://taiyou-home.pages.dev';
const ok=(x)=>{if(!x)throw Error('PCC_PAGES_PRODUCTION_DENIED');};
const hex=x=>typeof x==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sha=b=>createHash('sha256').update(b).digest('hex');
// Cloudflare Pages deployment list: max 25/page. Keep the original 100-record
// safety bound. Unfiltered inventory avoids ambiguous filtered total_count;
// only production can be the predecessor, any exact-source attempt denies.
// No provider row details returned or logged beyond minimal internal evidence.
const historyPageSize=25,historyMax=100;
const historyCheck=(b,c='PCC_PAGES_HISTORY_INCOMPLETE')=>{if(!b)throw Error(c);};
const historyRow=x=>{
 historyCheck(uuid(x?.id)&&['production','preview'].includes(x.environment)&&x.project_name===project&&typeof x.deployment_trigger?.metadata?.commit_hash==='string'&&x.deployment_trigger.metadata.commit_hash.length<=128,'PCC_PAGES_HISTORY_MALFORMED');
 const hash=x.deployment_trigger.metadata.commit_hash;
 // The provider documents a string; production provenance must not be empty.
 historyCheck(x.environment!=='production'||hash.length>0,'PCC_PAGES_HISTORY_MALFORMED');
 return {id:x.id.toLowerCase(),environment:x.environment,commit_hash:hash.toLowerCase()};
};
function validHistory(history){
 const info=history?.result_info,rows=history?.result;
 return history?.complete===true&&Array.isArray(rows)&&Number.isSafeInteger(info?.total_count)&&info.total_count>=0&&info.total_count<=historyMax&&rows.length===info.total_count&&info.per_page===historyPageSize&&info.total_pages===Math.max(1,Math.ceil(info.total_count/historyPageSize))&&new Set(rows.map(x=>x?.id)).size===rows.length&&rows.every(x=>uuid(x.id)&&['production','preview'].includes(x.environment)&&typeof x.commit_hash==='string'&&x.commit_hash.length<=128&&(x.environment!=='production'||x.commit_hash.length>0));
}
export function newAttemptAllowed(history,priorId,source){
 return validHistory(history)&&uuid(priorId)&&hex(source)&&history.result.some(x=>x.id===priorId.toLowerCase()&&x.environment==='production')&&!history.result.some(x=>x.commit_hash===source||(x.commit_hash.length>=7&&/^[a-f0-9]+$/.test(x.commit_hash)&&source.startsWith(x.commit_hash)));
}
export async function readHistory(account,token,transport=fetch){
 historyCheck(/^[a-f0-9]{32}$/.test(account)&&typeof token==='string'&&token.length>=16&&!/[\x00-\x20\x7f]/.test(token),'PCC_CREDENTIAL_DENIED');
 const base='https://api.cloudflare.com/client/v4/accounts/'+account+'/pages/projects/'+project+'/deployments';
 async function scan(){
  let total=null,pages=null;const rows=[],ids=new Set();
  for(let page=1;page<=(pages??1);page++){
   const body=await cloudflareReply(()=>transport(base+'?per_page='+historyPageSize+'&page='+page,{headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)}));
   const info=body.result_info;
   historyCheck(Array.isArray(body.result)&&Number.isSafeInteger(info?.total_count)&&info.total_count>=0&&Number.isSafeInteger(info?.total_pages)&&info.page===page&&info.per_page===historyPageSize&&info.count===body.result.length,'PCC_PAGES_HISTORY_MALFORMED');
   historyCheck(info.total_count<=historyMax,'PCC_PAGES_HISTORY_BOUND_EXCEEDED');
   // Empty inventory never authorises a prior deployment. Accept documented
   // zero-page or single-empty-page representation only for total zero.
   const expectedPages=Math.max(1,Math.ceil(info.total_count/historyPageSize));
   historyCheck(info.total_pages===expectedPages||(info.total_count===0&&info.total_pages===0));
   if(total===null){total=info.total_count;pages=expectedPages;}
   historyCheck(info.total_count===total&&expectedPages===pages&&body.result.length===Math.min(historyPageSize,Math.max(0,total-(page-1)*historyPageSize)));
   for(const raw of body.result){const x=historyRow(raw);historyCheck(!ids.has(x.id),'PCC_PAGES_HISTORY_DUPLICATE');ids.add(x.id);rows.push(x);}
  }
  const out={complete:true,result:rows,result_info:{total_count:total,total_pages:pages,per_page:historyPageSize}};
  historyCheck(validHistory(out));return out;
 }
 const first=await scan();
 // For offset pagination, rescan all pages if more than one and require the
 // exact stable inventory/order. No automatic retry on any discrepancy.
 if(first.result_info.total_pages>1){const second=await scan();historyCheck(JSON.stringify(first)===JSON.stringify(second),'PCC_PAGES_HISTORY_CHANGED');}
 return first;
}
// Initial catch-up only from the exact owner-verified dashboard; the normal
// protected predecessor rule remains mandatory for every automatic push.
export function initialCatchup(prior,parent,event,stage){return prior!==parent&&prior==='ab2474197fa163ec3348f6fb4ce3ebfd136ad0abd04e2c869079a4e7f756baa8'&&event==='workflow_dispatch'&&[9,10].includes(stage);}
async function main(){
 const [pkg,source,parent,tree,lock,migrationDir,stageText,sameSchema]=process.argv.slice(2),account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN,db=process.env.PCC_PAGES_D1_ID;
 ok(hex(source)&&hex(parent)&&source!==parent&&hex(tree)&&/^[a-f0-9]{64}$/.test(lock)&&/^[a-f0-9]{32}$/.test(account)&&uuid(db)&&typeof token==='string'&&token.length>=20);
 const stage=Number(stageText);ok([7,8,9,10].includes(stage)&&['yes','no'].includes(sameSchema));
 const files=pinnedFiles(migrationDir,stage),readToken=process.env.PCC_D1_READ_TOKEN;
 ok(typeof readToken==='string'&&readToken!==token);
 const liveSchema=()=>verifyRemote({stage,files,db,pagesRequest:apiForGate(account,token),d1Request:apiForGate(account,readToken)});
 const gh=endpoint=>JSON.parse(execFileSync('gh',['api','repos/AdityaSreevatsaK/Personal-Command-Centre/'+endpoint],{encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:4*1024*1024,timeout:30000}));
 const policy=JSON.parse(fs.readFileSync(path.join(root,'config/pcc-disabled-release-policy.json'),'utf8')),control=process.env.CONTROL;
 const currentPromotion=()=>ok(exactPromotion(policy,gh('branches/master'),gh('branches/'+branch),gh('git/commits/'+source),gh('pulls/'+policy.releasePR),control)&&policy.tree===tree&&policy.lock===lock&&policy.releaseParent===parent&&eligibleRun(gh('actions/runs/'+process.env.VERIFY_RUN),source,'.github/workflows/pcc-verify-release.yml')&&eligibleRun(gh('actions/runs/'+process.env.SECURITY_RUN),source,'.github/workflows/pcc-release-codeql.yml'));
 currentPromotion();
 const base='https://api.cloudflare.com/client/v4/accounts/'+account+'/pages/projects/'+project;
 async function api(suffix='',method='GET'){const j=await cloudflareReply(()=>fetch(base+suffix,{method,redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(20000)}));ok(j.result&&typeof j.result==='object');return j.result;}
 function config(p){const prod=p.deployment_configs?.production,preview=p.deployment_configs?.preview;
  ok((p.source==null||(typeof p.source==='object'&&Object.keys(p.source).length===0))&&p.name===project&&p.subdomain===project+'.pages.dev'&&p.production_branch===branch&&/^2025-12-01(?:T00:00:00(?:\.000)?Z)?$/.test(prod?.compatibility_date)&&JSON.stringify(prod.compatibility_flags)==='["fetch_redirect_error"]'&&prod.fail_open===false&&preview&&Object.keys(preview.env_vars??{}).length===0&&Object.keys(preview.d1_databases??{}).length===0);
  ok(Object.keys(prod.d1_databases??{}).length===1&&prod.d1_databases.DB?.id===db);
  target(p,db,policyNames(stage),optionalAI(stage));const names=Object.keys(prod.env_vars??{}).sort();
  return JSON.stringify([p.id,p.name,p.subdomain,p.production_branch,prod.compatibility_date,prod.compatibility_flags,prod.fail_open,db,names]);}
 function deployment(p){const d=p.canonical_deployment,t=d?.deployment_trigger?.metadata;ok(uuid(d?.id)&&d.environment==='production'&&d.latest_stage?.status==='success'&&t?.branch===branch&&hex(t.commit_hash));return {id:d.id,sha:t.commit_hash};}
 async function smoke(assetPaths=[]){const opts={redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)};
  const root=await fetch(origin+'/',opts);ok(root.status===200&&(await root.text()).includes('Sign in'));
  const meta=await fetch(origin+'/.well-known/oauth-cimd',opts);ok(meta.status===200);const j=await meta.json();ok(j.client_id===origin+'/.well-known/oauth-cimd'&&JSON.stringify(j.redirect_uris)===JSON.stringify([origin+'/api/v1/auth/callback'])&&j.token_endpoint_auth_method==='none');
  for(const endpoint of ['/api/v1/auth/session','/api/v1/me']){const denied=await fetch(origin+endpoint,opts);ok(denied.status===401||denied.status===403);if(denied.body)await denied.body.cancel();}
  for(const assetPath of assetPaths){const asset=await fetch(origin+'/'+assetPath,opts);ok([401,403].includes(asset.status));if(asset.body)await asset.body.cancel();}
  const worker=await fetch(origin+'/_worker.js',opts);ok([401,403,404].includes(worker.status));if(worker.body)await worker.body.cancel();}
 const raw=fs.readFileSync(path.join(pkg,'manifest.json')),manifest=sha(raw);verify(pkg,source,tree,lock,manifest);const assetPaths=JSON.parse(raw.toString('utf8')).files.filter(x=>x.path.startsWith('assets/')).map(x=>x.path);ok(assetPaths.length>0);
 await liveSchema();
 const before=await api(),fingerprint=config(before),prior=deployment(before);ok(before.latest_deployment?.id===prior.id);
 if(prior.sha===source){await smoke(assetPaths);console.log('PCC_PAGES_ALREADY_CURRENT');return;}
 const catchup=initialCatchup(prior.sha,parent,process.env.GITHUB_EVENT_NAME,stage);ok(prior.sha===parent||catchup);
 ok(sameSchema==='yes'||process.env.GITHUB_EVENT_NAME==='workflow_dispatch');
 historyCheck(newAttemptAllowed(await readHistory(account,token),prior.id,source),'PCC_PRIOR_ATTEMPT_DENIED');
 await liveSchema();currentPromotion();
 const justBefore=await api();ok(config(justBefore)===fingerprint&&justBefore.canonical_deployment?.id===prior.id&&justBefore.latest_deployment?.id===prior.id);
 const cmd=path.join(root,'node_modules','wrangler','bin','wrangler.js');ok(JSON.parse(fs.readFileSync(path.join(root,'node_modules','wrangler','package.json'),'utf8')).version==='4.173.1');
 // No source scripts, arbitrary command, provider output, shell tracing or token argument.
 const env={PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.RUNNER_TEMP,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token,CI:'true',WRANGLER_SEND_METRICS:'false'};
 const result=spawnSync(process.execPath,[cmd,'pages','deploy',path.join(pkg,'site'),'--project-name',project,'--branch',branch,'--no-bundle','--commit-hash',source],{cwd:pkg,env,stdio:'ignore',timeout:180000});
 // Lost/ambiguous acknowledgement never triggers a second upload or blind rollback.
 if(result.status!==0||result.error)throw Error('PCC_PAGES_UPLOAD_UNCONFIRMED');
 let current=null;for(let i=0;i<12;i++){const p=await api();ok(config(p)===fingerprint);const d=deployment(p);if(d.sha===source&&d.id!==prior.id&&p.latest_deployment?.id===d.id){current=d;break;}ok(d.id===prior.id&&d.sha===prior.sha);await sleep(5000);}
 ok(current);
 try{await liveSchema();await smoke(assetPaths);console.log('PCC_PAGES_PRODUCTION_VERIFIED');}
 catch{
  // Code-only rollback only after positive exact current deployment confirmation;
  // no migration/config rollback or action on a concurrent/unknown deployment.
  if(catchup||sameSchema!=='yes')throw Error('PCC_SCHEMA_CHANGED_ROLLBACK_DENIED');
  const p=await api();ok(config(p)===fingerprint);const d=deployment(p);ok(p.latest_deployment?.id===d.id&&d.id===current.id&&d.sha===source);
  await liveSchema();currentPromotion();
  const last=await api();ok(config(last)===fingerprint&&last.canonical_deployment?.id===current.id&&last.latest_deployment?.id===current.id);
  await api('/deployments/'+prior.id+'/rollback','POST');
  const restored=await api();ok(config(restored)===fingerprint&&deployment(restored).sha===prior.sha);await smoke();
  console.error('PCC_PAGES_ROLLED_BACK');process.exitCode=1;
 }
}
export const historyFailureCodes=Object.freeze(["PCC_PAGES_HISTORY_INCOMPLETE","PCC_PAGES_HISTORY_MALFORMED","PCC_PAGES_HISTORY_BOUND_EXCEEDED","PCC_PAGES_HISTORY_DUPLICATE","PCC_PAGES_HISTORY_CHANGED","PCC_PRIOR_ATTEMPT_DENIED"]);
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{const codes=new Set([...providerFailureCodes,...historyFailureCodes,'PCC_PAGES_PRODUCTION_DENIED','PCC_PAGES_UPLOAD_UNCONFIRMED','PCC_SCHEMA_CHANGED_ROLLBACK_DENIED']);console.error('PCC_PAGES_RELEASE_STOPPED_RECONCILE code='+(codes.has(e?.message)?e.message:'PCC_UNCLASSIFIED_FAILURE'));process.exitCode=1;});
