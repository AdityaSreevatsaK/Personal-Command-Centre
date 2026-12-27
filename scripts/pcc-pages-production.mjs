// Trusted master-only Pages publisher. No PR execution with credentials.
import fs from 'node:fs';import path from 'node:path';
import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const branch='release-pilot-verified',project='taiyou-home',origin='https://taiyou-home.pages.dev';
const hex=x=>typeof x==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(x),digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),sha=x=>createHash('sha256').update(x).digest('hex'),id=x=>Number.isSafeInteger(x)&&x>0;
const requireOk=(x,code)=>{if(!x)throw Error(code);};
const deny=()=>{throw Error('PCC_PAGES_DEPLOY_DENIED');};
const verifyPath='.github/workflows/pcc-verify-release.yml',securityPath='.github/workflows/pcc-release-codeql.yml';
// Exact names only, so that forks can never deploy: the present name and the one
// the repository is renamed to. The workflow conditions must list the same names.
export const repositories=Object.freeze(['AdityaSreevatsaK/Personal-Command-Centre','AdityaSreevatsaK/Taiyou-Home']);
export const knownRepository=name=>repositories.includes(name);
export function eligibleRun(run,source,workflow){return !!run&&id(run.id)&&knownRepository(run.repository?.full_name)&&run.head_repository?.full_name===run.repository.full_name&&run.head_sha===source&&run.head_branch===branch&&run.event==='push'&&run.path===workflow&&run.status==='completed'&&run.conclusion==='success';}
export function exactPromotion(p,master,release,commit,pr,control){
 return p?.target==='pages'&&p.version===2&&hex(control)&&master?.protected===true&&master.commit?.sha===control&&release?.protected===true&&hex(release.commit?.sha)&&hex(p.source)&&hex(p.releaseParent)&&p.source!==p.releaseParent&&hex(p.tree)&&digest(p.lock)&&id(p.releasePR)&&pr?.number===p.releasePR&&pr.merged===true&&pr.merge_commit_sha===release.commit.sha&&pr.head?.sha===p.source&&knownRepository(pr.base?.repo?.full_name)&&pr.head?.repo?.full_name===pr.base.repo.full_name&&pr.base.ref===branch&&commit?.sha===release.commit.sha&&commit.tree?.sha===p.tree&&JSON.stringify(commit.parents?.map(x=>x.sha))===JSON.stringify([p.releaseParent,p.source]);
}
export function completeArtifactList(body){
 return Number.isSafeInteger(body?.total_count)&&body.total_count>=0&&body.total_count<=100&&Array.isArray(body.artifacts)&&body.artifacts.length===body.total_count?body.artifacts:null;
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
const gh=endpoint=>JSON.parse(execFileSync('gh',['api','repos/'+process.env.GITHUB_REPOSITORY+'/'+endpoint],{encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:4*1024*1024,timeout:30000}));
async function gate(){
 const control=process.env.GITHUB_WORKFLOW_SHA,p=JSON.parse(fs.readFileSync(path.join(root,'config/pcc-disabled-release-policy.json'),'utf8'));
 requireOk(knownRepository(process.env.GITHUB_REPOSITORY)&&process.env.GITHUB_REF==='refs/heads/master'&&hex(control)&&git('rev-parse','HEAD')===control&&process.env.PCC_PAGES_DEPLOY_ENABLED==='true','PCC_CONTROL_DENIED');
 const master=gh('branches/master'),release=gh('branches/'+branch),source=release.commit?.sha;
 requireOk(hex(source)&&id(p.releasePR),'PCC_RELEASE_DENIED');
 requireOk(exactPromotion(p,master,release,gh('git/commits/'+source),gh('pulls/'+p.releasePR),control),'PCC_RELEASE_DENIED');
 const event=JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
 if(Object.hasOwn(p,'recoveryPreparation')){console.log('PCC_BASELINE_NOT_AUTHORIZED');return;}
 // Known-good incident recovery is attended dispatch only, never an automated retry.
 if(p.recovery?.mode==='KNOWN_GOOD_BASELINE'&&process.env.GITHUB_EVENT_NAME!=='workflow_dispatch'){console.log('PCC_PAGES_SKIP_RECOVERY_REQUIRES_DISPATCH');return;}
 if(process.env.GITHUB_EVENT_NAME==='workflow_run'){
  const run=event.workflow_run;if(!eligibleRun(run,source,verifyPath)){console.log('PCC_PAGES_SKIP_NONCURRENT_EVENT');return;}
 }else requireOk(process.env.GITHUB_EVENT_NAME==='workflow_dispatch'&&process.env.GITHUB_ACTOR==='AdityaSreevatsaK'&&process.env.GITHUB_TRIGGERING_ACTOR==='AdityaSreevatsaK','PCC_DISPATCH_DENIED');
 const runs=workflow=>gh('actions/workflows/'+workflow+'/runs?branch='+branch+'&event=push&per_page=50').workflow_runs?.find(x=>x.head_sha===source&&x.head_branch===branch&&x.event==='push');
 const v=runs('pcc-verify-release.yml');let q=runs('pcc-release-codeql.yml');
 if(!eligibleRun(v,source,verifyPath)){console.log('PCC_PAGES_SKIP_NOT_GREEN');return;}
 if(process.env.GITHUB_EVENT_NAME==='workflow_run'){for(let i=0;i<36&&!eligibleRun(q,source,securityPath);i++){if(q?.conclusion)break;await new Promise(r=>setTimeout(r,10000));requireOk(gh('branches/master').commit?.sha===control&&gh('branches/'+branch).commit?.sha===source,'PCC_STALE_RELEASE_DENIED');q=runs('pcc-release-codeql.yml');}}
 if(!eligibleRun(q,source,securityPath)){console.log('PCC_PAGES_SKIP_NOT_BOTH_GREEN');return;}
 const a=selectArtifact(completeArtifactList(gh('actions/runs/'+v.id+'/artifacts?per_page=100&page=1')),v,source);requireOk(a,'PCC_VERIFIED_ARTIFACT_UNAVAILABLE');
 fs.appendFileSync(process.env.GITHUB_OUTPUT,'ready=true\nsource='+source+'\ntree='+p.tree+'\nlock='+p.lock+'\nartifact='+a.id+'\narchive_digest='+a.digest.slice(7)+'\ncontrol='+control+'\nverify_run='+v.id+'\nsecurity_run='+q.id+'\nparent='+p.releaseParent+'\n');
 console.log('PCC_PAGES_GATE_OK');
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{requireOk(process.argv[2]==='gate','PCC_MODE_DENIED');await gate();}catch(e){console.error(/^PCC_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'PCC_PAGES_DEPLOY_DENIED');process.exitCode=1;}}
