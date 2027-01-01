// Reviewed read-only deployment gate. No DDL or records returned.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import {fileURLToPath} from 'node:url';
export function check(b,c="PCC_DENIED"){if(!b)throw Error(c)}
export function prefix(names,expected){check(Array.isArray(names)&&names.length>=2&&names.length<=expected.length&&names.every((n,i)=>n===expected[i].name),"PCC_HISTORY_DENIED");return names.length}
export function schemaEqual(actual,expected){const normalize=rows=>{check(Array.isArray(rows)&&rows.length<=128,"PCC_SCHEMA_DENIED");const seen=new Set();return rows.map(x=>{check(x&&["table","index","trigger","view"].includes(x.type)&&typeof x.name==="string"&&/^[A-Za-z0-9_]{1,128}$/.test(x.name)&&typeof x.tbl_name==="string"&&typeof x.sql==="string"&&x.sql.length<=100000&&!seen.has(x.name),"PCC_SCHEMA_DENIED");seen.add(x.name);return [x.type,x.name,x.tbl_name,x.sql.trim().replace(/;$/,"")]}).sort((a,b)=>a[1]<b[1]?-1:a[1]>b[1]?1:0)};check(JSON.stringify(normalize(actual))===JSON.stringify(normalize(expected)),"PCC_SCHEMA_DRIFT");return true}
// Exact historical retained blank diagnostic table only. DDL pinned from
// a02e88bc / arm blob 5d32cc7a; retention 6e7e5e64, cleanup b50a9b5b.
// Never delete, read stage values, accept a nonempty slot or ignore a schema name.
export const retainedDiagnosticDDL="CREATE TABLE IF NOT EXISTS pcc_callback_diagnostic(slot INTEGER PRIMARY KEY CHECK(slot=1),stage TEXT NOT NULL CHECK(stage IN('ARMED','CALLBACK_ENTERED','QUERY','COOKIE','ACTIVE_SESSION','FLOW_INPUT','LOGIN_CONSUME','LOGIN_ROW','LOGIN_DECRYPT','FLOW_BINDING','TOKEN_INPUT','TOKEN_TRANSPORT','TOKEN_HTTP','TOKEN_BODY','TOKEN_SHAPE','JWT_HEADER','JWKS_TRANSPORT','JWKS_HTTP','JWKS_BODY','JWKS_SELECTION','JWKS_KEY','SIGNATURE','CLAIMS_CLOCK','CLAIMS_ISSUER','CLAIMS_SUBJECT','CLAIMS_AUDIENCE','CLAIMS_NONCE','CLAIMS_TIME','TOKEN_HASH','TOKEN_TIME','FLOW_TIME','FLOW_IDENTITY','SESSION_ISSUE','COMPLETE')));";
export const diagnosticEmptySQL="SELECT COUNT(*) AS n FROM pcc_callback_diagnostic";
function retainedDiagnosticReference(){
 const scratch=new DatabaseSync(':memory:');try{scratch.exec(retainedDiagnosticDDL);const rows=scratch.prepare(schemaSQL).all();check(rows.length===1&&rows[0].type==='table'&&rows[0].name==='pcc_callback_diagnostic'&&rows[0].tbl_name==='pcc_callback_diagnostic','PCC_DIAGNOSTIC_REFERENCE_DENIED');return rows[0];}finally{scratch.close();}
}
export async function verifyCompatibleSchema(read,reference,requiredRetained){
 const actual=await read(schemaSQL);
 check(Array.isArray(actual),'PCC_SCHEMA_DENIED');
 const retained=actual.some(row=>row?.name==='pcc_callback_diagnostic');
 check(requiredRetained===undefined||retained===requiredRetained,'PCC_DIAGNOSTIC_RETENTION_DRIFT');
 check(Array.isArray(reference)&&!reference.some(row=>row?.name==='pcc_callback_diagnostic'),'PCC_DIAGNOSTIC_REFERENCE_DENIED');
 const expected=retained?[...reference,retainedDiagnosticReference()]:reference;
 // Full exact comparison includes the historical row and every other object.
 // A forged name, altered CHECK, extra index/trigger/table still denies.
 schemaEqual(actual,expected);
 if(retained){const rows=await read(diagnosticEmptySQL);check(Array.isArray(rows)&&rows.length===1&&Object.keys(rows[0]??{}).length===1&&rows[0]?.n===0,'PCC_DIAGNOSTIC_NOT_EMPTY');}
 return {schema:expected,retainedDiagnostic:retained};
}
export function target(project,db,required,optional=[]){const p=project?.deployment_configs?.production,v=project?.deployment_configs?.preview;check(project?.name==="taiyou-home"&&project.subdomain==="taiyou-home.pages.dev"&&project.production_branch==="release-pilot-verified"&&p&&v&&/^2025-12-01(?:T00:00:00(?:\.000)?Z)?$/.test(p.compatibility_date)&&p.fail_open===false&&(!Object.hasOwn(p,"always_use_latest_compatibility_date")||p.always_use_latest_compatibility_date===false)&&JSON.stringify(p.compatibility_flags)===JSON.stringify(["fetch_redirect_error"])&&p.d1_databases?.DB?.id===db&&Object.keys(p.d1_databases).length===1&&Object.keys(v.d1_databases??{}).length===0&&Object.keys(v.env_vars??{}).length===0,"PCC_TARGET_DENIED");const e=p.env_vars??{};check(required.every(k=>e[k]?.type==="secret_text")&&Object.keys(e).every(k=>[...required,...optional].includes(k)&&e[k]?.type==="secret_text"),"PCC_POLICY_DENIED");return true}
export function readReply(x){check(x?.success===true&&Array.isArray(x.result)&&x.result.length===1&&x.result[0]?.success===true&&Array.isArray(x.result[0].results)&&x.result[0]?.meta?.changed_db!==true,"PCC_READ_DENIED");return x.result[0].results}
export function ready(x){check(x&&x.authorities===1&&x.current===1&&x.open_attempts===0&&x.guards===0,"PCC_DOMAIN_DENIED");return true}
export function gatewayReady(x){check(x&&x.gateway===1&&x.retained===1,"PCC_GATEWAY_DENIED");return true}
export function initialOnly(x){check(x&&x.n===0,"PCC_INITIAL_DENIED");return true}
export const migrationPins=Object.freeze([
  {
    "name": "0001_auth.sql",
    "blob": "9d659e27137920037a66cffadab112e425d15b9143ba9bc33cb591b834b2ada1"
  },
  {
    "name": "0002_scope_preferences.sql",
    "blob": "8605f18cc980ce0892b843b01e48d2307f5d70630be4233d493ab5e08146fe53"
  },
  {
    "name": "0003_mvp_read_storage.sql",
    "blob": "c22ec4594328ea645f4d67e389987cc45155ce6cc50496d7c561f4ff7b937c27"
  },
  {
    "name": "0004_mvp_write_storage.sql",
    "blob": "3bf98b1f6484ef4ffdc7a839876c37f5eb25cee5e188f8ba09d94d57086e73d9"
  },
  {
    "name": "0005_mvp_intelligence_review.sql",
    "blob": "94a9e1f0b14a944164c173427c7d658ad7b03f74811bd148bbc9c214615b4896"
  },
  {
    "name": "0006_mvp_briefing_acquisition.sql",
    "blob": "9f1027c42cd27b099b0b48fdf6f2ff609da3ef1e0ccee8ea183aea78be0e1a27"
  },
  {
    "name": "0007_mvp_public_news_cache.sql",
    "blob": "78848a711d84f594e1843b404f432f6a7bdd1e7b2d6d7a7f957c973ad7e29282"
  },
  {
    "name": "0008_mvp_public_news_expansion.sql",
    "blob": "8c2fa3f3f25c1ee795c57110c342ae3fbd861d0387a36e42fb375b37ada642cd"
  },
  {
    "name": "0009_mvp_gateway_primary.sql",
    "blob": "e29006d680e006e3a5cc5eb6532afaea4b02b80241df485e0ddb532272a16574"
  },
  {
    "name": "0010_mvp_public_ai_attempt.sql",
    "blob": "fdbdc7508d9f204a1c91a2da745f71f50ca657ba56a91a627cc31543e3ea3e14"
  }
]);
// Additive tables the owner applies when ready. Production may hold none, some or all
// of them, so the same release passes before and after. 0010 stays with the public AI.
export const optionalMigrationPins=Object.freeze([
 {name:'0011_private_records.sql',blob:'d26fc0d817b71d878048c7009eaadf57a860bbb1469f1240fae345734d40dcc6'},
 {name:'0012_wellness_records.sql',blob:'b9f58620048e979d512650e8352eb287f817ce061d5648acdf4cf1072aedf73e'},
 {name:'0013_news_schedule_cache.sql',blob:'7180d5ee2691232f0072d4fd996a53cadfaa4af90b8e1a38f2f6982f95d95ac6'},
 {name:'0015_gateway_link_icons.sql',blob:'e3bba436aa2754e785f8c8942fbeeb592aae0db49e85c684c2f346c19ead93b3'},
 {name:'0016_bill_records.sql',blob:'4fa8703303f10fd46d6f93803f3d4b45277401447f6bbc9c9336d183e0b86b89'},
 {name:'0017_remembered_browsers.sql',blob:'1ef6f8b0002a411242022b2c1bb78307756ab613eec337b66c30b0cd8e93d1a4'},
 // 0014 is left out: it belongs to a change that is not merged yet.
 {name:'0018_wellness_workouts.sql',blob:'f2174bf12dbe1832ec09207f0ed49bf630d2dd0cf102a21cae1da0849243ac76'},
 {name:'0019_task_sealing.sql',blob:'ff3b4ed95a146c88a36367c961173ae76c2dff66638e6710816816a167c98541'},
 {name:'0020_task_email_slot.sql',blob:'bda00b6af459d5f448fee0e27159987406bcc8e703ee07eef52dde2f1861f8eb'},
 {name:'0021_page_records.sql',blob:'dae3db28804b51fe6218f4da7c9f03a34b7fdcce2c587f379707c557fdb77853'}
]);
export const schemaSQL="SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND substr(name,1,7)<>'sqlite_' AND name NOT IN('_cf_KV','d1_migrations') ORDER BY name";
export const historySQL="SELECT name FROM d1_migrations ORDER BY id";
export const readySQL="SELECT (SELECT COUNT(*) FROM tx_authority) AS authorities,(SELECT COUNT(*) FROM tx_authority t JOIN app_owner_scope s ON s.owner=t.owner AND s.recipient=t.recipient AND s.authority_epoch=t.authority_epoch AND s.recovery_epoch=t.recovery_epoch AND s.config_revision=t.config_revision JOIN auth_owner_authority a ON a.owner=s.owner AND a.epoch=s.authority_epoch WHERE t.enabled=1 AND t.reconciled=1 AND t.session IS NULL AND t.authority IS NULL AND s.enabled=1 AND s.reconciled=1 AND a.active=1 AND a.reconciled=1) AS current,(SELECT COUNT(*) FROM tx_attempt WHERE state='open') AS open_attempts,(SELECT COUNT(*) FROM tx_batch_guard) AS guards";
export const gatewaySQL="SELECT (SELECT COUNT(*) FROM tx_source WHERE kind='gateway-directory' AND id='directory') AS gateway,(SELECT COUNT(*) FROM tx_source s JOIN tx_authority a ON a.owner=s.owner JOIN tx_retention t ON t.source_key=s.source_key AND t.owner=s.owner AND t.recipient=a.recipient AND t.recovery_epoch=a.recovery_epoch AND t.allowed=1 WHERE s.kind='gateway-directory' AND s.id='directory') AS retained";
export const basePolicies=['PCC_AUTH_KEY_HEX','PCC_PILOT_CONFIG'];
export const policyNames=stage=>[...basePolicies,'PCC_OWNER_PRIMARY_TASKS_POLICY','PCC_PUBLIC_NEWS_POLICY',...(stage>=9?['PCC_OWNER_PRIMARY_GATEWAY_POLICY']:[])];
export const optionalAI=stage=>stage>=10?['PCC_PUBLIC_AI_POLICY','PCC_PUBLIC_AI_GROQ_KEY','PCC_PUBLIC_AI_CF_KEY','PCC_PUBLIC_AI_CF_ACCOUNT']:[];
// Greeting name, weather area, calendar address, private record key, news scheduler token, backup and task email settings: a release must work with or without them.
// Listed here so target() still requires secret_text and denies it in preview.
export const optionalPolicies=stage=>[...(stage>=9?['PCC_OWNER_PRESENTATION','PCC_WEATHER_LOCATION','PCC_GOOGLE_CALENDAR_ICS_URL','PCC_PRIVATE_DATA_KEY','PCC_NEWS_SCHEDULER_TOKEN','PCC_BACKUP_DATASET','PCC_BACKUP_HF_TOKEN','PCC_BACKUP_PUBLIC_KEY','PCC_BACKUP_SCHEDULER_TOKEN','PCC_TASK_EMAIL_SCHEDULER_TOKEN','PCC_TASK_EMAIL_SENDER','PCC_TASK_EMAIL_APP_PASSWORD','PCC_TASK_EMAIL_RECIPIENT']:[]),...optionalAI(stage)];
export function pinnedFiles(dir,stage){
 check([7,8,9,10].includes(stage),'PCC_STAGE_DENIED');
 const expected=migrationPins.slice(0,stage),names=fs.readdirSync(dir).filter(n=>n.endsWith('.sql')).sort();
 check(JSON.stringify(names)===JSON.stringify(expected.map(x=>x.name)),'PCC_FILES_DENIED');
 return expected.map(p=>readPinned(dir,p));
}
// Opens once and checks and reads that descriptor, so a swapped file cannot slip in between.
// Windows has no O_NOFOLLOW, so the name must also still be that same file and not a link.
// O_NONBLOCK keeps a FIFO from stalling the open before it is refused.
function readRegular(f){
 const {O_RDONLY,O_NOFOLLOW=0,O_NONBLOCK=0}=fs.constants,fd=fs.openSync(f,O_RDONLY|O_NOFOLLOW|O_NONBLOCK);
 try{
  const opened=fs.fstatSync(fd,{bigint:true}),named=fs.lstatSync(f,{bigint:true});
  check(opened.isFile()&&!named.isSymbolicLink()&&named.ino===opened.ino&&opened.size<=200000n);
  return fs.readFileSync(fd);
 }finally{fs.closeSync(fd);}
}
function readPinned(dir,p){
 const b=readRegular(path.join(dir,p.name));check(!b.includes(Buffer.from('\r\n')),'PCC_LF_CHECKOUT_REQUIRED');check(createHash('sha256').update('blob '+b.length+'\0').update(b).digest('hex')===p.blob,'PCC_PIN_DENIED');return {name:p.name,sql:b.toString('utf8')};
}
// Read from the trusted control checkout that runs this gate.
export function pinnedOptionalFiles(dir=fileURLToPath(new URL('../migrations/optional',import.meta.url))){
 check(JSON.stringify(fs.readdirSync(dir).filter(n=>n.endsWith('.sql')).sort())===JSON.stringify(optionalMigrationPins.map(x=>x.name)),'PCC_FILES_DENIED');
 return optionalMigrationPins.map(p=>readPinned(dir,p));
}
// The numbered history must stay exact; optional names may appear once each.
export function splitHistory(names,stage){
 check(Array.isArray(names),'PCC_HISTORY_DENIED');
 const known=new Set(optionalMigrationPins.map(x=>x.name)),optional=names.filter(n=>known.has(n));
 check(new Set(optional).size===optional.length,'PCC_HISTORY_DENIED');
 return {count:prefix(names.filter(n=>!known.has(n)),migrationPins.slice(0,stage)),optional};
}
export function referenceSchema(files,count,extra=[]){
 check(Number.isInteger(count)&&count>=2&&count<=files.length);
 const db=new DatabaseSync(':memory:');try{db.exec('PRAGMA foreign_keys=ON');for(let i=0;i<count;i++){if(i===8)db.exec("INSERT INTO tx_authority VALUES('schema-fixture','schema-recipient',NULL,NULL,1,1,1,0,0,0)");db.exec('BEGIN IMMEDIATE');try{db.exec(files[i].sql);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}for(const f of extra)db.exec(f.sql);check(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok'&&db.prepare('PRAGMA foreign_key_check').all().length===0);return db.prepare(schemaSQL).all();}finally{db.close();}
}
// Only fixed, sanitised provider classifications; no body/message/URL/SQL output.
export const providerFailureCodes=Object.freeze(["PCC_CF_PAGINATION_PARAMETER_DENIED","PCC_CF_AUTH_DENIED","PCC_CF_NOT_FOUND","PCC_CF_RATE_LIMITED","PCC_CF_BAD_REQUEST","PCC_CF_CONFLICT","PCC_CF_SERVICE_UNAVAILABLE","PCC_CF_HTTP_DENIED","PCC_CF_RESPONSE_INVALID","PCC_CF_API_DENIED","PCC_CF_TIMEOUT","PCC_CF_TRANSPORT_FAILED"]);
export async function cloudflareReply(send){
 let res;try{res=await send();}catch(e){throw Error(e?.name==='TimeoutError'||e?.name==='AbortError'?'PCC_CF_TIMEOUT':'PCC_CF_TRANSPORT_FAILED');}
 let body;try{body=await res.json();}catch{body=null;}
 const status=res.status;
 if(!res.ok){
  const code=status===400&&Array.isArray(body?.errors)&&body.errors.some(e=>e?.code===8000024)?'PCC_CF_PAGINATION_PARAMETER_DENIED':
    status===401||status===403?'PCC_CF_AUTH_DENIED':status===404?'PCC_CF_NOT_FOUND':status===429?'PCC_CF_RATE_LIMITED':
    status===400||status===422?'PCC_CF_BAD_REQUEST':status===409?'PCC_CF_CONFLICT':
    status>=500&&status<=599?'PCC_CF_SERVICE_UNAVAILABLE':'PCC_CF_HTTP_DENIED';
  throw Error(code);
 }
 check(body&&typeof body==='object'&&!Array.isArray(body)&&typeof body.success==='boolean','PCC_CF_RESPONSE_INVALID');
 check(body.success===true,'PCC_CF_API_DENIED');return body;
}
export function api(account,token,transport=fetch){
 check(typeof account==='string'&&/^[a-f0-9]{32}$/i.test(account)&&typeof token==='string'&&token.length>=16&&!/[\x00-\x20\x7f]/.test(token),'PCC_CREDENTIAL_DENIED');
 return async(route,method='GET',body)=>{check(/^\/(?:pages\/projects\/taiyou-home|d1\/database\/[a-f0-9-]{36}(?:\/query)?)$/i.test(route));check((route==='/pages/projects/taiyou-home'&&['GET','PATCH'].includes(method))||(/^\/d1\/database\/[a-f0-9-]{36}$/i.test(route)&&method==='GET')||(/^\/d1\/database\/[a-f0-9-]{36}\/query$/i.test(route)&&method==='POST'),'PCC_CF_BAD_REQUEST');return cloudflareReply(()=>transport('https://api.cloudflare.com/client/v4/accounts/'+account+route,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000),...(body===undefined?{}:{body:JSON.stringify(body)})}));};
}
export function readD1(request,db){
 check(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(db));const allowed=new Set([schemaSQL,historySQL,readySQL,gatewaySQL,diagnosticEmptySQL]);return async sql=>{check(allowed.has(sql),'PCC_READ_ONLY_SQL_DENIED');return readReply(await request('/d1/database/'+db+'/query','POST',{sql}));};
}
export async function verifyRemote({stage,files,db,pagesRequest,d1Request}){
 target((await pagesRequest('/pages/projects/taiyou-home')).result,db,policyNames(stage),optionalPolicies(stage));
 const meta=(await d1Request('/d1/database/'+db)).result;check(meta?.uuid===db&&meta.name==='pcc-hosted-synthetic-pilot-db');
 const read=readD1(d1Request,db),history=async()=>(await read(historySQL)).map(x=>x.name),applied=await history(),{count,optional}=splitHistory(applied,stage);check(count===stage,'PCC_PENDING_MIGRATIONS_DENIED');
 const available=pinnedOptionalFiles(),reference=referenceSchema(files,count,optional.map(n=>available.find(f=>f.name===n))),compatibility=await verifyCompatibleSchema(read,reference);
 const a=await read(readySQL);check(a.length===1);ready(a[0]);if(stage>=9){const g=await read(gatewaySQL);check(g.length===1);gatewayReady(g[0]);}check(JSON.stringify(await history())===JSON.stringify(applied),'PCC_HISTORY_DENIED');await verifyCompatibleSchema(read,reference,compatibility.retainedDiagnostic);return true;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{const [dir,n]=process.argv.slice(2),stage=Number(n);check(process.argv.length===4);await verifyRemote({stage,files:pinnedFiles(dir,stage),db:process.env.PCC_EXISTING_D1_ID,pagesRequest:api(process.env.CLOUDFLARE_ACCOUNT_ID,process.env.PCC_PAGES_TOKEN),d1Request:api(process.env.CLOUDFLARE_ACCOUNT_ID,process.env.PCC_D1_READ_TOKEN)});console.log('PCC_PRODUCTION_SCHEMA_COMPATIBLE');}catch{console.error('PCC_PRODUCTION_PREREQUISITES_DENIED');process.exitCode=1;}}
