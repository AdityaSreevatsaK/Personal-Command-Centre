// Owner-local only. NEVER run in GitHub Actions. Initial empty ordinary-domain
// setup, not recovery, not a way to re-enable an existing/quarantined database.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';import {spawnSync,execFileSync} from 'node:child_process';import {DatabaseSync} from 'node:sqlite';
import {verifySource} from './pcc-release-source.mjs';
import {exactPromotion,eligibleRun,selectArtifact,completeArtifactList,repositories,knownRepository} from './pcc-pages-production.mjs';
import {initialCatchup,newAttemptAllowed,readHistory,historyFailureCodes} from './pcc-pages-production-publish.mjs';
import {check,prefix,target,readReply,api,migrationPins,pinnedFiles,referenceSchema,schemaEqual,verifyCompatibleSchema,diagnosticEmptySQL,schemaSQL,historySQL,basePolicies,policyNames,verifyRemote,readD1,providerFailureCodes} from './pcc-production-schema-gate.mjs';
export function freshReenableSQL(verify){
 const needle="mutation_epoch=0 AND enabled=1 AND reconciled=1";
 check(typeof verify==="string"&&verify.split(needle).length===2&&verify.startsWith("SELECT CASE WHEN ")&&verify.endsWith(";\n")&&verify.includes("exact_domain_initial_state"),"PCC_VERIFY_GENERATOR_DENIED");
 const disabled=verify.replace(needle,"mutation_epoch=0 AND enabled=0 AND reconciled=0").trim().replace(/;$/,"");
 return {verifyDisabled:disabled,enable:"UPDATE tx_authority SET enabled=1,reconciled=1 WHERE mutation_epoch=0 AND enabled=0 AND reconciled=0 AND ("+disabled+")=1;"};
}
const sha=b=>createHash('sha256').update(b).digest('hex'),blob=b=>createHash('sha256').update('blob '+b.length+'\0').update(b).digest('hex');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const git=(dir,args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:30000}).trim();
const file=(f,limit)=>{const s=fs.lstatSync(f);check(s.isFile()&&!s.isSymbolicLink()&&s.size>0&&s.size<=limit);return fs.readFileSync(f);};
const within=(a,b)=>{const rel=path.relative(a,b);return rel===''||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep));};
const lit=x=>"CAST(X'"+Buffer.from(x,'utf8').toString('hex')+"' AS TEXT)";
const exactOne=(rows,key,value)=>{check(rows.length===1&&Object.keys(rows[0]).length===1&&rows[0][key]===value,'PCC_SQL_POSTFLIGHT_DENIED');};
const ignore=new Set(['auth_owner_authority','app_owner_scope','app_preferences','auth_login','auth_session']);
function domainTables(schema){return schema.filter(x=>x.type==='table'&&!ignore.has(x.name)).map(x=>x.name);}
function countSQL(tables){check(tables.every(n=>/^[A-Za-z0-9_]{1,128}$/.test(n)));return 'SELECT '+tables.map(n=>'(SELECT COUNT(*) FROM "'+n+'") AS "'+n+'"').join(',');}
function empty(row,tables){check(tables.every(n=>row[n]===0),'PCC_NONEMPTY_DOMAIN_DENIED');}
const report=x=>console.log('PCC_SETUP_'+x);
// Exercise the documented REST batch envelope using fixed harmless SELECTs
// before the setup marker or any remote write. Never expose results.
export async function verifyD1BatchContract(request,route){
 const x=await request(route,'POST',{batch:[{sql:'SELECT 1 AS n'},{sql:'SELECT 2 AS n'}]});
 check(x?.success===true&&Array.isArray(x.result)&&x.result.length===2&&x.result.every((r,i)=>r?.success===true&&r.meta?.changed_db!==true&&Array.isArray(r.results)&&r.results.length===1&&Object.keys(r.results[0]??{}).length===1&&r.results[0]?.n===i+1),'PCC_D1_BATCH_CONTRACT_DENIED');
 return true;
}
// GitHub variables: max 30/page; environment secrets: max 100/page.
// Preserve complete 100-record inventory bound, including shadowing checks.
export function githubInventory(get,endpoint,key){
 check(['variables','secrets'].includes(key),'PCC_GITHUB_INVENTORY_DENIED');
 const per=key==='variables'?30:100;let total=null;const rows=[],seen=new Set();
 for(let page=1;page<=Math.max(1,Math.ceil((total??0)/per));page++){
  const a=get(endpoint+'?per_page='+per+'&page='+page);
  check(Number.isSafeInteger(a?.total_count)&&a.total_count>=0&&a.total_count<=100&&Array.isArray(a[key]),'PCC_GITHUB_INVENTORY_DENIED');
  if(total===null)total=a.total_count;
  check(a.total_count===total&&a[key].length===Math.min(per,Math.max(0,total-(page-1)*per)),'PCC_GITHUB_INVENTORY_DENIED');
  for(const row of a[key]){check(typeof row?.name==='string'&&row.name.length>0&&!seen.has(row.name),'PCC_GITHUB_INVENTORY_DENIED');seen.add(row.name);rows.push(row);}
 }
 check(rows.length===total,'PCC_GITHUB_INVENTORY_DENIED');return rows;
}
let phase='DESCRIPTOR',started=false,remoteWritePossible=false;
const step=x=>{phase=x;};
const beforeWrite=()=>{remoteWritePossible=true;};
async function main(){
 check(!process.env.CI&&!process.env.GITHUB_ACTIONS&&process.argv.length===3,'PCC_OWNER_LOCAL_ONLY');
 const control=fs.realpathSync(fileURLToPath(new URL('../',import.meta.url)));
 const input=fs.realpathSync(process.argv[2]),root=fs.realpathSync(path.dirname(input));
 const q=JSON.parse(file(input,8192).toString('utf8')),keys=['accountId','databaseId','ownerConfigFile','sourceDir','controlSha','releaseSha','stage','wranglerRoot','pagesTokenFile','d1ReadTokenFile','restrictedTokensConfirmed'];
 check(q&&Object.keys(q).length===keys.length&&keys.every(k=>Object.hasOwn(q,k))&&q.restrictedTokensConfirmed===true&&[7,8,9,10].includes(q.stage)&&uuid(q.databaseId)&&/^[a-f0-9]{32}$/i.test(q.accountId)&&/^[a-f0-9]{64}$/.test(q.controlSha)&&/^[a-f0-9]{64}$/.test(q.releaseSha));
 const source=fs.realpathSync(q.sourceDir),wr=fs.realpathSync(q.wranglerRoot),ownerFile=fs.realpathSync(q.ownerConfigFile);
 check(!within(root,control)&&!within(root,source)&&!within(root,wr)&&!within(control,root)&&!within(source,root)&&!within(wr,root)&&!within(control,ownerFile)&&!within(source,ownerFile)&&!within(wr,ownerFile),'PCC_PRIVATE_PATH_DENIED');
 // The encrypted/private directory and owner-exclusive control are operator
 // prerequisites; Windows ACL/volume encryption cannot be proved by this script.
 if(process.platform!=='win32')check((fs.statSync(root).mode&0o077)===0&&(fs.statSync(ownerFile).mode&0o077)===0);
 step('SOURCE_INTEGRITY');
 const policy=verifySource(control,source,q.controlSha,'pages');
 check(git(source,['rev-parse','HEAD'])===q.releaseSha&&git(control,['rev-parse','HEAD'])===q.controlSha);
 step('MIGRATION_INTEGRITY');
 const files=pinnedFiles(path.join(source,'migrations','hosted-pilot'),q.stage);
 const onboardingPath=path.join(source,'scripts','owner-primary-onboarding.mjs');
 const expectedOnboarding=q.stage>=9?'ba2ead4a89f448715eafbcfdcef1b25cecbbdc3a73a09e6adc16637539c5d9c6':'6749f26cd973eaef2c022da57924eb391758c1a35d1c107e07d80947caf12a3d';
 check(!file(onboardingPath,50000).includes(Buffer.from('\r\n')),'PCC_LF_CHECKOUT_REQUIRED');
 check(blob(file(onboardingPath,50000))===expectedOnboarding,'PCC_ONBOARDING_PIN_DENIED');
 step('OWNER_CONFIG');
 const onboard=await import(pathToFileURL(onboardingPath).href),raw=file(ownerFile,4096).toString('utf8'),seed=onboard.ownerPrimaryOnboarding(raw),c=JSON.parse(raw);
 check(c.origin==='https://taiyou-home.pages.dev');
 step('WRANGLER_LOCK');
 const wp=path.join(wr,'node_modules','wrangler','package.json'),w=JSON.parse(file(wp,100000).toString('utf8')),bin=path.join(path.dirname(wp),w.bin.wrangler);
 check(w.version==='4.173.1'&&within(path.dirname(wp),fs.realpathSync(bin))&&sha(file(path.join(wr,'package-lock.json'),8*1024*1024))===policy.lock,'PCC_WRANGLER_DENIED');
 let childEnv={...process.env,CLOUDFLARE_ACCOUNT_ID:q.accountId};
 const run=(args,input)=>{const out=spawnSync(process.execPath,[bin,...args],{cwd:root,env:childEnv,input,encoding:'utf8',stdio:['pipe','pipe','pipe'],maxBuffer:8*1024*1024,timeout:300000});check(!out.error&&out.status===0,'PCC_LOCAL_COMMAND_FAILED_OR_UNKNOWN');return out.stdout;};
 step('PROVIDER_PREFLIGHT');
 const auth=JSON.parse(run(['auth','token','--json']));check(['oauth','api_token'].includes(auth.type)&&typeof auth.token==='string');
 childEnv={...childEnv,CLOUDFLARE_API_TOKEN:auth.token};
 const request=api(q.accountId,auth.token),dbRoute='/d1/database/'+q.databaseId+'/query',projectRoute='/pages/projects/taiyou-home';
 const read=async sql=>{check(/^SELECT\b/.test(sql));return readReply(await request(dbRoute,'POST',{sql}));};
 const write=async(sql,changes)=>{beforeWrite();const x=await request(dbRoute,'POST',{sql});check(Array.isArray(x.result)&&x.result.length===1&&x.result[0].success===true&&x.result[0].meta?.changes===changes,'PCC_WRITE_ACK_UNKNOWN');};
 const getProject=async()=> (await request(projectRoute)).result;
 target(await getProject(),q.databaseId,basePolicies);
 const meta=(await request('/d1/database/'+q.databaseId)).result;
 check(meta?.uuid===q.databaseId&&meta.name==='pcc-hosted-synthetic-pilot-db');
 const getHistory=async()=> (await read(historySQL)).map(x=>x.name);
 step('SCHEMA_PREFLIGHT');
 let count=prefix(await getHistory(),migrationPins.slice(0,q.stage));check(count<=8,'PCC_ALREADY_INITIALISED_OR_RECOVERY_REQUIRED');
 const compatibility=await verifyCompatibleSchema(read,referenceSchema(files,count));let schema=compatibility.schema;const retainedDiagnostic=compatibility.retainedDiagnostic;
 report(retainedDiagnostic?'RETAINED_EMPTY_DIAGNOSTIC_VERIFIED':'CANONICAL_SCHEMA_VERIFIED');
 // Owner-confirmed least-privilege scopes; provider token metadata does not
 // establish absence of broader permissions. No owner OAuth bearer in CI.
 step('CREDENTIAL_PREFLIGHT');
 const envName='pcc-pages-production';
 const tokenFile=f=>{const real=fs.realpathSync(f);check(!within(control,real)&&!within(source,real)&&!within(wr,real));if(process.platform!=='win32')check((fs.statSync(real).mode&0o077)===0);return file(real,4096).toString('utf8').trim();};
 const pagesToken=tokenFile(q.pagesTokenFile),d1Token=tokenFile(q.d1ReadTokenFile);
 check(pagesToken!==d1Token&&pagesToken!==auth.token&&d1Token!==auth.token,'PCC_SEPARATE_CREDENTIALS_REQUIRED');
 const pagesRead=api(q.accountId,pagesToken),d1Read=api(q.accountId,d1Token);
 target((await pagesRead(projectRoute)).result,q.databaseId,basePolicies);
 const d1Meta=(await d1Read('/d1/database/'+q.databaseId)).result;check(d1Meta?.uuid===q.databaseId&&d1Meta.name==='pcc-hosted-synthetic-pilot-db');
 const restrictedRead=readD1(d1Read,q.databaseId);
 check(prefix((await restrictedRead(historySQL)).map(x=>x.name),migrationPins.slice(0,q.stage))===count);
 await verifyCompatibleSchema(restrictedRead,referenceSchema(files,count),retainedDiagnostic);
 const gh=(args,input)=>{const o=spawnSync('gh',args,{cwd:root,input,encoding:'utf8',stdio:['pipe','pipe','pipe'],maxBuffer:8*1024*1024,timeout:30000,env:{...process.env,GH_PROMPT_DISABLED:'1'}});check(!o.error&&o.status===0,'PCC_GITHUB_OPERATION_DENIED_OR_UNKNOWN');return o.stdout.trim();};
 const ghApi=endpoint=>JSON.parse(gh(['api',endpoint]));
 // GitHub redirects a renamed repository, so ask it for the current name.
 const repo=ghApi('repos/'+repositories[0]).full_name;check(knownRepository(repo),'PCC_TARGET_DENIED');
 const ghRepo=endpoint=>ghApi('repos/'+repo+'/'+endpoint);
 const branch='release-pilot-verified',verifyPath='.github/workflows/pcc-verify-release.yml',securityPath='.github/workflows/pcc-release-codeql.yml';
 const promotion=()=>{check(ghApi('user').login==='AdityaSreevatsaK','PCC_GITHUB_OWNER_DENIED');check(exactPromotion(policy,ghRepo('branches/master'),ghRepo('branches/'+branch),ghRepo('git/commits/'+q.releaseSha),ghRepo('pulls/'+policy.releasePR),q.controlSha),'PCC_PROTECTED_PROMOTION_DENIED');const runs=w=>ghRepo('actions/workflows/'+w+'/runs?branch='+branch+'&event=push&per_page=50').workflow_runs.find(x=>x.head_sha===q.releaseSha);const a=runs('pcc-verify-release.yml'),b=runs('pcc-release-codeql.yml');check(eligibleRun(a,q.releaseSha,verifyPath)&&eligibleRun(b,q.releaseSha,securityPath)&&selectArtifact(completeArtifactList(ghRepo('actions/runs/'+a.id+'/artifacts?per_page=100&page=1')),a,q.releaseSha),'PCC_VERIFIED_PACKAGE_REQUIRED');};
 const environment=()=>{const e=ghRepo('environments/'+envName);check(e.name===envName&&e.deployment_branch_policy?.protected_branches===false&&e.deployment_branch_policy?.custom_branch_policies===true&&!(e.protection_rules??[]).some(x=>x.type==='required_reviewers'||x.type==='wait_timer'),'PCC_DEPLOY_ENVIRONMENT_DENIED');const p=ghRepo('environments/'+envName+'/deployment-branch-policies');check(p.total_count===1&&p.branch_policies?.[0]?.name==='master'&&p.branch_policies[0].type==='branch','PCC_DEPLOY_BRANCH_POLICY_DENIED');};
 const inventory=(endpoint,key)=>githubInventory(ghRepo,endpoint,key);
 const vars=()=>Object.fromEntries(inventory('actions/variables','variables').map(x=>[x.name,x.value]));
 const flags=()=>{const v=vars();check((v.PCC_PAGES_DEPLOY_ENABLED===undefined||v.PCC_PAGES_DEPLOY_ENABLED==='false')&&v.PCC_AUTOMATED_DISABLED_RELEASES!=='true'&&v.PCC_DISABLED_TARGETS_CONFIRMED!=='true','PCC_DEPLOY_FLAGS_DENIED');};
 const names=['PCC_PAGES_ACCOUNT_ID','PCC_PAGES_D1_ID','PCC_PAGES_DEPLOY_TOKEN','PCC_D1_READ_TOKEN'];
 const namesAbsent=()=>{const a=inventory('environments/'+envName+'/secrets','secrets');check(!a.some(x=>names.includes(x.name)),'PCC_EXISTING_DEPLOY_CREDENTIALS_RECONCILE');};
 step('GITHUB_PREFLIGHT');
 promotion();environment();flags();namesAbsent();
 const wf=ghRepo('actions/workflows/pcc-pages-production.yml');check(wf.state==='active'&&wf.path==='.github/workflows/pcc-pages-production.yml','PCC_WORKFLOW_DENIED');
 // No credential shadowing in the protected environment.
 const ev=inventory('environments/'+envName+'/variables','variables');
 check(!ev.some(x=>['PCC_PAGES_DEPLOY_ENABLED','PCC_AUTOMATED_DISABLED_RELEASES','PCC_DISABLED_TARGETS_CONFIRMED'].includes(x.name)),'PCC_ENV_FLAG_SHADOW_DENIED');
 step('DEPLOYMENT_PREFLIGHT');
 const initialProject=(await pagesRead(projectRoute)).result,initialDeployment=initialProject.canonical_deployment,initialSha=initialDeployment?.deployment_trigger?.metadata?.commit_hash;
 check(initialDeployment?.environment==='production'&&initialDeployment.latest_stage?.status==='success'&&initialDeployment.deployment_trigger?.metadata?.branch===branch&&initialProject.latest_deployment?.id===initialDeployment.id&&(initialSha===policy.releaseParent||initialCatchup(initialSha,policy.releaseParent,'workflow_dispatch',q.stage))&&initialSha!==q.releaseSha,'PCC_INITIAL_DEPLOYMENT_DENIED');
 check(newAttemptAllowed(await readHistory(q.accountId,pagesToken),initialDeployment.id,q.releaseSha,initialSha),'PCC_PRIOR_ATTEMPT_DENIED');
 const afterHistory=(await pagesRead(projectRoute)).result;
 target(afterHistory,q.databaseId,basePolicies);
 check(afterHistory.canonical_deployment?.id===initialDeployment.id&&afterHistory.latest_deployment?.id===initialDeployment.id&&afterHistory.canonical_deployment?.deployment_trigger?.metadata?.commit_hash===initialSha,'PCC_INITIAL_DEPLOYMENT_DENIED');
 step('OWNER_SCOPE');
 const ownerSQL="SELECT COUNT(*) AS n FROM app_owner_scope s JOIN auth_owner_authority a ON a.owner=s.owner AND a.epoch=s.authority_epoch WHERE s.owner="+lit(c.ownerId)+" AND s.recipient="+lit(c.recipient)+" AND s.authority_epoch="+c.authorityEpoch+" AND s.recovery_epoch="+c.recoveryEpoch+" AND s.config_revision="+c.configRevision+" AND s.enabled=1 AND s.reconciled=1 AND a.active=1 AND a.reconciled=1 AND a.issuer='https://huggingface.co' AND a.subject="+lit(c.subject)+" AND (SELECT COUNT(*) FROM auth_owner_authority)=1 AND (SELECT COUNT(*) FROM app_owner_scope)=1";
 exactOne(await read(ownerSQL),'n',1);
 const initialTables=domainTables(schema);if(initialTables.length)empty((await read(countSQL(initialTables)))[0],initialTables);
 // A persistent local exclusive marker is NOT cleared on failure. Any unknown
 // remote acknowledgement requires controlled reconciliation, not a rerun.
 step('D1_BATCH_PREFLIGHT');
 await verifyD1BatchContract(request,dbRoute);
 report('D1_BATCH_CONTRACT_VERIFIED');
 step('BACKUP');
 const work=path.join(root,'pcc-production-initial-setup');check(!fs.existsSync(work),'PCC_EXISTING_SETUP_RECONCILE');fs.mkdirSync(work,{mode:0o700});
 const mark=(name)=>fs.writeFileSync(path.join(work,name),'1\n',{flag:'wx',mode:0o600});
 mark('STARTED');started=true;const migrationDir=path.join(work,'migrations');fs.mkdirSync(migrationDir,{mode:0o700});
 const config=path.join(work,'wrangler.json'),backup=path.join(work,'before.sql');
 fs.writeFileSync(config,JSON.stringify({name:'pcc-hosted-synthetic-pilot',compatibility_date:'2025-12-01',account_id:q.accountId,d1_databases:[{binding:'DB',database_name:'pcc-hosted-synthetic-pilot-db',database_id:q.databaseId,migrations_dir:'migrations',migrations_table:'d1_migrations'}]}),{flag:'wx',mode:0o600});
 const args=['DB','--remote','--config',config];
 const stable=['auth_owner_authority','app_owner_scope','app_preferences','auth_login','auth_session','d1_migrations',...initialTables];
 const counts=(await read(countSQL(stable)))[0];
 run(['d1','export',...args,'--output',backup]);const bytes=file(backup,32*1024*1024);
 const offline=new DatabaseSync(':memory:');
 try{offline.exec('PRAGMA foreign_keys=ON');offline.exec(bytes.toString('utf8'));check(offline.prepare('PRAGMA integrity_check').get().integrity_check==='ok'&&offline.prepare('PRAGMA foreign_key_check').all().length===0);schemaEqual(offline.prepare(schemaSQL).all(),schema);if(retainedDiagnostic)check(offline.prepare(diagnosticEmptySQL).get()?.n===0,'PCC_DIAGNOSTIC_NOT_EMPTY');check(JSON.stringify(offline.prepare(historySQL).all().map(x=>x.name))===JSON.stringify(await getHistory()));const restored=offline.prepare(countSQL(stable)).get();check(stable.every(n=>Number.isSafeInteger(counts[n])&&restored[n]===counts[n]));check(offline.prepare(ownerSQL).get().n===1);}finally{offline.close();}
 fs.writeFileSync(path.join(work,'before.sha256'),sha(bytes)+'\n',{flag:'wx',mode:0o600});mark('BACKUP_VERIFIED');report('BACKUP_VERIFIED');
 const stageFiles=async(end)=>{check(count<=end);for(const f of files.slice(0,end)){const dest=path.join(migrationDir,f.name);if(!fs.existsSync(dest))fs.writeFileSync(dest,f.sql,{flag:'wx',mode:0o600});}
  const staged=pinnedFiles(migrationDir,end);check(staged.length===end);
  check(prefix(await getHistory(),migrationPins.slice(0,end))===count);
  await verifyCompatibleSchema(read,referenceSchema(files,count),retainedDiagnostic);
  if(count<end){beforeWrite();run(['d1','migrations','apply',...args]);}
  check(prefix(await getHistory(),migrationPins.slice(0,end))===end);schema=(await verifyCompatibleSchema(read,referenceSchema(files,end),retainedDiagnostic)).schema;count=end;exactOne(await read(ownerSQL),'n',1);
 };
 step('MIGRATIONS');
 const first=Math.min(q.stage,8);await stageFiles(first);const tables=domainTables(schema);empty((await read(countSQL(tables)))[0],tables);
 target(await getProject(),q.databaseId,basePolicies);
 step('AUTHORITY_INITIALISATION');
 await write(seed.initialise,1);exactOne(await read(seed.verifyInitial),'exact_domain_initial_state',1);
 mark('AUTHORITY_INITIALISED');
 if(q.stage>=9){
  // ONLY fresh, never enabled domain policies; not a restore or quiescence
  // recovery operation. Existing activated P0/P1 users must use reviewed
  // controlled recovery instead of this initial setup.
 step('GATEWAY_MIGRATION');
  await write(seed.disable,1);exactOne(await read(seed.verifyDisabled),'exact_domain_disabled',1);
  target(await getProject(),q.databaseId,basePolicies);await stageFiles(9);
  const re=freshReenableSQL(seed.verifyInitial);
  exactOne(await read(re.verifyDisabled),'exact_domain_initial_state',1);
  empty((await read(countSQL(tables.filter(n=>n!=='tx_authority'))))[0],tables.filter(n=>n!=='tx_authority'));
  target(await getProject(),q.databaseId,basePolicies);
  await write(re.enable,1);exactOne(await read(seed.verifyInitial),'exact_domain_initial_state',1);
 step('GATEWAY_ONBOARDING');
  const g=onboard.ownerPrimaryGatewayOnboarding(raw);
  // One documented D1 query batch, never split into individual remote calls.
  // Native atomic failure test and final protected review are prerequisites.
  const statements=g.initialiseGateway.trim().split(';\n').map(x=>x.replace(/;$/,'').trim()).filter(Boolean);
  check(statements.length===5,'PCC_GATEWAY_BATCH_SHAPE_DENIED');
  beforeWrite();const ack=await request(dbRoute,'POST',{batch:statements.map(sql=>({sql}))});
  check(Array.isArray(ack.result)&&ack.result.length===5&&ack.result.every(x=>x.success===true),'PCC_GATEWAY_BATCH_ACK_UNKNOWN');
  exactOne(await read(g.verifyGateway),'exact_gateway_initial_state',1);mark('GATEWAY_INITIALISED');
  if(q.stage===10)await stageFiles(10); // optional public accounting schema only; never configure AI keys
 }
 mark('MIGRATIONS_VERIFIED');report('MIGRATIONS_VERIFIED');
 step('PRODUCTION_POLICIES');
 const scope={origin:c.origin,ownerId:c.ownerId,recipient:c.recipient,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision};
 const policies={PCC_OWNER_PRIMARY_TASKS_POLICY:JSON.stringify({mode:'owner-primary-tasks-v1',...scope,cursorKeyHex:randomBytes(32).toString('hex'),dueReminders:true}),PCC_PUBLIC_NEWS_POLICY:JSON.stringify({mode:'public-metadata-cache-v1',...scope,revision:1,validUntil:new Date(Date.now()+89*86400000).toISOString()})};
 if(q.stage>=9)policies.PCC_OWNER_PRIMARY_GATEWAY_POLICY=onboard.ownerPrimaryGatewayOnboarding(raw).policy;
 fs.writeFileSync(path.join(work,'domain-policies.json'),JSON.stringify(policies),{flag:'wx',mode:0o600});
 // Narrow named production secret PATCH only; no auth/config/settings values
 // sent, no broad replacement, no retry. Read back names/types after each.
 const current=[...basePolicies];for(const [name,value] of Object.entries(policies)){
  target(await getProject(),q.databaseId,current);
  beforeWrite();await request(projectRoute,'PATCH',{deployment_configs:{production:{env_vars:{[name]:{type:'secret_text',value}}}}});
  current.push(name);target(await getProject(),q.databaseId,current);
 }
 step('PERSISTENCE_POSTFLIGHT');
 await verifyCompatibleSchema(read,referenceSchema(files,q.stage),retainedDiagnostic);
 await verifyRemote({stage:q.stage,files,db:q.databaseId,pagesRequest:request,d1Request:request});
 mark('PERSISTENCE_VERIFIED');report('PERSISTENCE_VERIFIED');
 // Final exact promotion and flags again; do not enable publishing on a stale
 // control revision, stale artifact or mismatched remote schema.
 promotion();environment();flags();namesAbsent();
 await verifyCompatibleSchema(restrictedRead,referenceSchema(files,q.stage),retainedDiagnostic);
 await verifyRemote({stage:q.stage,files,db:q.databaseId,pagesRequest:pagesRead,d1Request:d1Read});
 step('GITHUB_CREDENTIALS');
 const secrets={PCC_PAGES_ACCOUNT_ID:q.accountId,PCC_PAGES_D1_ID:q.databaseId,PCC_PAGES_DEPLOY_TOKEN:pagesToken,PCC_D1_READ_TOKEN:d1Token};
 for(const [name,value] of Object.entries(secrets)){beforeWrite();gh(['secret','set',name,'--repo',repo,'--env',envName],value);}
 const installed=inventory('environments/'+envName+'/secrets','secrets').map(x=>x.name);
 check(names.every(n=>installed.includes(n)),'PCC_SECRET_READBACK_DENIED');mark('CREDENTIALS_INSTALLED');
 promotion();environment();flags();
 step('PUBLISH_ENABLE');
 beforeWrite();gh(['variable','set','PCC_PAGES_DEPLOY_ENABLED','--repo',repo,'--body','true']);
 check(vars().PCC_PAGES_DEPLOY_ENABLED==='true','PCC_DEPLOY_ENABLE_ACK_UNKNOWN');mark('PUBLISH_ENABLED');
 // Exactly one owner dispatch for the current already-green release. Later
 // protected releases trigger automatically from the existing workflow_run.
 step('FIRST_DISPATCH');
 beforeWrite();gh(['workflow','run','pcc-pages-production.yml','--repo',repo,'--ref','master']);
 mark('FIRST_DEPLOY_DISPATCHED');report('FIRST_DEPLOY_DISPATCHED');
 mark('SETUP_VERIFIED');report('VERIFIED');
}
// Only exact reviewed error codes and static phases, never raw messages, stack,
 // provider bodies, paths, SQL, record values, tokens or child output.
