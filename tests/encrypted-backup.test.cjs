const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const {createPagesApplication}=require('../.build/apps/api/src/pages-entry');
const {createBackupStatus,expiredDays}=require('../.build/apps/api/src/modules/backup/backup-run');
const {EMPTIED_TABLES}=require('../.build/apps/api/src/modules/backup/export'),{MIN_SEALED_LENGTH}=require('../.build/apps/api/src/modules/backup/seal');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records'),{sealTask}=require('../.build/apps/api/src/core/task-content');
const {decodeBackupStatus}=require('../.build/packages/shared-core/backup-status');
const {backupLine}=require('../.build/apps/web/src/modules/backup/backup-client');
const origin='https://fixture-pcc.pages.dev',dataset='sample-owner/sample-store',night=Date.parse('2027-01-31T20:47:00Z');
const script=(name,...args)=>spawnSync(process.execPath,[path.join(__dirname,'../scripts/'+name),...args],{encoding:'utf8'});
// The same script, but a file that is there is not seen beforehand, as if it appeared a moment later.
const lateScript=(name,...args)=>spawnSync(process.execPath,['--import',"data:text/javascript,import fs from 'node:fs';fs.existsSync=()=>false",path.join(__dirname,'../scripts/'+name),...args],{encoding:'utf8'});
const schema=db=>db.prepare("SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND substr(name,1,7)<>'sqlite_' ORDER BY name").all();
// The real tables with invented rows. Nothing here comes from the live site.
async function database(box){
 const db=new DatabaseSync(':memory:'),folder=path.join(__dirname,'../migrations'),read=name=>db.exec(fs.readFileSync(path.join(folder,name),'utf8'));
 db.exec('CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)');
 for(const name of fs.readdirSync(path.join(folder,'hosted-pilot')).sort()){
  if(name.startsWith('0009'))db.exec("INSERT INTO tx_authority VALUES('sample','sample-recipient',NULL,NULL,1,1,1,0,0,0)");
  read('hosted-pilot/'+name);db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(name);
 }
 for(const name of fs.readdirSync(path.join(folder,'optional')).sort())read('optional/'+name);
 db.exec(`INSERT INTO auth_owner_authority VALUES('sample','https://issuer.invalid','sample-subject',1,1,1);INSERT INTO app_owner_scope VALUES('sample','sample-recipient',1,1,1,1,1);
  INSERT INTO app_preferences VALUES('sample','dark','comfortable',1);INSERT INTO d1_migrations VALUES(9007199254740993,'large number','2027-01-01');INSERT INTO pcc_public_news_cache VALUES('un-geneva',1,21600001,NULL)`);
 db.prepare("INSERT INTO tx_source VALUES('sample-key','sample','task','one',1,0,?)").run(JSON.stringify({title:'Zebra "crossing" \\ ಕನ್ನಡ 🎉\n'}));
 db.prepare("INSERT INTO private_record VALUES('sample','note','one',1,5,6,0,'write-one',?)").run(await box.seal({owner:'sample',kind:'note',id:'one',revision:1},{title:'Sealed zebra'}));
 db.exec("INSERT INTO private_record VALUES('sample','note','two',2,5,6,1,'write-two',NULL)");
 // Planner encryption and the task email.
 db.prepare("INSERT INTO tx_source VALUES('sealed-key','sample','task','two',1,0,?)").run(await sealTask({ownerScope:'sample',kind:'task',id:'two',revision:1,title:'Sealed zebra',category:null,milestones:[],deleted:false},box));
 db.exec("INSERT INTO task_sealing VALUES(1);INSERT INTO pcc_task_email_slot VALUES('2027-01-31-18',1800000000000)");
 // A large row id in the last table, and a trigger whose name sorts before its view.
 db.exec('CREATE TABLE zz_sample(id INTEGER PRIMARY KEY,value);INSERT INTO zz_sample VALUES(9007199254740993,1.5);CREATE VIEW zz_view AS SELECT id FROM zz_sample;CREATE TRIGGER aa_view INSTEAD OF INSERT ON zz_view BEGIN SELECT 1; END');
 return db;
}
// A local stand-in for the provider. Every request goes to 127.0.0.1.
async function provider(t){
 const state={private:true,files:new Map([['.gitattributes','text']]),lose:false,mute:false,moved:false,stuck:false,requests:[],squashes:0};let commits=1;
 const server=http.createServer(async(request,response)=>{
  let body='';for await(const chunk of request)body+=chunk;
  state.requests.push({method:request.method,url:request.url,body});
  const answer=(status,value)=>{response.writeHead(status,{'Content-Type':'application/json'});response.end(JSON.stringify(value));};
  if(request.headers.authorization!=='Bearer '+state.token)return answer(401,{error:'synthetic'});
  if(state.moved){response.writeHead(307,{Location:'/api/datasets/sample-owner/other'});return response.end();}
  const root='/api/datasets/'+dataset,sha=commits.toString(16).padStart(40,'0');
  if(request.url===root+'?blobs=true')return answer(200,{id:dataset,private:state.private,sha,siblings:[...state.files].map(([rfilename,text])=>({rfilename,size:text.length}))});
  if(request.url===root+'/super-squash/main'){if(state.stuck)return answer(500,{});state.squashes++;return answer(200,{commitId:sha});}
  a.equal(request.url,root+'/commit/main');const [header,...lines]=body.split('\n').map(x=>JSON.parse(x));
  a.deepEqual(header,{key:'header',value:{summary:'Backup',description:'',parentCommit:sha}});
  for(const {key,value} of lines){if(key==='file'){if(!state.lose)state.files.set(value.path,value.content);}else{a.equal(key,'deletedFile');state.files.delete(value.path);}}
  commits++;if(state.mute)return answer(502,{});answer(200,{success:true,commitOid:'synthetic'});
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));t.after(()=>{server.close();server.closeAllConnections();});
 const base='http://127.0.0.1:'+server.address().port;
 state.transport=(url,init)=>{a.ok(url.startsWith('https://huggingface.co/api/datasets/'));a.equal(init.redirect,'manual');return fetch(url.replace('https://huggingface.co',base),init);};
 return state;
}
async function fixture(t){
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-backup-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
 a.equal(script('pcc-backup-keys.mjs',folder).status,0);
 const file=name=>path.join(folder,name),text=name=>fs.readFileSync(file(name),'utf8').trim();
 const box=await createPrivateRecordBox('ab'.repeat(32)),db=await database(box);
 const store=await provider(t);store.token='hf_'+'S'.repeat(34);let reads=0;
 const DB={prepare:sql=>({bind:(...args)=>({sql,args})}),async batch(list){reads++;return list.map(({sql,args})=>({success:true,results:db.prepare(sql).all(...args)}));}};
 const config={mode:'owner-read-only',origin,ownerId:'sample',subject:'sample-subject',recipient:'sample-recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1};
 const off={DB,ASSETS:{fetch:async()=>new Response('page')},PCC_PILOT_CONFIG:JSON.stringify(config),PCC_AUTH_KEY_HEX:'cd'.repeat(32)};
 const token=text('PCC_BACKUP_SCHEDULER_TOKEN.txt'),env={...off,PCC_BACKUP_DATASET:dataset,PCC_BACKUP_HF_TOKEN:store.token,PCC_BACKUP_PUBLIC_KEY:text('PCC_BACKUP_PUBLIC_KEY.txt'),PCC_BACKUP_SCHEDULER_TOKEN:token};
 const run=async(now=night,use=env,bearer=token,method='POST')=>{const r=await createPagesApplication(store.transport,()=>now).fetch(new Request(origin+'/api/v1/scheduler/backup',{method,headers:{Authorization:'Bearer '+bearer}}),use);return [r.status,await r.text()];};
 const status=async(now=night,use=env)=>{const x=(await (await createBackupStatus(use,store.transport,()=>now)()).json()).data;a.deepEqual(decodeBackupStatus(x),x);return x;};
 const restore=(name,output,key='RECOVERY-KEY-keep-offline.txt')=>script('pcc-backup-restore.mjs',file(name),file(key),file(output));
 return {file,text,box,db,store,off,env,run,status,restore,reads:()=>reads};
}
test('a backup made by the app restores to the same database, sealed records included, and reveals nothing on the way',async t=>{
 const f=await fixture(t),printed=[];for(const name of ['log','info','warn','error','debug'])t.mock.method(console,name,(...x)=>printed.push(x));
 // Without settings, or without the exact call, nothing is read or sent.
 for(const attempt of [f.run(night,f.off),f.run(night,{...f.env,PCC_BACKUP_PUBLIC_KEY:'04'+'0'.repeat(128)}),f.run(night,{...f.env,PCC_BACKUP_HF_TOKEN:undefined}),f.run(night,f.env,'0'.repeat(64)),f.run(night,f.env,undefined,'GET')])a.deepEqual(await attempt,[404,'']);
 a.deepEqual(await f.status(night,f.off),{connected:false});a.equal(backupLine({connected:false}),null);
 a.equal((await f.status(night,{...f.env,PCC_BACKUP_HF_TOKEN:undefined})).state,'setting');a.equal(f.store.requests.length,0);a.equal(f.reads(),0);
 // Pictures of exercises, here more than a backup can hold, and what still waits unsealed for Workouts are left out.
 const id='00000000-0000-4000-8000-000000000001';f.db.exec(`INSERT INTO wellness_profile VALUES('sample','one',1,1,'${'x'.repeat(60)}');INSERT INTO wellness_workout VALUES('sample','one','workout-plan','plan',NULL,1,'${'x'.repeat(60)}');
  WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<40) INSERT INTO wellness_workout SELECT 'sample','one','workout-picture','picture-'||i,NULL,1,'${'x'.repeat(195000)}' FROM n;
  INSERT INTO wellness_workout_waiting VALUES('sample','one','${id}',2,'{}');INSERT INTO wellness_workout_waiting_picture VALUES('sample','one','${id}','sample',2,1,'{}')`);
 a.deepEqual(await f.run(),[200,'{"ok":true,"state":"saved"}']);a.deepEqual(await f.run(night+3*3600000),[200,'{"ok":true,"state":"already"}']);
 const sealed=f.store.files.get('2027-02-01.jwe');a.ok(sealed);a.deepEqual([...f.store.files.keys()],['.gitattributes','2027-02-01.jwe']);
 a.deepEqual(printed,[]);const sent=JSON.stringify(f.store.requests),names=schema(f.db).map(x=>x.name);
 for(const word of ['zebra','Zebra','sample-subject','pcc1.',...names])a.ok(!sent.includes(word),word);
 // 256 KiB steps plus a 16-byte tag, whatever is inside.
 a.equal((Buffer.from(sealed.split('.')[3],'base64url').length)%(256*1024),0);
 fs.writeFileSync(f.file('2027-02-01.jwe'),sealed);const out=f.restore('2027-02-01.jwe','restored.sqlite');a.equal(out.status,0,out.stderr);a.equal(out.stderr,'','no notice of Node that the guide does not describe');a.match(out.stdout,/^PCC_BACKUP_RESTORED made=2027-02-01T02:17:00\+05:30 tables=\d+ rows=\d+\nWARNING: the new file is NOT encrypted\./);
 a.match(spawnSync(process.execPath,[path.join(__dirname,'../scripts/pcc-backup-way-back.mjs'),'read',f.file('restored.sqlite'),f.file('readable.json')],{encoding:'utf8',input:''}).stdout,/^PCC_WAY_BACK_READ made=2027-02-01T02:17:00\+05:30 opened=0 not_opened=4 /);
 const copy=new DatabaseSync(f.file('restored.sqlite'));a.deepEqual(schema(copy),schema(f.db));
 for(const {name,type} of schema(f.db))if(type==='table'){
  const rows=db=>{const q=db.prepare('SELECT * FROM "'+name+'"');q.setReadBigInts(true);return q.all();};
  a.deepEqual(rows(copy),EMPTIED_TABLES.has(name)?[]:rows(f.db).filter(x=>x.kind!=='workout-picture'),name);
 }
 a.equal(f.db.prepare('SELECT COUNT(*) n FROM pcc_public_news_cache').get().n,1,'the live rows are untouched');
 const note=copy.prepare("SELECT sealed FROM private_record WHERE id='one'").get().sealed,kept=['wellness_workout','wellness_workout_waiting','wellness_workout_waiting_picture'].map(table=>copy.prepare('SELECT COUNT(*) n FROM '+table).get().n);copy.close();a.deepEqual(kept,[1,0,0],'only the plan');const scope={owner:'sample',kind:'note',id:'one',revision:1};
 a.deepEqual(await f.box.open(scope,note),{title:'Sealed zebra'});a.equal(await (await createPrivateRecordBox('ef'.repeat(32))).open(scope,note),null,'the private data key is still needed');
});
test('a changed backup or another recovery key opens nothing and leaves no file, and no existing file or key is replaced',async t=>{
 const f=await fixture(t);await f.run();const sealed=f.store.files.get('2027-02-01.jwe'),parts=sealed.split('.');
 const swap=(i,at)=>parts.map((p,n)=>n===i?p.slice(0,at)+(p[at]==='A'?'B':'A')+p.slice(at+1):p).join('.');
 fs.writeFileSync(f.file('good.jwe'),sealed);fs.writeFileSync(f.file('other.txt'),'1'.repeat(64));
 for(const [name,text] of Object.entries({body:swap(3,5000),tag:swap(4,3),header:swap(0,30),short:sealed.slice(0,-400)})){
  fs.writeFileSync(f.file(name),text);const r=f.restore(name,'bad.sqlite');a.equal(r.status,1,name);a.equal(r.stderr.trim(),'PCC_BACKUP_WRONG_KEY_OR_DAMAGED_FILE');a.ok(!fs.existsSync(f.file('bad.sqlite')));
 }
 a.equal(f.restore('good.jwe','bad.sqlite','other.txt').stderr.trim(),'PCC_BACKUP_WRONG_KEY_OR_DAMAGED_FILE');
 fs.writeFileSync(f.file('kept.sqlite'),'kept');a.equal(f.restore('good.jwe','kept.sqlite').status,1);a.equal(f.text('kept.sqlite'),'kept');
 const late=lateScript('pcc-backup-restore.mjs',f.file('good.jwe'),f.file('RECOVERY-KEY-keep-offline.txt'),f.file('kept.sqlite'));a.equal(late.status,1);a.match(late.stderr,/^PCC_BACKUP_OUTPUT_EXISTS /);a.equal(f.text('kept.sqlite'),'kept');
 a.deepEqual(fs.readdirSync(f.file('.')).filter(x=>x.endsWith('.sqlite')),['kept.sqlite'],'no unfinished copy stays behind');
 fs.mkdirSync(f.file('.git'));a.equal(f.restore('good.jwe','bad.sqlite').stderr.trim(),'PCC_BACKUP_OUTPUT_IS_IN_A_REPOSITORY');a.ok(!fs.existsSync(f.file('bad.sqlite')));fs.rmdirSync(f.file('.git'));
 // An old backup under a later name is refused, with the real date.
 fs.writeFileSync(f.file('2027-03-01.jwe'),sealed);const renamed=f.restore('2027-03-01.jwe','bad.sqlite');a.equal(renamed.status,1);a.equal(renamed.stderr.trim(),'PCC_BACKUP_NAME_HAS_ANOTHER_DATE made=2027-02-01T02:17:00+05:30');a.ok(!fs.existsSync(f.file('bad.sqlite')));
 const before=f.text('RECOVERY-KEY-keep-offline.txt');a.equal(script('pcc-backup-keys.mjs',f.file('.')).status,1);a.equal(f.text('RECOVERY-KEY-keep-offline.txt'),before);
 // One key file that is still there stops the run, and no new recovery key is left next to it.
 fs.mkdirSync(f.file('keys'));fs.writeFileSync(f.file('keys/PCC_BACKUP_PUBLIC_KEY.txt'),'kept');const keys=script('pcc-backup-keys.mjs',f.file('keys'));
 a.equal(keys.stderr.trim(),'PCC_BACKUP_KEYS_EXIST');a.deepEqual(fs.readdirSync(f.file('keys')),['PCC_BACKUP_PUBLIC_KEY.txt']);a.equal(f.text('keys/PCC_BACKUP_PUBLIC_KEY.txt'),'kept');
});
test('a dataset that is not private gets nothing, and an unproven save is a failure the owner sees',async t=>{
 const f=await fixture(t);f.store.private=false;
 a.deepEqual(await f.run(),[503,'']);a.equal(f.reads(),0);a.ok(f.store.requests.every(x=>x.method==='GET'));
 a.equal((await f.status()).state,'public');a.equal(backupLine(await f.status()).alert,true);
 f.store.private=true;a.equal((await f.status()).state,'none');
 // The provider says yes, but the file is not there afterwards.
 f.store.lose=true;a.deepEqual(await f.run(),[503,'']);f.store.lose=false;
 a.equal((await f.run())[0],200);const noon=night+(9*60+43)*60000;
 a.deepEqual(await f.status(noon+86399999),{connected:true,state:'ok',last:'2027-02-01',kept:1});a.equal((await f.status(noon+86400000)).state,'late');
 f.store.moved=true;const asked=f.store.requests.length;a.equal((await f.status()).state,'denied');a.equal(f.store.requests.length,asked+1,'the key does not follow a redirect');f.store.moved=false;
 f.store.token='changed';a.equal((await f.status()).state,'denied');a.deepEqual(await f.run(night+86400000),[503,'']);
});
test('old backups go only after a new one is stored: 14 daily and 6 monthly stay, and a new month clears the history',async t=>{
 const day=n=>new Date(Date.parse('2026-05-10')+n*86400000).toISOString().slice(0,10),days=Array.from({length:267},(_,n)=>day(n));a.equal(days.at(-1),'2027-01-31');
 const f=await fixture(t),real='x'.repeat(MIN_SEALED_LENGTH);for(const x of days)f.store.files.set(x+'.jwe',real);f.store.files.set('README.md','note');
 // The history clean-up fails, and the second call of the night repeats it.
 f.store.stuck=true;a.equal((await f.run())[0],200);a.equal(f.store.squashes,0);f.store.stuck=false;a.match((await f.run())[1],/already/);
 const left=[...f.store.files.keys()].filter(x=>x.endsWith('.jwe')).map(x=>x.slice(0,10)).sort();
 a.deepEqual(left,['2026-09-01','2026-10-01','2026-11-01','2026-12-01','2027-01-01',...days.slice(-13),'2027-02-01']);
 a.ok(f.store.files.has('README.md'));a.equal(f.store.squashes,1);a.deepEqual(expiredDays(left),[]);
 a.equal((await f.run(night+86400000))[0],200);a.equal(f.store.squashes,1,'once a month');
});
test('a file that cannot be a real backup is not reported as one, and today\'s is made anyway',async t=>{
 const f=await fixture(t);f.store.files.set('2027-02-01.jwe','');f.store.files.set('2099-01-01.jwe','x'.repeat(MIN_SEALED_LENGTH));
 a.equal((await f.status()).state,'none');
 // The save works but its answer is lost: the listing decides.
 f.store.mute=true;a.deepEqual(await f.run(),[200,'{"ok":true,"state":"saved"}']);
 a.deepEqual(await f.status(),{connected:true,state:'ok',last:'2027-02-01',kept:1});a.equal((await f.status(night+5*86400000)).state,'late');
});
test('a binary value or a database without its owner is never saved, and a broken link does not cost the restored copy',async t=>{
 const f=await fixture(t),refused=async()=>{a.deepEqual(await f.run(),[503,'']);a.ok(!f.store.files.has('2027-02-01.jwe'));};
 // SQLite reads this one as its own binary JSON and would silently store a number.
 f.db.exec("UPDATE zz_sample SET value=x'1331'");await refused();f.db.exec('UPDATE zz_sample SET value=1');
 f.db.exec('PRAGMA foreign_keys=OFF;CREATE TEMP TABLE kept AS SELECT * FROM app_owner_scope;DELETE FROM app_owner_scope');await refused();
 f.db.exec("INSERT INTO app_owner_scope SELECT * FROM temp.kept;INSERT INTO app_preferences VALUES('nobody','dark','comfortable',1)");a.equal((await f.run())[0],200);
 fs.writeFileSync(f.file('2027-02-01.jwe'),f.store.files.get('2027-02-01.jwe'));const out=f.restore('2027-02-01.jwe','restored.sqlite');
 a.equal(out.status,2);a.match(out.stdout,/^PCC_BACKUP_RESTORED /);a.match(out.stderr,/^PCC_BACKUP_WARNING_BROKEN_LINKS rows=1 tables=app_preferences /);
 const copy=new DatabaseSync(f.file('restored.sqlite'));a.equal(copy.prepare('SELECT COUNT(*) n FROM app_preferences').get().n,2);copy.close();
});
