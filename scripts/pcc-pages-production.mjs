// Trusted master-only Pages publisher. No PR execution with credentials.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {createHash} from 'node:crypto';import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {verify} from './pcc-pages-package.mjs';
const repo='AdityaSreevatsaK/Personal-Command-Centre',branch='release-pilot-verified',project='taiyou-home',origin='https://taiyou-home.pages.dev';
const hex=x=>typeof x==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(x),digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),sha=x=>createHash('sha256').update(x).digest('hex'),id=x=>Number.isSafeInteger(x)&&x>0;
const requireOk=(x,code)=>{if(!x)throw Error(code);};
const deny=()=>{throw Error('PCC_PAGES_DEPLOY_DENIED');};
const verifyPath='.github/workflows/pcc-verify-release.yml',securityPath='.github/workflows/pcc-release-codeql.yml';
export function eligibleRun(run,source,workflow){return !!run&&id(run.id)&&run.repository?.full_name===repo&&run.head_repository?.full_name===repo&&run.head_sha===source&&run.head_branch===branch&&run.event==='push'&&run.path===workflow&&run.status==='completed'&&run.conclusion==='success';}
export function exactPromotion(p,master,release,commit,pr,control){
 return p?.target==='pages'&&p.version===2&&hex(control)&&master?.protected===true&&master.commit?.sha===control&&release?.protected===true&&hex(release.commit?.sha)&&hex(p.source)&&hex(p.releaseParent)&&p.source!==p.releaseParent&&hex(p.tree)&&digest(p.lock)&&id(p.releasePR)&&pr?.number===p.releasePR&&pr.merged===true&&pr.merge_commit_sha===release.commit.sha&&pr.head?.sha===p.source&&pr.head?.repo?.full_name===repo&&pr.base?.ref===branch&&pr.base?.repo?.full_name===repo&&commit?.sha===release.commit.sha&&commit.tree?.sha===p.tree&&JSON.stringify(commit.parents?.map(x=>x.sha))===JSON.stringify([p.releaseParent,p.source]);
}
export function selectArtifact(list,run,source){
 if(!Array.isArray(list)||!eligibleRun(run,source,verifyPath))return null;
 const matches=list.filter(a=>a.name==='pcc-reviewed-pages-package');
 if(matches.length!==1)return null;
 const a=matches[0];return id(a.id)&&a.expired===false&&a.size_in_bytes>0&&a.size_in_bytes<=10*1024*1024&&/^sha256:[a-f0-9]{64}$/.test(a.digest??'')&&a.workflow_run?.id===run.id&&a.workflow_run?.head_sha===source&&a.workflow_run?.head_branch===branch?a:null;
}
export function migrationFingerprint(entries){
 const sorted=[...entries].sort((a,b)=>a.name.localeCompare(b.name,'en'));
 requireOk(sorted.length>=2&&sorted.length<=99&&sorted.every((x,i)=>typeof x.name==='string'&&new RegExp('^'+String(i+1).padStart(4,'0')+'_[a-z0-9_]+\\.sql$').test(x.name)&&digest(x.sha256)),'PCC_SCHEMA_INVENTORY_DENIED');
 return sha(sorted.map(x=>x.name+':'+x.sha256+'\n').join(''));
}
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:30000}).trim();
const gh=endpoint=>JSON.parse(execFileSync('gh',['api','repos/'+repo+'/'+endpoint],{encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:4*1024*1024,timeout:30000}));
function schema(remoteTree){
 const dir=path.join(root,'migrations/hosted-pilot'),names=fs.readdirSync(dir).sort();
 const files=names.map(name=>{const relative='migrations/hosted-pilot/'+name,f=path.join(dir,name),stat=fs.lstatSync(f);requireOk(stat.isFile()&&!stat.isSymbolicLink(),'PCC_SCHEMA_INVENTORY_DENIED');return {name,sha256:sha(fs.readFileSync(f)),path:relative,blob:git('rev-parse','HEAD:'+relative)};});
 if(remoteTree){const list=remoteTree.tree?.filter(x=>x.type==='blob'&&x.path.startsWith('migrations/hosted-pilot/'))??[];requireOk(remoteTree.truncated===false&&list.length===files.length&&files.every(f=>list.some(x=>x.path===f.path&&x.sha===f.blob)),'PCC_SCHEMA_RELEASE_MISMATCH');}
 return migrationFingerprint(files);
}
function gate(){
 const control=process.env.GITHUB_WORKFLOW_SHA,p=JSON.parse(fs.readFileSync(path.join(root,'config/pcc-disabled-release-policy.json'),'utf8'));
 requireOk(process.env.GITHUB_REPOSITORY===repo&&process.env.GITHUB_REF==='refs/heads/master'&&hex(control)&&git('rev-parse','HEAD')===control&&process.env.PCC_PAGES_DEPLOY_ENABLED==='true','PCC_CONTROL_DENIED');
 const master=gh('branches/master'),release=gh('branches/'+branch),source=release.commit?.sha;
 requireOk(hex(source)&&id(p.releasePR),'PCC_RELEASE_DENIED');
 requireOk(exactPromotion(p,master,release,gh('git/commits/'+source),gh('pulls/'+p.releasePR),control),'PCC_RELEASE_DENIED');
 const event=JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
 if(process.env.GITHUB_EVENT_NAME==='workflow_run'){
  const run=event.workflow_run;if(!eligibleRun(run,source,verifyPath)&&!eligibleRun(run,source,securityPath)){console.log('PCC_PAGES_SKIP_NONCURRENT_EVENT');return;}
 }else requireOk(process.env.GITHUB_EVENT_NAME==='workflow_dispatch'&&process.env.GITHUB_ACTOR==='AdityaSreevatsaK'&&process.env.GITHUB_TRIGGERING_ACTOR==='AdityaSreevatsaK','PCC_DISPATCH_DENIED');
 const runs=workflow=>gh('actions/workflows/'+workflow+'/runs?branch='+branch+'&event=push&per_page=50').workflow_runs?.find(x=>x.head_sha===source&&x.head_branch===branch&&x.event==='push');
 const v=runs('pcc-verify-release.yml'),q=runs('pcc-release-codeql.yml');
 if(!eligibleRun(v,source,verifyPath)||!eligibleRun(q,source,securityPath)){console.log('PCC_PAGES_SKIP_NOT_BOTH_GREEN');return;}
 const required=schema(gh('git/trees/'+p.tree+'?recursive=1'));
 if(process.env.PCC_PAGES_SCHEMA_SHA256!==required){console.log('PCC_PAGES_BLOCKED_SCHEMA_ATTESTATION '+required);return;}
 const a=selectArtifact(gh('actions/runs/'+v.id+'/artifacts').artifacts,v,source);requireOk(a,'PCC_VERIFIED_ARTIFACT_UNAVAILABLE');
 fs.appendFileSync(process.env.GITHUB_OUTPUT,'ready=true\nsource='+source+'\ntree='+p.tree+'\nlock='+p.lock+'\nartifact='+a.id+'\narchive_digest='+a.digest.slice(7)+'\ncontrol='+control+'\nverify_run='+v.id+'\nsecurity_run='+q.id+'\n');
 console.log('PCC_PAGES_GATE_OK');
}
const empty=x=>x==null||typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===0;
const commitOf=d=>d?.deployment_trigger?.metadata?.commit_hash;
const production=d=>d?.environment==='production'&&d.latest_stage?.name==='deploy'&&d.latest_stage?.status==='success'&&d.deployment_trigger?.metadata?.branch===branch&&hex(commitOf(d))&&typeof d.id==='string'&&d.id.length>0;
export function projectDecision(p,db,source){
 const c=p?.deployment_configs?.production,v=p?.deployment_configs?.preview,e=c?.env_vars;
 if(!hex(source)||!(/^[a-f0-9-]{36}$/i.test(db??''))||p?.name!==project||p.subdomain!==project+'.pages.dev'||p.production_branch!==branch||!empty(p.source)||c?.fail_open!==false||c.compatibility_date!=='2025-12-01'||!Array.isArray(c.compatibility_flags)||!c.compatibility_flags.includes('fetch_redirect_error')||Object.keys(c.d1_databases??{}).length!==1||c.d1_databases?.DB?.id!==db||e?.PCC_PILOT_CONFIG?.type!=='secret_text'||e?.PCC_AUTH_KEY_HEX?.type!=='secret_text'||!empty(v?.d1_databases)||!empty(v?.env_vars))return 'deny';
 for(const name of ['PCC_OWNER_PRIMARY_TASKS_POLICY','PCC_PUBLIC_NEWS_POLICY','PCC_OWNER_PRIMARY_GATEWAY_POLICY'])if(e[name]&&e[name].type!=='secret_text')return 'deny';
 const canonical=p.canonical_deployment,latest=p.latest_deployment;
 if(!production(canonical)||!latest||latest.id!==canonical.id)return 'deny';
 return commitOf(canonical)===source?'already':'deploy';
}
async function requestProject(account,token){
 const res=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/pages/projects/'+project,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
 requireOk(res.ok,'PCC_PROVIDER_READ_DENIED');const body=await res.json();requireOk(body.success===true&&body.result,'PCC_PROVIDER_READ_DENIED');return body.result;
}
async function smoke(site){
 const get=pathname=>fetch(site+pathname,{redirect:'error',signal:AbortSignal.timeout(12000),cache:'no-store'});
 const page=await get('/');requireOk(page.status===200&&/Sign in/i.test(await page.text()),'PCC_PUBLIC_SIGNIN_CHECK_FAILED');
 const cimd=await get('/.well-known/oauth-cimd');requireOk(cimd.status===200,'PCC_CIMD_CHECK_FAILED');const m=await cimd.json();
 requireOk(m.client_id===origin+'/.well-known/oauth-cimd'&&m.token_endpoint_auth_method==='none'&&JSON.stringify(m.redirect_uris)==JSON.stringify([origin+'/api/v1/auth/callback']),'PCC_CIMD_CHECK_FAILED');
 for(const url of ['/api/v1/auth/session','/api/v1/me','/assets/main.js'])requireOk((await get(url)).status===401,'PCC_ANONYMOUS_BOUNDARY_FAILED');
}
async function publish(pkg,source,tree,lock,control,verifyRun,securityRun){
 const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN,db=process.env.PCC_PAGES_DB_ID;
 requireOk(/^[a-f0-9]{32}$/i.test(account??'')&&typeof token==='string'&&token.length>=20&&hex(source)&&hex(tree)&&digest(lock)&&hex(control),'PCC_CREDENTIAL_OR_SOURCE_DENIED');
 // Recheck exact refs and successful runs immediately before the only write.
 const p=JSON.parse(fs.readFileSync(path.join(root,'config/pcc-disabled-release-policy.json'),'utf8'));
 requireOk(exactPromotion(p,gh('branches/master'),gh('branches/'+branch),gh('git/commits/'+source),gh('pulls/'+p.releasePR),control)&&p.tree===tree&&p.lock===lock&&eligibleRun(gh('actions/runs/'+verifyRun),source,verifyPath)&&eligibleRun(gh('actions/runs/'+securityRun),source,securityPath)&&schema(gh('git/trees/'+tree+'?recursive=1'))===process.env.PCC_PAGES_SCHEMA_SHA256,'PCC_STALE_RELEASE_DENIED');
 const raw=fs.readFileSync(path.join(pkg,'manifest.json'));verify(pkg,source,tree,lock,sha(raw));
 const before=await requestProject(account,token),decision=projectDecision(before,db,source);
 requireOk(decision!=='deny','PCC_PROJECT_OR_PENDING_DEPLOYMENT_DENIED');
 if(decision==='already'){await smoke(origin);console.log('PCC_PAGES_ALREADY_CURRENT '+source);return;}
 // No Wrangler config in the cwd, no project creation, DB commands, settings patch or retry.
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-pages-publish-'));
 try{
  const cli=path.join(root,'node_modules','wrangler','bin','wrangler.js');
  requireOk(fs.existsSync(cli)&&JSON.parse(fs.readFileSync(path.join(root,'node_modules/wrangler/package.json'),'utf8')).version==='4.173.1','PCC_LOCKED_WRANGLER_REQUIRED');
  const result=spawnSync(process.execPath,[cli,'pages','deploy',path.join(pkg,'site'),'--project-name',project,'--branch',branch,'--no-bundle','--commit-hash',source],{cwd,env:{PATH:process.env.PATH,HOME:cwd,CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token},stdio:['ignore','pipe','pipe'],timeout:240000,maxBuffer:2*1024*1024});
  // No raw Wrangler output (may contain account/project metadata). Unknown outcome never retries upload.
  requireOk(result.status===0&&!result.error,'PCC_PUBLISH_UNCERTAIN_RECONCILE_PROVIDER');
 }finally{fs.rmSync(cwd,{recursive:true,force:true});}
 for(let i=0;i<12;i++){
  const after=await requestProject(account,token);
  if(projectDecision(after,db,source)==='already'){await smoke(origin);console.log('PCC_PAGES_PRODUCTION_VERIFIED '+source);return;}
  await new Promise(resolve=>setTimeout(resolve,5000));
 }
 throw Error('PCC_PUBLISH_UNCERTAIN_RECONCILE_PROVIDER');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const [mode,...args]=process.argv.slice(2);if(mode==='gate')gate();else if(mode==='schema')console.log(schema());else if(mode==='publish')await publish(...args);else deny();}
 catch(e){console.error(/^PCC_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'PCC_PAGES_DEPLOY_DENIED');process.exitCode=1;}
}