const setupCodes=new Set([...["PCC_ALREADY_INITIALISED_OR_RECOVERY_REQUIRED","PCC_CREDENTIAL_DENIED","PCC_DENIED","PCC_DEPLOY_BRANCH_POLICY_DENIED","PCC_DEPLOY_ENABLE_ACK_UNKNOWN","PCC_DEPLOY_ENVIRONMENT_DENIED","PCC_DEPLOY_FLAGS_DENIED","PCC_DIAGNOSTIC_NOT_EMPTY","PCC_DIAGNOSTIC_REFERENCE_DENIED","PCC_DIAGNOSTIC_RETENTION_DRIFT","PCC_DOMAIN_DENIED","PCC_ENV_FLAG_SHADOW_DENIED","PCC_EXISTING_DEPLOY_CREDENTIALS_RECONCILE","PCC_EXISTING_SETUP_RECONCILE","PCC_FILES_DENIED","PCC_GATEWAY_BATCH_ACK_UNKNOWN","PCC_GATEWAY_BATCH_SHAPE_DENIED","PCC_GATEWAY_DENIED","PCC_GITHUB_INVENTORY_DENIED","PCC_GITHUB_OPERATION_DENIED_OR_UNKNOWN","PCC_GITHUB_OWNER_DENIED","PCC_HISTORY_DENIED","PCC_INITIAL_DENIED","PCC_INITIAL_DEPLOYMENT_DENIED","PCC_LF_CHECKOUT_REQUIRED","PCC_LOCAL_COMMAND_FAILED_OR_UNKNOWN","PCC_NONEMPTY_DOMAIN_DENIED","PCC_ONBOARDING_PIN_DENIED","PCC_OWNER_LOCAL_ONLY","PCC_PENDING_MIGRATIONS_DENIED","PCC_PIN_DENIED","PCC_POLICY_DENIED","PCC_PRIOR_ATTEMPT_DENIED","PCC_PRIVATE_PATH_DENIED","PCC_PRODUCTION_PREREQUISITES_DENIED","PCC_PROTECTED_PROMOTION_DENIED","PCC_READ_DENIED","PCC_READ_ONLY_SQL_DENIED","PCC_SCHEMA_DENIED","PCC_SCHEMA_DRIFT","PCC_SECRET_READBACK_DENIED","PCC_SEPARATE_CREDENTIALS_REQUIRED","PCC_SOURCE_POLICY_DENIED","PCC_SQL_POSTFLIGHT_DENIED","PCC_STAGE_DENIED","PCC_TARGET_DENIED","PCC_VERIFIED_PACKAGE_REQUIRED","PCC_VERIFY_GENERATOR_DENIED","PCC_WORKFLOW_DENIED","PCC_WRANGLER_DENIED","PCC_WRITE_ACK_UNKNOWN"],...providerFailureCodes,...historyFailureCodes,'PCC_D1_BATCH_CONTRACT_DENIED']);
const setupPhases=new Set(["DESCRIPTOR","SOURCE_INTEGRITY","MIGRATION_INTEGRITY","OWNER_CONFIG","WRANGLER_LOCK","PROVIDER_PREFLIGHT","SCHEMA_PREFLIGHT","CREDENTIAL_PREFLIGHT","GITHUB_PREFLIGHT","DEPLOYMENT_PREFLIGHT","OWNER_SCOPE","D1_BATCH_PREFLIGHT","BACKUP","MIGRATIONS","AUTHORITY_INITIALISATION","GATEWAY_MIGRATION","GATEWAY_ONBOARDING","PRODUCTION_POLICIES","PERSISTENCE_POSTFLIGHT","GITHUB_CREDENTIALS","PUBLISH_ENABLE","FIRST_DISPATCH"]);
export function setupFailure(error,stage,marker,writePossible){
 const code=error instanceof Error&&setupCodes.has(error.message)?error.message:'PCC_UNCLASSIFIED_FAILURE';
 const phase=setupPhases.has(stage)?stage:'UNKNOWN';
 return 'PCC_SETUP_STOP phase='+phase+' code='+code+' remote='+(writePossible?'MAY_HAVE_CHANGED':'NOT_ATTEMPTED')+' marker='+(marker?'STARTED':'NOT_CREATED_BY_THIS_RUN')+' action=RECONCILE_NO_BLIND_RETRY';
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await main();}catch(error){console.error(setupFailure(error,phase,started,remoteWritePossible));process.exitCode=1;}
}
