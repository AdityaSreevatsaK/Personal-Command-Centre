// The way back from a restored backup. All records, names and keys are invented.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records'),{sealTask}=require('../.build/apps/api/src/core/task-content');
const {createWellnessRecords}=require('../.build/apps/api/src/core/wellness-records');
const {readPilotConfig}=require('../.build/apps/api/src/auth/pilot-readiness');
const {parseOwnerPrimaryPolicy}=require('../.build/apps/api/src/core/owner-primary-productivity');
const {parseOwnerPrimaryGatewayPolicy}=require('../.build/apps/api/src/core/owner-primary-gateway');
const {readPublicNewsPolicy}=require('../.build/apps/api/src/modules/intelligence/public-news-cache');
const KEY='ab'.repeat(32),issuer='https://huggingface.co',tricky="It's; -- \"quoted\"\nಕನ್ನಡ 🎉 \0 end";
const schema=db=>db.prepare("SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND substr(name,1,7)<>'sqlite_' ORDER BY name").all();
const contents=db=>Object.fromEntries(schema(db).filter(x=>x.type==='table').map(({name})=>[name,db.prepare(`SELECT * FROM "${name}"`).all()]));
async function fixture(t){
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-way-back-'));
 const file=name=>path.join(folder,name),db=new DatabaseSync(file('restored.sqlite'),{enableForeignKeyConstraints:false}),migrations=path.join(__dirname,'../migrations');t.after(()=>{db.close();fs.rmSync(folder,{recursive:true,force:true});});
 // The restore writes the moment of the backup, here 30 January 2027, 02:17 in India.
 db.exec(`PRAGMA user_version=${Date.parse('2027-01-29T20:47:00Z')/1000};CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`);
 for(const kind of ['hosted-pilot','optional'])for(const name of fs.readdirSync(path.join(migrations,kind)).sort()){
  if(name.startsWith('0009'))db.exec("INSERT INTO tx_authority VALUES('sample','sample-recipient',NULL,NULL,3,2,5,0,0,0)");
  const sql=fs.readFileSync(path.join(migrations,kind,name),'utf8');db.exec(sql);db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(name);
  a.doesNotMatch(sql,/ON DELETE (?:CASCADE|SET)/i,'sql --replace drops tables, which would empty or change such a table');
 }
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,3,1,1)').run('sample',issuer,'sample-subject');db.exec("INSERT INTO app_owner_scope VALUES('sample','sample-recipient',3,2,5,1,1)");
 const box=await createPrivateRecordBox(KEY),note=async(id,value)=>db.prepare("INSERT INTO private_record VALUES('sample','note',?,1,5,6,0,'write',?)").run(id,await box.seal({owner:'sample',kind:'note',id,revision:1},value));
 await note('one',{title:tricky});
 // One planner item from before planner encryption was switched on, and one from after it.
 const task=(id,title)=>({ownerScope:'sample',kind:'task',id,revision:1,title,category:null,milestones:[],due:'2027-02-01T18:29:59.999Z',priority:'high',status:'open',deleted:false}),store=(id,payload)=>db.prepare("INSERT INTO tx_source VALUES(?,'sample','task',?,1,0,?)").run('key-'+id,id,payload);
 store('one',JSON.stringify(task('one','Plain sample')));store('two',await sealTask(task('two','Sealed sample'),box));
 // The Wellness code itself seals these, so a changed rule there fails here.
 const now=Date.now()-2000,expires=now+60000;db.prepare("INSERT INTO auth_session VALUES('hash','session','sample',?,'sample-subject',3,?,?,'sealed',0)").run(issuer,expires-28800000,expires);
 const port={prepare:sql=>({bind:(...args)=>({sql,args})}),batch:async list=>list.map(({sql,args})=>({success:true,results:db.prepare(sql).all(...args)}))},wellness=createWellnessRecords(port,box);
 const context={principal:{kind:'owner',ownerId:'sample',sessionId:'session',issuer,subject:'sample-subject',csrf:'c'.repeat(32),revoked:false,expiresAtMs:expires},recipientScope:'sample-recipient',authorityEpoch:3,recoveryEpoch:2,configRevision:5,requestNowMs:now,scopeExpiresAtMs:expires};let serial=0;
 const put=async body=>a.equal((await wellness.mutate(new Request('https://fixture.invalid/api/v1/health/wellness',{method:'PUT',headers:{'Idempotency-Key':'key-'+serial++,'Content-Type':'application/json'},body:JSON.stringify(body)}),context,'id')).status,200);
 await put({command:'save-profile',profileId:null,slot:1,name:'Sample person',expected:0});
 await put({command:'import-days',profileId:db.prepare('SELECT id FROM wellness_profile').get().id,rows:[{date:'2026-01-30',metric:'steps',value:4321}]});
 await put({command:'save-workout-stairs',profileId:db.prepare('SELECT id FROM wellness_profile').get().id,date:'2026-01-30',climbs:4,expected:0});
 const run=(args,input='',options=[])=>spawnSync(process.execPath,[...options,path.join(__dirname,'../scripts/pcc-backup-way-back.mjs'),args[0],file('restored.sqlite'),...args.slice(1)],{encoding:'utf8',input});
 return {db,file,note,run};
}
test('the offline reader opens every sealed record, never shows the key and never replaces or half-writes a file',async t=>{
 const f=await fixture(t),read=(name,key)=>f.run(['read',f.file(name)],key),good=read('open.json',KEY+'\n');
 a.equal(good.status,0,good.stderr);a.equal(good.stderr,'','no notice of Node that the guide does not describe');const text=fs.readFileSync(f.file('open.json'),'utf8'),{opened,notOpened,tasksAndGoals}=JSON.parse(text);
 a.equal(opened.note[0].content.title,tricky);a.equal(opened['health-profile'][0].content.name,'Sample person');a.equal(opened['health-day'][0].content.days[0].steps,4321);a.equal(opened['workout-stairs'].length,1);a.deepEqual(tasksAndGoals.map(x=>x.title),['Plain sample','Sealed sample']);a.deepEqual(notOpened,[]);
 for(const out of [good.stdout,good.stderr,text])a.ok(!out.includes(KEY));
 a.match(read('open.json',KEY).stderr,/PCC_WAY_BACK_OUTPUT_EXISTS/);a.equal(fs.readFileSync(f.file('open.json'),'utf8'),text);
 // The same if the file is not seen beforehand, as if it appeared a moment later.
 a.match(f.run(['read',f.file('open.json')],KEY,['--import',"data:text/javascript,import fs from 'node:fs';const seen=fs.existsSync;fs.existsSync=x=>!String(x).endsWith('open.json')&&seen(x)"]).stderr,/^PCC_WAY_BACK_OUTPUT_EXISTS/);a.equal(fs.readFileSync(f.file('open.json'),'utf8'),text);
 a.match(read('wrong.json','cd'.repeat(32)).stderr,/PCC_WAY_BACK_PRIVATE_DATA_KEY_WRONG/);a.ok(!fs.existsSync(f.file('wrong.json')));
 const lost=read('lost.json','');a.equal(lost.status,0,lost.stderr);const left=JSON.parse(fs.readFileSync(f.file('lost.json'),'utf8'));a.equal(left.notOpened.length,5);a.equal(left.tasksAndGoals[0].title,'Plain sample');
 a.deepEqual(left.tasksAndGoals.slice(1),[{ownerScope:'sample',kind:'task',id:'two',revision:1,due:'2027-02-01T18:29:59.999Z',priority:'high',status:'open',deleted:false,title:null}],'without the key a sealed one keeps all but its text');
});
test('the SQL file rebuilds the same database, also over a damaged one, and the new settings fit it',async t=>{
 const f=await fixture(t);
 // A link stored before its category, and a record too long for one D1 statement.
 f.db.exec("INSERT INTO gateway_directory_rows VALUES('sample','a-link','link','approved','Link',0,1,'b-category','https://example.com/');INSERT INTO gateway_directory_rows VALUES('sample','b-category','category','approved','Category',0,1,NULL,NULL)");
 await f.note('long',{body:'x'.repeat(73000)});
 const make=(file,...args)=>{const r=f.run(['sql',file,'2027-01-30',...args]);a.match(r.stdout,/^PCC_WAY_BACK_SQL made=2027-01-30T02:17:00\+05:30 /);a.equal(r.status,0,r.stderr);return fs.readFileSync(file,'utf8');},fresh=make(f.file('new.sql')),replace=make(f.file('replace.sql'),'--replace');
 // D1 always enforces links between tables, in one transaction.
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());const load=sql=>{db.exec('BEGIN');try{db.exec(sql);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}};
 const same=()=>{a.deepEqual(schema(db),schema(f.db));a.deepEqual(contents(db),contents(f.db));};
 load(fresh);same();a.throws(()=>load(fresh),/already exists/);same();
 db.exec("DROP TABLE bill_record;UPDATE gateway_directory_rows SET label='Changed'");load(replace);same();
 // The day must be that of the backup, so an old copy cannot go over newer data unnoticed.
 const old=f.run(['sql',f.file('old.sql'),'2027-06-30','--replace']);a.equal(old.status,1);a.match(old.stderr,/BACKUP_IS_FROM_ANOTHER_DAY made=2027-01-30T/);a.ok(!fs.existsSync(f.file('old.sql')));
 for(const line of (fresh+replace).split(/;\n/))a.ok(Buffer.byteLength(line)<100000);
 const site='https://sample-home.pages.dev',made=f.run(['settings',f.file('settings'),site]);a.equal(made.status,0,made.stderr);
 const value=name=>fs.readFileSync(path.join(f.file('settings'),name+'.txt'),'utf8'),config=readPilotConfig(value('PCC_PILOT_CONFIG'),Date.now());
 a.deepEqual([config.origin,config.ownerId,config.subject,config.recipient,config.authorityEpoch,config.recoveryEpoch,config.configRevision],[site,'sample','sample-subject','sample-recipient',3,2,5]);
 a.ok(parseOwnerPrimaryPolicy(value('PCC_OWNER_PRIMARY_TASKS_POLICY'),config)&&parseOwnerPrimaryGatewayPolicy(value('PCC_OWNER_PRIMARY_GATEWAY_POLICY'),config)&&readPublicNewsPolicy(value('PCC_PUBLIC_NEWS_POLICY'),config,Date.now()));
 // The restore keeps a copy with a broken link, but D1 would refuse it, so no file is made.
 f.db.exec("INSERT INTO app_preferences VALUES('nobody','dark','comfortable',1)");const broken=f.run(['sql',f.file('broken.sql'),'2027-01-30','--replace']);
 a.equal(broken.status,1);a.match(broken.stderr,/PCC_WAY_BACK_BROKEN_LINKS rows=1 tables=app_preferences\s*$/);a.ok(!fs.existsSync(f.file('broken.sql')));
});
test('a backup from before the newest table keeps that table and leaves a database that the release gate accepts',async t=>{
 const f=await fixture(t),gate=await import('../scripts/pcc-production-schema-gate.mjs'),migrations=path.join(__dirname,'../migrations');
 const make=name=>{const r=f.run(['sql',f.file(name),'2027-01-30','--replace']);a.equal(r.status,0,r.stderr);return fs.readFileSync(f.file(name),'utf8');};
 const live=new DatabaseSync(':memory:');t.after(()=>live.close());const load=sql=>live.exec('BEGIN;'+sql+'COMMIT');
 const accepted=()=>{const {count,optional}=gate.splitHistory(live.prepare(gate.historySQL).all().map(x=>x.name),9),files=gate.pinnedOptionalFiles();a.equal(count,9);gate.schemaEqual(live.prepare(gate.schemaSQL).all(),gate.referenceSchema(gate.pinnedFiles(path.join(migrations,'hosted-pilot'),9),9,optional.map(n=>files.find(x=>x.name===n))));return optional;};
 load(make('now.sql'));live.exec("INSERT INTO bill_record VALUES('sample','bill','bills',1,5,6,0,'write','pcc1."+'x'.repeat(40)+"')");const bills=()=>live.prepare('SELECT * FROM bill_record').all(),before=bills();
 f.db.exec("DROP TABLE bill_record;DELETE FROM d1_migrations WHERE name='0016_bill_records.sql'");const older=make('older.sql');
 load(older);a.ok(accepted().includes('0016_bill_records.sql'));a.deepEqual(bills(),before);
 live.exec('DROP TABLE bill_record');load(older);a.ok(!accepted().includes('0016_bill_records.sql'),'a table that is gone is not listed as applied');
});
// The release branch does not hold this guide, so this runs on master only.
const GUIDE=path.join(__dirname,'../docs/operations/BACKUP-WAY-BACK.md');
test('the commands of the guide for a lost private data key work in their order with every table there',{skip:!fs.existsSync(GUIDE)&&'the guide is not on this branch'},async t=>{
 const f=await fixture(t),guide=fs.readFileSync(GUIDE,'utf8').split('## Case C')[1].split('## Clean up')[0];
 const commands=[...guide.matchAll(/--command "(DELETE [^"]+)"/g)].map(x=>x[1]);a.equal(commands.length,2);
 const id='00000000-0000-4000-8000-000000000001',profile=f.db.prepare('SELECT id FROM wellness_profile').get().id,rows=table=>f.db.prepare('SELECT COUNT(*) n FROM '+table).get().n;
 f.db.prepare("INSERT INTO wellness_workout_waiting VALUES('sample',?,?,2,'{}')").run(profile,id);f.db.prepare("INSERT INTO wellness_workout_waiting_picture VALUES('sample',?,?,'sample',2,1,'{}')").run(profile,id);
 // D1 always enforces links between tables.
 f.db.exec('PRAGMA foreign_keys=ON');a.throws(()=>f.db.exec(commands[1]),/FOREIGN KEY/);for(const command of commands)f.db.exec(command);
 for(const table of ['bill_record','wellness_record','wellness_profile','wellness_workout','wellness_workout_waiting','wellness_workout_waiting_picture'])a.equal(rows(table),0,table);
 a.equal(rows('private_record'),1,'nothing else is removed');
});
