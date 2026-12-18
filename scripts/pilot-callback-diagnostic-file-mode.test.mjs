// Actual isolated Wrangler file-mode re-arm, no remote resource or real identity.
import test from 'node:test';
import a from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),cli=join(root,'node_modules/.bin/wrangler');
test('existing epoch2 diagnostic arm/read/clean through locked native Wrangler file mode',{timeout:240000},t=>{
 const state=mkdtempSync(join(tmpdir(),'pcc-rearm-native-'));t.after(()=>rmSync(state,{recursive:true,force:true}));
 const env={PATH:process.env.PATH,HOME:state,TMPDIR:state,CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false',CLOUDFLARE_INCLUDE_PROCESS_ENV:'false'};
 const cfg=JSON.parse(readFileSync(join(root,'wrangler.hosted-pilot.template.jsonc'),'utf8'));
 a.equal(cfg.workers_dev,false);a.equal(cfg.preview_urls,false);a.deepEqual(cfg.routes,[]);
 cfg.main=resolve(root,cfg.main);cfg.assets.directory=resolve(root,cfg.assets.directory);
 cfg.d1_databases[0]={...cfg.d1_databases[0],database_name:'pcc-hosted-synthetic-pilot-db',database_id:'00000000-0000-4000-8000-000000000007',migrations_dir:resolve(root,'migrations/hosted-pilot')};
 const config=join(state,'wrangler.json');writeFileSync(config,JSON.stringify(cfg),{flag:'wx',mode:0o600});
 const subject=join(state,'subject.json'),wrong=join(state,'wrong.json');for(const [p,s] of [[subject,'synthetic-subject'],[wrong,'different-subject']])writeFileSync(p,JSON.stringify({issuer:'https://huggingface.co',subject:s}),{flag:'wx',mode:0o600});
 let n=0;
 const invoke=(bin,args)=>spawnSync(bin,args,{cwd:root,env,encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024});
 const exec=(file,pass=true)=>{const x=invoke(cli,['d1','execute','DB','--local','--config',config,'--persist-to',join(state,'d1'),'--file',file,'--json']);a.equal(x.error,undefined);if(!pass){a.notEqual(x.status,0,'invalid rearm must fail');return null;}a.equal(x.status,0,'local native D1 file execution failed');const result=JSON.parse(x.stdout);a.ok(Array.isArray(result)&&result.length&&result.every(v=>v.success===true));return result;};
 const sql=(s,pass=true)=>{const p=join(state,'synthetic-'+(++n)+'.sql');writeFileSync(p,s,{flag:'wx',mode:0o600});return exec(p,pass);};
 const phase=(p,identity=subject,pass=true)=>{const out=join(state,p+'-'+(++n)+'.sql');const x=invoke(process.execPath,[join(root,'scripts/pilot-seed.mjs'),p,identity,out]);a.equal(x.status,0,'offline SQL generation failed');const result=exec(out,pass);if(pass&&p.startsWith('rearm-'))a.deepEqual(result.at(-1).results,[{exact_rearm_state:1}]);return result;};
 const one=q=>sql(q).at(-1).results[0];
 for(const f of ['0001_auth.sql','0002_scope_preferences.sql'])exec(join(root,'migrations/hosted-pilot',f));
 // Synthetic local replica of already prepared/disabled epoch2; do not repeat
 // the independently accepted epoch1->2 rearm test.
 sql("INSERT INTO auth_owner_authority VALUES('pilot-owner','https://huggingface.co','synthetic-subject',2,0,0); INSERT INTO app_owner_scope VALUES('pilot-owner','pilot-recipient',2,1,2,0,0); INSERT INTO app_preferences VALUES('pilot-owner','dark','comfortable',1); INSERT INTO auth_session VALUES('old-token','old-session','pilot-owner','https://huggingface.co','synthetic-subject',2,1000,28801000,'synthetic-sealed',1);");
 phase('rearm-verify-disabled');phase('rearm-verify-disabled',wrong,false);
 const script=(name,pass=true)=>exec(join(root,'scripts','pilot-callback-diagnostic-'+name+'.sql'),pass);
 a.deepEqual(script('arm').at(-1).results,[{diagnostic_armed:1}]);a.deepEqual(script('read').at(-1).results,[{stage:'ARMED'}]);
 phase('rearm-enable');phase('rearm-verify-enabled');
 a.deepEqual(script('read').at(-1).results,[]);script('arm',false);script('clean',false);
 // Callback stage storage is independently tested using the real native entry.
 // This simulates its terminal enum for operator read/clear file-mode only.
 sql("UPDATE pcc_callback_diagnostic SET stage='CLAIMS_NONCE' WHERE slot=1 AND stage='ARMED';");
 phase('rearm-disable');phase('rearm-verify-disabled');
 a.deepEqual(script('read').at(-1).results,[{stage:'CLAIMS_NONCE'}]);
 a.deepEqual(script('clean').at(-1).results,[{diagnostic_cleared:1}]);a.deepEqual(script('read').at(-1).results,[]);
 a.deepEqual(one('SELECT (SELECT epoch FROM auth_owner_authority) AS epoch,(SELECT config_revision FROM app_owner_scope) AS revision,(SELECT active FROM auth_owner_authority) AS authority,(SELECT enabled FROM app_owner_scope) AS scope,(SELECT count(*) FROM auth_session) AS retained,(SELECT count(*) FROM auth_session WHERE revoked=0) AS active;'),{epoch:2,revision:2,authority:0,scope:0,retained:1,active:0});
 console.log(JSON.stringify({phase:'diagnostic-native-file-mode',passed:true,epoch2Retained:true,activeArmReadCleanDenied:true,onlyStageReadback:true,cleared:true,oldSessionRevoked:true,noRemote:true}));
});
