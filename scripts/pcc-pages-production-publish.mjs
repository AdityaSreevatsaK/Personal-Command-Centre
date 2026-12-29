// Trusted protected master only. Never run uploaded application code with credentials.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {spawnSync,execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';import {verify,verifyBaseline} from './pcc-pages-package.mjs';
import {exactPromotion,eligibleRun,knownRepository} from './pcc-pages-production.mjs';
import {api as apiForGate,pinnedFiles,verifyRemote,policyNames,optionalPolicies,target,cloudflareReply,providerFailureCodes} from './pcc-production-schema-gate.mjs';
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
const historyHash=x=>typeof x==='string'&&/^[a-f0-9]{7,64}$/i.test(x);
const historyRow=x=>{
 const hash=x?.deployment_trigger?.metadata?.commit_hash;
 historyCheck(uuid(x?.id)&&['production','preview'].includes(x.environment)&&x.project_name===project&&historyHash(hash),'PCC_PAGES_HISTORY_MALFORMED');
 // Unknown provenance denies. Valid abbreviations are compared as prefixes.
 return {id:x.id.toLowerCase(),environment:x.environment,commit_hash:hash.toLowerCase()};
};
function validHistory(history){
 const info=history?.result_info,rows=history?.result;
 return history?.complete===true&&Array.isArray(rows)&&Number.isSafeInteger(info?.total_count)&&info.total_count>=0&&info.total_count<=historyMax&&rows.length===info.total_count&&info.per_page===historyPageSize&&info.total_pages===Math.max(1,Math.ceil(info.total_count/historyPageSize))&&new Set(rows.map(x=>typeof x?.id==='string'?x.id.toLowerCase():null)).size===rows.length&&rows.every(x=>uuid(x?.id)&&['production','preview'].includes(x.environment)&&historyHash(x.commit_hash)&&x.commit_hash===x.commit_hash.toLowerCase());
}
export function newAttemptAllowed(history,priorId,source,priorSha){
 return validHistory(history)&&uuid(priorId)&&hex(source)&&hex(priorSha)&&history.result.some(x=>x.id===priorId.toLowerCase()&&x.environment==='production'&&x.commit_hash===priorSha)&&!history.result.some(x=>x.commit_hash===source||source.startsWith(x.commit_hash));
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
export const postflightCodes=Object.freeze(['PCC_POSTFLIGHT_SCHEMA','PCC_POSTFLIGHT_ROOT','PCC_POSTFLIGHT_CIMD','PCC_POSTFLIGHT_SESSION','PCC_POSTFLIGHT_ME','PCC_POSTFLIGHT_ASSET','PCC_POSTFLIGHT_WORKER']);
async function probe(code,work){try{if(await work()!==true)throw Error();}catch{throw Error(code);}}
// Asset names come from a manifest file, so only this fixed form may reach a request.
function assetAddress(assetPath){
 if(!/^assets\/[A-Za-z0-9_-]+\.(?:js|css|svg|webp|webmanifest)$/.test(assetPath))throw Error('PCC_PAGES_PRODUCTION_DENIED');
 return '/'+assetPath;
}
export async function smokeProduction(origin,assetPaths=[],transport=fetch){
 // Each probe has its own time limit: one shared limit would have to cover every asset in turn.
 const get=path=>transport(origin+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
 const status=async(path,allowed)=>{const r=await get(path);const valid=allowed.includes(r.status);if(r.body)await r.body.cancel();return valid;};
 await probe('PCC_POSTFLIGHT_ROOT',async()=>{const r=await get('/');return r.status===200&&(await r.text()).includes('Sign in');});
 await probe('PCC_POSTFLIGHT_CIMD',async()=>{const r=await get('/.well-known/oauth-cimd');if(r.status!==200)return false;const j=await r.json();return j.client_id===origin+'/.well-known/oauth-cimd'&&JSON.stringify(j.redirect_uris)===JSON.stringify([origin+'/api/v1/auth/callback'])&&j.token_endpoint_auth_method==='none';});
 await probe('PCC_POSTFLIGHT_SESSION',()=>status('/api/v1/auth/session',[401,403]));
 await probe('PCC_POSTFLIGHT_ME',()=>status('/api/v1/me',[401,403]));
 for(const assetPath of assetPaths)await probe('PCC_POSTFLIGHT_ASSET',()=>status(assetAddress(assetPath),[401,403]));
 await probe('PCC_POSTFLIGHT_WORKER',()=>status('/_worker.js',[401,403,404]));
}
// One-incident forward recovery only. Protected control must independently pin
// actual reconciled provider identities and a known, corrected failure. No active
// recovery authorization is supplied by this change.
export const pr68Incident=Object.freeze({
 restored:'86ca3cfcbccd2b8be8a38f5320727a6a60471669de1ee8f1198290d80d94e0dd',
 failed:'bead8a9cd04a05562d1744a4c854e279de30e1d9d56dd8ef211a8b5c42350ae9',
 failedTree:'cf15ede8aefe7153cb46962fdf859b5b2060a353309f46a8d3927aa02bd91438',
 restoredTree:'31f087b40d4089fb718d0dbb5a6eae6da88417720158066623dbeda2fc6e859e',
 restoredManifestDigest:'b8e9f462067007d27c8034bc8e6735f7b3467279775faf0b82a93a268829c0d7',
 restoredLock:'d5b928830d8d0812d9ee4fa5679f6f5d87f9718101fa17eaeeda44d0c40a26b5'
});
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function recoveryHistoryDigest(history){
 return validHistory(history)?sha(JSON.stringify(history.result)):null;
}
// Exact previously verified immutable package manifest, no credentialed rebuild.
// The manifest digest was recorded by prior Verify50862584981/job156988078814.
export function priorManifestAssets(raw,expectedDigest=pr68Incident.restoredManifestDigest){
 if(typeof raw!=='string'||raw.length>8192||sha(raw)!==expectedDigest)return null;
 try{
  const m=JSON.parse(raw);
  if(m.version!==1||m.target!=='pages'||m.source!==pr68Incident.restored||m.tree!==pr68Incident.restoredTree||m.lock!==pr68Incident.restoredLock||
   !Array.isArray(m.files)||m.files.length<4||m.files.length>32||new Set(m.files.map(f=>f.path)).size!==m.files.length||
   !m.files.every(f=>f&&typeof f.path==='string'&&Number.isSafeInteger(f.size)&&f.size>0&&digest(f.sha256)))return null;
  const names=m.files.map(f=>f.path),assets=names.filter(x=>x.startsWith('assets/'));
  if(!['_worker.js','_routes.json','index.html'].every(x=>names.includes(x))||names.length!==assets.length+3||
   !assets.some(x=>/^assets\/[A-Za-z0-9_-]+\.js$/.test(x))||
   !assets.every(x=>/^assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(x)||['assets/taiyou-sun-dark.webp','assets/taiyou-sun-light.webp','assets/taiyou-favicon-transparent-dark.svg','assets/taiyou-favicon-transparent-light.svg','assets/pcc-scene-dawn.webp','assets/pcc-scene-day.webp','assets/pcc-scene-dusk.webp','assets/pcc-scene-night.webp','assets/pcc-scene-night-phone.webp','assets/pcc-moon.webp','assets/pcc-weather-clouds.webp','assets/pcc-weather-deck.webp','assets/pcc-weather-mist.webp','assets/pcc-scene-dawn-v2.webp','assets/pcc-scene-dusk-v2.webp','assets/pcc-scene-night-v2.webp','assets/pcc-scene-night-phone-v2.webp'].includes(x)))return null;
  return assets;
 }catch{return null;}
}
export function recoveryWindow(a,now){
 return Number.isSafeInteger(now)&&Number.isSafeInteger(a?.approvedAtMs)&&Number.isSafeInteger(a?.expiresAtMs)&&
  a.approvedAtMs<=now&&now<a.expiresAtMs&&a.expiresAtMs-a.approvedAtMs<=86400000;
}
// Independently observed owner evidence (S00 e3620c82). No raw provider IDs or private records.
export const pr68OwnerEvidence=Object.freeze({
 evidenceDigest:'ab4ab6de50c85e62fe6c5d7260ff3e59f81fff124c231206e5526ef894fc2757',
 configDigest:'904e358cc71eeb249069499914aeed54a2cb3d44a4e1a3bb9c39d86446543725',
 restoredIdDigest:'8e4c70ba9d50ab8dfc8d69d2669015eb50a42b35bc14b84dbdfe26657516a885',
 failedIdDigest:'5c6ced8434b18fe3455075e6ec8e3ee124549421dc50164c754ea89420eff40e',
 historyDigest:'82c5d49926b92b34586cba3ff6a0bde3ecd5d1ce659e1b1c2f339d555893874c',
 latestRole:'failed',historyCount:8
});
// The package verifier has already checked every actual deployed file against
// the new manifest. Compare the complete ordered path/size/SHA256 triples to
// the independently pinned immutable prior manifest, not just JS or assets.
export function baselinePayloadMatches(priorRaw,candidateRaw,source,tree,lock,expectedPriorDigest=pr68Incident.restoredManifestDigest){
 if(!priorManifestAssets(priorRaw,expectedPriorDigest)||typeof candidateRaw!=='string'||candidateRaw.length>8192||
  !hex(source)||[pr68Incident.restored,pr68Incident.failed].includes(source)||!hex(tree)||tree===pr68Incident.failedTree||lock!==pr68Incident.restoredLock)return false;
 try{
  const old=JSON.parse(priorRaw),next=JSON.parse(candidateRaw);
  if(Object.keys(next).length!==6||next.version!==1||next.target!=='pages'||next.source!==source||next.tree!==tree||next.lock!==lock||!Array.isArray(next.files)||next.files.length!==old.files.length)return false;
  return next.files.every((f,i)=>f&&Object.keys(f).length===3&&f.path===old.files[i].path&&f.size===old.files[i].size&&f.sha256===old.files[i].sha256);
 }catch{return false;}
}
export function knownGoodBaselineAllowed(a,{source,tree,lock,manifestRaw,configDigest,event,history}){
 const e=pr68OwnerEvidence;
 return a.version===2&&a.mode==='KNOWN_GOOD_BASELINE'&&a.historicalFailure==='UNKNOWN'&&event==='workflow_dispatch'&&
  a.candidateSource===source&&a.candidateTree===tree&&a.candidateLock===lock&&digest(a.candidateManifestDigest)&&typeof manifestRaw==='string'&&sha(manifestRaw)===a.candidateManifestDigest&&
  digest(a.acceptanceCommit)&&digest(a.clearanceCommit)&&a.configDigest===configDigest&&configDigest===e.configDigest&&
  a.evidenceDigest===e.evidenceDigest&&a.restoredIdDigest===e.restoredIdDigest&&a.failedIdDigest===e.failedIdDigest&&a.historyDigest===e.historyDigest&&a.latestRole===e.latestRole&&history?.result?.length===e.historyCount&&
  a.priorManifestDigest===pr68Incident.restoredManifestDigest;
}
export function exactlyOneNewProduction(history,after,source,currentId){
 if(!validHistory(history)||!validHistory(after)||!uuid(currentId)||!hex(source)||after.result.length!==history.result.length+1)return false;
 const fresh=after.result.filter(x=>x.commit_hash===source||source.startsWith(x.commit_hash));
 return fresh.length===1&&fresh[0].commit_hash===source&&fresh[0].id===currentId.toLowerCase()&&fresh[0].environment==='production'&&JSON.stringify(after.result.filter(x=>x.id!==currentId.toLowerCase()))===JSON.stringify(history.result);
}
export function pr68RecoveryAllowed({policy,source,parent,tree,stage,sameSchema,prior,latest,history,restoredSchemaEqual,failedCommit,now=Date.now(),priorManifestVerified=false,baselineVerified=false,lock,manifestRaw,configDigest,event}){
 const a=policy?.recovery, i=pr68Incident;
 const baseline=a?.mode==='KNOWN_GOOD_BASELINE';
 const common=['version','incidentRun','restored','failed','restoredIdDigest','failedIdDigest','latestRole','historyDigest','evidenceDigest','clearanceCommit','approvedAtMs','expiresAtMs'];
 const fields=baseline?[...common,'mode','historicalFailure','candidateSource','candidateTree','candidateLock','candidateManifestDigest','configDigest','acceptanceCommit','priorManifestDigest']:[...common,'failureCode','priorManifest'];
 if(!a||Object.keys(a).length!==fields.length||!fields.every(k=>Object.hasOwn(a,k))||
  !recoveryWindow(a,now)||priorManifestVerified!==true||a.incidentRun!==50868158289||a.restored!==i.restored||a.failed!==i.failed||
  ![a.restoredIdDigest,a.failedIdDigest,a.historyDigest,a.evidenceDigest,a.clearanceCommit].every(digest)||
  a.restoredIdDigest===a.failedIdDigest||!['restored','failed'].includes(a.latestRole)||
  !(baseline?baselineVerified===true&&knownGoodBaselineAllowed(a,{source,tree,lock,manifestRaw,configDigest,event,history}):a.version===1&&postflightCodes.includes(a.failureCode))||policy.base!==i.restored||policy.releaseParent!==i.failed||
  parent!==i.failed||policy.tree!==tree||!hex(tree)||tree===i.failedTree||!hex(source)||[i.restored,i.failed].includes(source)||
  stage!==9||sameSchema!=='yes'||restoredSchemaEqual!==true||
  failedCommit?.sha!==i.failed||failedCommit.tree?.sha!==i.failedTree||failedCommit.parents?.[0]?.sha!==i.restored||
  !prior||prior.sha!==i.restored||!uuid(prior.id)||sha(prior.id.toLowerCase())!==a.restoredIdDigest||
  !latest||!uuid(latest.id)||latest.environment!=='production'||latest.latest_stage?.status!=='success'||
  latest.deployment_trigger?.metadata?.branch!==branch||!validHistory(history)||
  recoveryHistoryDigest(history)!==a.historyDigest||!newAttemptAllowed(history,prior.id,source,prior.sha))return false;
 const match=h=>history.result.filter(x=>x.commit_hash===h||h.startsWith(x.commit_hash));
 const old=match(i.restored),bad=match(i.failed);
 if(old.length!==1||old[0].commit_hash!==i.restored||old[0].environment!=='production'||old[0].id!==prior.id.toLowerCase()||
  bad.length!==1||bad[0].commit_hash!==i.failed||bad[0].environment!=='production'||sha(bad[0].id)!==a.failedIdDigest)return false;
 const expected=a.latestRole==='restored'?old[0]:bad[0];
 return latest.id.toLowerCase()===expected.id&&latest.deployment_trigger.metadata.commit_hash===expected.commit_hash;
}
async function main(){
 const [pkg,source,parent,tree,lock,migrationDir,stageText,sameSchema]=process.argv.slice(2),account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN,db=process.env.PCC_PAGES_D1_ID;
 ok(hex(source)&&hex(parent)&&source!==parent&&hex(tree)&&/^[a-f0-9]{64}$/.test(lock)&&/^[a-f0-9]{32}$/.test(account)&&uuid(db)&&typeof token==='string'&&token.length>=20);
 const stage=Number(stageText);ok([7,8,9,10].includes(stage)&&['yes','no'].includes(sameSchema));
 const files=pinnedFiles(migrationDir,stage),readToken=process.env.PCC_D1_READ_TOKEN;
 ok(typeof readToken==='string'&&readToken!==token);
 const liveSchema=()=>verifyRemote({stage,files,db,pagesRequest:apiForGate(account,token),d1Request:apiForGate(account,readToken)});
 const repo=process.env.GITHUB_REPOSITORY;ok(knownRepository(repo));
 const gh=endpoint=>JSON.parse(execFileSync('gh',['api','repos/'+repo+'/'+endpoint],{encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:4*1024*1024,timeout:30000}));
 const policy=JSON.parse(fs.readFileSync(path.join(root,'config/pcc-disabled-release-policy.json'),'utf8')),control=process.env.CONTROL;
 const currentPromotion=()=>ok(exactPromotion(policy,gh('branches/master'),gh('branches/'+branch),gh('git/commits/'+source),gh('pulls/'+policy.releasePR),control)&&policy.tree===tree&&policy.lock===lock&&policy.releaseParent===parent&&eligibleRun(gh('actions/runs/'+process.env.VERIFY_RUN),source,'.github/workflows/pcc-verify-release.yml')&&eligibleRun(gh('actions/runs/'+process.env.SECURITY_RUN),source,'.github/workflows/pcc-release-codeql.yml'));
 currentPromotion();
 if(Object.hasOwn(policy,'recoveryPreparation'))throw Error('PCC_BASELINE_NOT_AUTHORIZED');
 const base='https://api.cloudflare.com/client/v4/accounts/'+account+'/pages/projects/'+project;
 async function api(suffix='',method='GET'){const j=await cloudflareReply(()=>fetch(base+suffix,{method,redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(20000)}));ok(j.result&&typeof j.result==='object');return j.result;}
 function config(p){const prod=p.deployment_configs?.production,preview=p.deployment_configs?.preview;
  ok((p.source==null||(typeof p.source==='object'&&Object.keys(p.source).length===0))&&p.name===project&&p.subdomain===project+'.pages.dev'&&p.production_branch===branch&&/^2025-12-01(?:T00:00:00(?:\.000)?Z)?$/.test(prod?.compatibility_date)&&JSON.stringify(prod.compatibility_flags)==='["fetch_redirect_error"]'&&prod.fail_open===false&&preview&&Object.keys(preview.env_vars??{}).length===0&&Object.keys(preview.d1_databases??{}).length===0);
  ok(Object.keys(prod.d1_databases??{}).length===1&&prod.d1_databases.DB?.id===db);
  target(p,db,policyNames(stage),optionalPolicies(stage));const names=Object.keys(prod.env_vars??{}).sort();
  return JSON.stringify([p.id,p.name,p.subdomain,p.production_branch,prod.compatibility_date,prod.compatibility_flags,prod.fail_open,db,names]);}
 function deployment(p){const d=p.canonical_deployment,t=d?.deployment_trigger?.metadata;ok(uuid(d?.id)&&d.environment==='production'&&d.latest_stage?.status==='success'&&t?.branch===branch&&hex(t.commit_hash));return {id:d.id,sha:t.commit_hash};}
 const smoke=assetPaths=>smokeProduction(origin,assetPaths);
 const raw=fs.readFileSync(path.join(pkg,'manifest.json')),manifest=sha(raw);verify(pkg,source,tree,lock,manifest);const assetPaths=JSON.parse(raw.toString('utf8')).files.filter(x=>x.path.startsWith('assets/')).map(x=>x.path);ok(assetPaths.length>0);
 // Refuse an address the live check could not request before anything is uploaded.
 assetPaths.forEach(assetAddress);
 await liveSchema();
 const before=await api(),fingerprint=config(before),prior=deployment(before);
 if(prior.sha===source){if(Object.hasOwn(policy,'recovery'))throw Error('PCC_PRIOR_ATTEMPT_DENIED');ok(before.latest_deployment?.id===prior.id);await smoke(assetPaths);console.log('PCC_PAGES_ALREADY_CURRENT');return;}
 const catchup=initialCatchup(prior.sha,parent,process.env.GITHUB_EVENT_NAME,stage);
 const history=await readHistory(account,token);
 let recovery=false,priorAssets=null,baselineVerified=false;
 if(Object.hasOwn(policy,'recovery')){
  const baseline=policy.recovery?.mode==='KNOWN_GOOD_BASELINE';
  const priorManifest=baseline?verifyBaseline(pkg,source,tree,lock):policy.recovery?.priorManifest;
  priorAssets=priorManifestAssets(priorManifest);baselineVerified=baseline&&priorAssets!==null;
  if(!priorAssets)throw Error('PCC_PR68_RECOVERY_DENIED');
  let restoredSchemaEqual=false;
  try{execFileSync('git',['-C',root,'diff','--quiet',pr68Incident.restored,source,'--','migrations/'],{stdio:'ignore',timeout:30000});restoredSchemaEqual=true;}catch{}
  recovery=pr68RecoveryAllowed({policy,source,parent,tree,stage,sameSchema,prior,latest:before.latest_deployment,history,restoredSchemaEqual,failedCommit:gh('git/commits/'+pr68Incident.failed),priorManifestVerified:priorAssets!==null,baselineVerified,lock,manifestRaw:raw.toString('utf8'),configDigest:sha(fingerprint),event:process.env.GITHUB_EVENT_NAME});
  if(!recovery)throw Error('PCC_PR68_RECOVERY_DENIED');
  await smoke(priorAssets);
 }else ok(before.latest_deployment?.id===prior.id&&(prior.sha===parent||catchup));
 ok(sameSchema==='yes'||process.env.GITHUB_EVENT_NAME==='workflow_dispatch');
 historyCheck(newAttemptAllowed(history,prior.id,source,prior.sha),'PCC_PRIOR_ATTEMPT_DENIED');
 await liveSchema();currentPromotion();
 if(recovery)historyCheck(recoveryHistoryDigest(await readHistory(account,token))===policy.recovery.historyDigest,'PCC_PAGES_HISTORY_CHANGED');
 const justBefore=await api();ok(config(justBefore)===fingerprint&&justBefore.canonical_deployment?.id===prior.id&&justBefore.latest_deployment?.id===before.latest_deployment?.id);
 if(recovery)ok(pr68RecoveryAllowed({policy,source,parent,tree,stage,sameSchema,prior:deployment(justBefore),latest:justBefore.latest_deployment,history,restoredSchemaEqual:true,failedCommit:gh('git/commits/'+pr68Incident.failed),priorManifestVerified:priorAssets!==null,baselineVerified,lock,manifestRaw:raw.toString('utf8'),configDigest:sha(config(justBefore)),event:process.env.GITHUB_EVENT_NAME}));
 const cmd=path.join(root,'node_modules','wrangler','bin','wrangler.js');ok(JSON.parse(fs.readFileSync(path.join(root,'node_modules','wrangler','package.json'),'utf8')).version==='4.173.1');
 // No source scripts, arbitrary command, provider output, shell tracing or token argument.
 const env={PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.RUNNER_TEMP,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token,CI:'true',WRANGLER_SEND_METRICS:'false'};
 if(recovery){currentPromotion();ok(recoveryWindow(policy.recovery,Date.now()));}
 const result=spawnSync(process.execPath,[cmd,'pages','deploy',path.join(pkg,'site'),'--project-name',project,'--branch',branch,'--no-bundle','--commit-hash',source],{cwd:pkg,env,stdio:'ignore',timeout:180000});
 // Lost/ambiguous acknowledgement never triggers a second upload or blind rollback.
 if(result.status!==0||result.error)throw Error('PCC_PAGES_UPLOAD_UNCONFIRMED');
 let current=null;for(let i=0;i<12;i++){const p=await api();ok(config(p)===fingerprint);const d=deployment(p);if(d.sha===source&&d.id!==prior.id&&p.latest_deployment?.id===d.id){current=d;break;}ok(d.id===prior.id&&d.sha===prior.sha);await sleep(5000);}
 ok(current);
 try{await probe('PCC_POSTFLIGHT_SCHEMA',liveSchema);await smoke(assetPaths);}
 catch(e){
  console.error('PCC_PAGES_POSTFLIGHT_FAILED code='+(postflightCodes.includes(e?.message)?e.message:'PCC_POSTFLIGHT_UNKNOWN'));
  // Code-only rollback only after positive exact current deployment confirmation;
  // no migration/config rollback or action on a concurrent/unknown deployment.
  if(catchup||sameSchema!=='yes')throw Error('PCC_SCHEMA_CHANGED_ROLLBACK_DENIED');
  const p=await api();ok(config(p)===fingerprint);const d=deployment(p);ok(p.latest_deployment?.id===d.id&&d.id===current.id&&d.sha===source);
  await liveSchema();currentPromotion();
  const last=await api();ok(config(last)===fingerprint&&last.canonical_deployment?.id===current.id&&last.latest_deployment?.id===current.id);
  await api('/deployments/'+prior.id+'/rollback','POST');
  const restored=await api();ok(config(restored)===fingerprint&&deployment(restored).sha===prior.sha);
  if(recovery){
   // Do not claim recovery rollback verified unless the exact restored ID and
   // the complete prior asset contract, schema, history and refs are confirmed.
   ok(deployment(restored).id===prior.id);
   await liveSchema();currentPromotion();
   const afterHistory=await readHistory(account,token);
   const old=afterHistory.result.filter(x=>x.commit_hash===prior.sha||prior.sha.startsWith(x.commit_hash));
   const attempted=afterHistory.result.filter(x=>x.commit_hash===source||source.startsWith(x.commit_hash));
   ok(old.length===1&&old[0].commit_hash===prior.sha&&old[0].id===prior.id.toLowerCase()&&old[0].environment==='production'&&attempted.length===1&&attempted[0].commit_hash===source&&attempted[0].id===current.id.toLowerCase()&&attempted[0].environment==='production');
   ok(JSON.stringify(afterHistory.result.filter(x=>x.id!==current.id.toLowerCase()))===JSON.stringify(history.result));
   const latest=restored.latest_deployment;
   ok(latest?.environment==='production'&&latest.latest_stage?.status==='success'&&latest.deployment_trigger?.metadata?.branch===branch&&((latest.id===prior.id&&latest.deployment_trigger.metadata.commit_hash===prior.sha)||(latest.id===current.id&&latest.deployment_trigger.metadata.commit_hash===source)));
   await smoke(priorAssets);
   const final=await api();ok(config(final)===fingerprint&&deployment(final).id===prior.id&&deployment(final).sha===prior.sha&&final.latest_deployment?.id===latest.id);
   await liveSchema();currentPromotion();
  }else await smoke();
  console.error('PCC_PAGES_ROLLED_BACK');process.exitCode=1;return;
 }
 // A successful smoke is not publication evidence until the exact new identity,
 // stable prior+one history, unchanged schema/config and current promotion are rechecked.
 // Unknown post-success evidence stops without initiating another rollback or upload.
 if(recovery){
  await liveSchema();
  const afterHistory=await readHistory(account,token);ok(exactlyOneNewProduction(history,afterHistory,source,current.id));
  const final=await api();ok(config(final)===fingerprint&&deployment(final).id===current.id&&deployment(final).sha===source&&final.latest_deployment?.id===current.id&&final.latest_deployment?.environment==='production'&&final.latest_deployment?.latest_stage?.status==='success'&&final.latest_deployment?.deployment_trigger?.metadata?.branch===branch&&final.latest_deployment?.deployment_trigger?.metadata?.commit_hash===source);
  currentPromotion();
 }
 console.log('PCC_PAGES_PRODUCTION_VERIFIED');
}
export const historyFailureCodes=Object.freeze(["PCC_PAGES_HISTORY_INCOMPLETE","PCC_PAGES_HISTORY_MALFORMED","PCC_PAGES_HISTORY_BOUND_EXCEEDED","PCC_PAGES_HISTORY_DUPLICATE","PCC_PAGES_HISTORY_CHANGED","PCC_PRIOR_ATTEMPT_DENIED"]);
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{const codes=new Set([...providerFailureCodes,...historyFailureCodes,...postflightCodes,'PCC_PAGES_PRODUCTION_DENIED','PCC_PAGES_UPLOAD_UNCONFIRMED','PCC_SCHEMA_CHANGED_ROLLBACK_DENIED','PCC_PR68_RECOVERY_DENIED','PCC_BASELINE_PAYLOAD_MISMATCH','PCC_BASELINE_NOT_AUTHORIZED']);console.error('PCC_PAGES_RELEASE_STOPPED_RECONCILE code='+(codes.has(e?.message)?e.message:'PCC_UNCLASSIFIED_FAILURE'));process.exitCode=1;});
