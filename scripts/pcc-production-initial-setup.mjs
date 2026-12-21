// Owner-local only. NEVER run in GitHub Actions. Initial empty ordinary-domain
// setup, not recovery, not a way to re-enable an existing/quarantined database.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';import {spawnSync,execFileSync} from 'node:child_process';import {DatabaseSync} from 'node:sqlite';
import {verifySource} from './pcc-release-source.mjs';
import {check,prefix,target,readReply,api,migrationPins,pinnedFiles,referenceSchema,schemaEqual,schemaSQL,historySQL,basePolicies,policyNames,verifyRemote} from './pcc-production-schema-gate.mjs';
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
async function main(){
 check(!process.env.CI&&!process.env.GITHUB_ACTIONS&&process.argv.length===3,'PCC_OWNER_LOCAL_ONLY');
 const control=fs.realpathSync(fileURLToPath(new URL('../',import.meta.url)));
 const input=fs.realpathSync(process.argv[2]),root=fs.realpathSync(path.dirname(input));
 const q=JSON.parse(file(input,8192).toString('utf8')),keys=['accountId','databaseId','ownerConfigFile','sourceDir','controlSha','releaseSha','stage','wranglerRoot'];
 check(q&&Object.keys(q).length===keys.length&&keys.every(k=>Object.hasOwn(q,k))&&[7,8,9].includes(q.stage)&&uuid(q.databaseId)&&/^[a-f0-9]{32}$/i.test(q.accountId)&&/^[a-f0-9]{64}$/.test(q.controlSha)&&/^[a-f0-9]{64}$/.test(q.releaseSha));
 const source=fs.realpathSync(q.sourceDir),wr=fs.realpathSync(q.wranglerRoot),ownerFile=fs.realpathSync(q.ownerConfigFile);
 check(!within(control,root)&&!within(source,root)&&!within(wr,root)&&!within(control,ownerFile)&&!within(source,ownerFile)&&!within(wr,ownerFile),'PCC_PRIVATE_PATH_DENIED');
 // The encrypted/private directory and owner-exclusive control are operator
 // prerequisites; Windows ACL/volume encryption cannot be proved by this script.
 if(process.platform!=='win32')check((fs.statSync(root).mode&0o077)===0&&(fs.statSync(ownerFile).mode&0o077)===0);
 const policy=verifySource(control,source,q.controlSha,'pages');
 check(git(source,['rev-parse','HEAD'])===q.releaseSha&&git(control,['rev-parse','HEAD'])===q.controlSha);
 const files=pinnedFiles(path.join(source,'migrations','hosted-pilot'),q.stage);
 const onboardingPath=path.join(source,'scripts','owner-primary-onboarding.mjs');
 const expectedOnboarding=q.stage===9?'ba2ead4a89f448715eafbcfdcef1b25cecbbdc3a73a09e6adc16637539c5d9c6':'6749f26cd973eaef2c022da57924eb391758c1a35d1c107e07d80947caf12a3d';
 check(blob(file(onboardingPath,50000))===expectedOnboarding,'PCC_ONBOARDING_PIN_DENIED');
 const onboard=await import(pathToFileURL(onboardingPath).href),raw=file(ownerFile,4096).toString('utf8'),seed=onboard.ownerPrimaryOnboarding(raw),c=JSON.parse(raw);
 check(c.origin==='https://taiyou-home.pages.dev');
 const wp=path.join(wr,'node_modules','wrangler','package.json'),w=JSON.parse(file(wp,100000).toString('utf8')),bin=path.join(path.dirname(wp),w.bin.wrangler);
 check(w.version==='4.173.1'&&within(path.dirname(wp),fs.realpathSync(bin)),'PCC_WRANGLER_DENIED');
 let childEnv={...process.env,CLOUDFLARE_ACCOUNT_ID:q.accountId};
 const run=(args,input)=>{const out=spawnSync(process.execPath,[bin,...args],{cwd:root,env:childEnv,input,encoding:'utf8',stdio:['pipe','pipe','pipe'],maxBuffer:8*1024*1024,timeout:300000});check(!out.error&&out.status===0,'PCC_LOCAL_COMMAND_FAILED_OR_UNKNOWN');return out.stdout;};
 const auth=JSON.parse(run(['auth','token','--json']));check(['oauth','api_token'].includes(auth.type)&&typeof auth.token==='string');
 childEnv={...childEnv,CLOUDFLARE_API_TOKEN:auth.token};
 const request=api(q.accountId,auth.token),dbRoute='/d1/database/'+q.databaseId+'/query',projectRoute='/pages/projects/taiyou-home';
 const read=async sql=>{check(/^SELECT\b/.test(sql));return readReply(await request(dbRoute,'POST',{sql}));};
 const write=async(sql,changes)=>{const x=await request(dbRoute,'POST',{sql});check(Array.isArray(x.result)&&x.result.length===1&&x.result[0].success===true&&x.result[0].meta?.changes===changes,'PCC_WRITE_ACK_UNKNOWN');};
 const getProject=async()=> (await request(projectRoute)).result;
 target(await getProject(),q.databaseId,basePolicies);
 const meta=(await request('/d1/database/'+q.databaseId)).result;
 check(meta?.uuid===q.databaseId&&meta.name==='pcc-hosted-synthetic-pilot-db');
 const getHistory=async()=> (await read(historySQL)).map(x=>x.name);
 let count=prefix(await getHistory(),migrationPins.slice(0,q.stage));check(count<=8,'PCC_ALREADY_INITIALISED_OR_RECOVERY_REQUIRED');
 let schema=referenceSchema(files,count);schemaEqual(await read(schemaSQL),schema);
 const ownerSQL="SELECT COUNT(*) AS n FROM app_owner_scope s JOIN auth_owner_authority a ON a.owner=s.owner AND a.epoch=s.authority_epoch WHERE s.owner="+lit(c.ownerId)+" AND s.recipient="+lit(c.recipient)+" AND s.authority_epoch="+c.authorityEpoch+" AND s.recovery_epoch="+c.recoveryEpoch+" AND s.config_revision="+c.configRevision+" AND s.enabled=1 AND s.reconciled=1 AND a.active=1 AND a.reconciled=1 AND a.issuer='https://huggingface.co' AND a.subject="+lit(c.subject)+" AND (SELECT COUNT(*) FROM auth_owner_authority)=1 AND (SELECT COUNT(*) FROM app_owner_scope)=1";
 exactOne(await read(ownerSQL),'n',1);
 const initialTables=domainTables(schema);if(initialTables.length)empty((await read(countSQL(initialTables)))[0],initialTables);
 // A persistent local exclusive marker is NOT cleared on failure. Any unknown
 // remote acknowledgement requires controlled reconciliation, not a rerun.
 const work=path.join(root,'pcc-production-initial-setup');fs.mkdirSync(work,{mode:0o700});
 const mark=(name)=>fs.writeFileSync(path.join(work,name),'1\n',{flag:'wx',mode:0o600});
 mark('STARTED');const migrationDir=path.join(work,'migrations');fs.mkdirSync(migrationDir,{mode:0o700});
 const config=path.join(work,'wrangler.json'),backup=path.join(work,'before.sql');
 fs.writeFileSync(config,JSON.stringify({name:'pcc-hosted-synthetic-pilot',compatibility_date:'2025-12-01',account_id:q.accountId,d1_databases:[{binding:'DB',database_name:'pcc-hosted-synthetic-pilot-db',database_id:q.databaseId,migrations_dir:'migrations',migrations_table:'d1_migrations'}]}),{flag:'wx',mode:0o600});
 const args=['DB','--remote','--config',config];
 const stable=['auth_owner_authority','app_owner_scope','app_preferences','d1_migrations',...initialTables];
 const counts=(await read(countSQL(stable)))[0];
 run(['d1','export',...args,'--output',backup]);const bytes=file(backup,32*1024*1024);
 const offline=new DatabaseSync(':memory:');
 try{offline.exec('PRAGMA foreign_keys=ON');offline.exec(bytes.toString('utf8'));check(offline.prepare('PRAGMA integrity_check').get().integrity_check==='ok'&&offline.prepare('PRAGMA foreign_key_check').all().length===0);schemaEqual(offline.prepare(schemaSQL).all(),schema);check(JSON.stringify(offline.prepare(historySQL).all().map(x=>x.name))===JSON.stringify(await getHistory()));const restored=offline.prepare(countSQL(stable)).get();check(stable.every(n=>Number.isSafeInteger(counts[n])&&restored[n]===counts[n]));check(offline.prepare(ownerSQL).get().n===1);}finally{offline.close();}
 fs.writeFileSync(path.join(work,'before.sha256'),sha(bytes)+'\n',{flag:'wx',mode:0o600});mark('BACKUP_VERIFIED');report('BACKUP_VERIFIED');
 const stageFiles=async(end)=>{check(count<=end);for(const f of files.slice(0,end)){const dest=path.join(migrationDir,f.name);if(!fs.existsSync(dest))fs.writeFileSync(dest,f.sql,{flag:'wx',mode:0o600});}
  const staged=pinnedFiles(migrationDir,end);check(staged.length===end);
  check(prefix(await getHistory(),migrationPins.slice(0,end))===count);
  if(count<end){run(['d1','migrations','apply',...args]);}
  check(prefix(await getHistory(),migrationPins.slice(0,end))===end);schema=referenceSchema(files,end);schemaEqual(await read(schemaSQL),schema);count=end;exactOne(await read(ownerSQL),'n',1);
 };
 const first=Math.min(q.stage,8);await stageFiles(first);const tables=domainTables(schema);empty((await read(countSQL(tables)))[0],tables);
 target(await getProject(),q.databaseId,basePolicies);
 await write(seed.initialise,1);exactOne(await read(seed.verifyInitial),'exact_domain_initial_state',1);
 mark('AUTHORITY_INITIALISED');
 if(q.stage===9){
  // ONLY fresh, never enabled domain policies; not a restore or quiescence
  // recovery operation. Existing activated P0/P1 users must use reviewed
  // controlled recovery instead of this initial setup.
  await write(seed.disable,1);exactOne(await read(seed.verifyDisabled),'exact_domain_disabled',1);
  target(await getProject(),q.databaseId,basePolicies);await stageFiles(9);
  const re=freshReenableSQL(seed.verifyInitial);
  exactOne(await read(re.verifyDisabled),'exact_domain_initial_state',1);
  empty((await read(countSQL(tables.filter(n=>n!=='tx_authority'))))[0],tables.filter(n=>n!=='tx_authority'));
  target(await getProject(),q.databaseId,basePolicies);
  await write(re.enable,1);exactOne(await read(seed.verifyInitial),'exact_domain_initial_state',1);
  const g=onboard.ownerPrimaryGatewayOnboarding(raw);
  // One documented D1 query batch, never split into individual remote calls.
  // Native atomic failure test and final protected review are prerequisites.
  const ack=await request(dbRoute,'POST',{sql:g.initialiseGateway});
  check(Array.isArray(ack.result)&&ack.result.length===5&&ack.result.every(x=>x.success===true),'PCC_GATEWAY_BATCH_ACK_UNKNOWN');
  exactOne(await read(g.verifyGateway),'exact_gateway_initial_state',1);mark('GATEWAY_INITIALISED');
 }
 mark('MIGRATIONS_VERIFIED');report('MIGRATIONS_VERIFIED');
 const scope={origin:c.origin,ownerId:c.ownerId,recipient:c.recipient,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision};
 const policies={PCC_OWNER_PRIMARY_TASKS_POLICY:JSON.stringify({mode:'owner-primary-tasks-v1',...scope,cursorKeyHex:randomBytes(32).toString('hex'),dueReminders:true}),PCC_PUBLIC_NEWS_POLICY:JSON.stringify({mode:'public-metadata-cache-v1',...scope,revision:1,validUntil:new Date(Date.now()+89*86400000).toISOString()})};
 if(q.stage===9)policies.PCC_OWNER_PRIMARY_GATEWAY_POLICY=onboard.ownerPrimaryGatewayOnboarding(raw).policy;
 fs.writeFileSync(path.join(work,'domain-policies.json'),JSON.stringify(policies),{flag:'wx',mode:0o600});
 // Narrow named production secret PATCH only; no auth/config/settings values
 // sent, no broad replacement, no retry. Read back names/types after each.
 const current=[...basePolicies];for(const [name,value] of Object.entries(policies)){
  target(await getProject(),q.databaseId,current);
  await request(projectRoute,'PATCH',{deployment_configs:{production:{env_vars:{[name]:{type:'secret_text',value}}}}});
  current.push(name);target(await getProject(),q.databaseId,current);
 }
 await verifyRemote({stage:q.stage,files,db:q.databaseId,pagesRequest:request,d1Request:request});
 mark('SETUP_VERIFIED');report('VERIFIED');
 // S01 automation uses separate reviewed account-restricted Pages Edit and
 // D1 Read credentials, never the owner bearer above. No deployment here.
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await main();}catch{console.error('PCC_SETUP_STOP_RECONCILE_ACTUAL_STATE_NO_RETRY');process.exitCode=1;}
}
