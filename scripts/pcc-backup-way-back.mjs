// From a restored backup (pcc-backup-restore.mjs) back to readable data or a working app.
// Steps: docs/operations/BACKUP-WAY-BACK.md. It runs on the owner's own computer, uses no
// network, prints no record and no key, and never changes the restored file.
//   node scripts/pcc-backup-way-back.mjs read     <restored.sqlite> <new file.json>
//   node scripts/pcc-backup-way-back.mjs sql      <restored.sqlite> <new file.sql> <day of the backup> [--replace]
//   node scripts/pcc-backup-way-back.mjs settings <restored.sqlite> <new folder> <https site address>
import fs from 'node:fs';import path from 'node:path';import {randomBytes} from 'node:crypto';
// The guides say to stop at anything they do not describe, so two notices of Node are left out:
// that SQLite is experimental, and that package.json names no module type for the .ts files.
// Every other warning still shows. The modules that cause them must load after this line.
const warn=process.emitWarning;process.emitWarning=(warning,...rest)=>{if(!/^SQLite is an experimental feature/.test(warning)&&rest[0]?.code!=='MODULE_TYPELESS_PACKAGE_JSON')warn.call(process,warning,...rest);};
const {DatabaseSync}=await import('node:sqlite');
const {createPrivateRecordBox}=await import('../apps/api/src/core/private-records.ts');
const {isSealed,openTask}=await import('../apps/api/src/core/task-content.ts');
const {readPilotConfig}=await import('../apps/api/src/auth/pilot-readiness.ts');
const {ownerPrimaryGatewayOnboarding}=await import('./owner-primary-onboarding.mjs');
const stop=code=>{throw Error('PCC_WAY_BACK_'+code);};
const name=x=>/^[A-Za-z0-9_]{1,128}$/.test(x)?`"${x}"`:stop('CONTENT');
const tables=db=>db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' AND substr(name,1,7)<>'sqlite_' ORDER BY name").all();
const columns=(db,table)=>db.prepare(`SELECT name,pk FROM pragma_table_info(?)`).all(table);
const outputExists=()=>stop('OUTPUT_EXISTS STOP: that file is from an earlier run. Nothing was written.');
// The output is readable, so it must not land in a repository, which may be public. An existing
// file is reported here before a key is asked for; createNew decides that none is replaced.
function newPath(output){
 const target=path.resolve(output);if(fs.existsSync(target))outputExists();
 if(!fs.existsSync(path.dirname(target)))stop('FOLDER_NOT_FOUND');
 for(let at=fs.realpathSync(path.dirname(target));;at=path.dirname(at)){if(fs.existsSync(path.join(at,'.git')))stop('OUTPUT_IS_IN_A_REPOSITORY');if(path.dirname(at)===at)return target;}
}
// The restore keeps the moment of the backup in the file. In India, like the date in its name.
function madeAt(db){const seconds=db.prepare('PRAGMA user_version').get().user_version>>>0;return seconds?new Date((seconds+19800)*1000).toISOString().slice(0,19)+'+05:30':'unknown';}
const createNew=create=>{try{create();}catch(error){if(error?.code==='EEXIST')outputExists();throw error;}};
const save=(file,text)=>createNew(()=>fs.writeFileSync(file,text,{flag:'wx',mode:0o600}));

// The key comes only from a hidden prompt, or from standard input when that is not a terminal.
async function readKey(){
 const input=process.stdin;input.setEncoding('utf8');
 if(!input.isTTY){let text='';for await(const part of input)text+=part;return text.trim();}
 process.stderr.write('PCC_PRIVATE_DATA_KEY (nothing shows while you paste; only Enter if it is lost): ');
 input.setRawMode(true);
 try{return await new Promise((resolve,reject)=>{let text='';input.on('data',part=>{for(const c of part){
  if(c==='\u0003')return reject(Error('PCC_WAY_BACK_CANCELLED'));
  if(c==='\r'||c==='\n')return resolve(text.trim());
  text=c==='\b'||c==='\u007f'?text.slice(0,-1):text+c;
 }});});}finally{input.setRawMode(false);input.pause();process.stderr.write('\n');}
}
async function read(db,output){
 const made=madeAt(db),target=newPath(output),key=await readKey(),box=key?await createPrivateRecordBox(key):null;
 if(key&&!box)stop('PRIVATE_DATA_KEY_INVALID');
 const opened={},notOpened=[];let count=0;
 for(const {name:table} of tables(db)){
  const has=new Set(columns(db,table).map(c=>c.name));if(!has.has('sealed')||!has.has('revision'))continue;
  for(const row of db.prepare(`SELECT * FROM ${name(table)} WHERE sealed IS NOT NULL`).all()){
   // The same scope as private-record-store.ts and wellness-records.ts: a Wellness record is
   // sealed under its profile's id and its own, and a profile row has no kind column.
   const kind=has.has('kind')?row.kind:'health-profile',id=has.has('profile')?row.profile+'_'+row.id:row.id;
   const content=box?await box.open({owner:row.owner,kind,id,revision:row.revision},row.sealed):null;
   if(content===null){notOpened.push({table,kind,id});continue;}
   const {sealed,write_key,owner,kind:_,...about}=row;for(const at of ['created_at','updated_at'])if(has.has(at))about[at]=new Date(about[at]).toISOString();
   (opened[kind]??=[]).push({...about,content});count++;
  }
 }
 // With planner encryption on, the text of a task or goal is sealed inside its own row. If that
 // does not open, its dates, priority and status are still listed, with null as the title.
 const tasksAndGoals=[];
 for(const {kind,id,payload} of db.prepare("SELECT kind,id,payload FROM tx_source WHERE kind IN('task','goal') ORDER BY kind,id").all()){
  const stored=JSON.parse(payload);if(stored.deleted===true)continue;
  if(!isSealed(stored)){tasksAndGoals.push(stored);continue;}
  try{tasksAndGoals.push(await openTask(stored,box));count++;}catch{notOpened.push({table:'tx_source',kind,id});tasksAndGoals.push({...stored.item,deleted:stored.deleted,title:null});}
 }
 if(box&&!count&&notOpened.length)stop('PRIVATE_DATA_KEY_WRONG');
 const links=db.prepare('SELECT * FROM gateway_directory_rows ORDER BY kind,id').all();
 save(target,JSON.stringify({warning:'NOT ENCRYPTED. Anyone who opens this file can read everything in it. Delete it when you no longer need it.',made,opened,notOpened,tasksAndGoals,links},null,1)+'\n');
 console.log(`PCC_WAY_BACK_READ made=${made} opened=${count} not_opened=${notOpened.length} tasks_and_goals=${tasksAndGoals.length} links=${links.length}`);
 console.log('WARNING: the new file is NOT encrypted. Keep it private and delete it when you no longer need it.');
}

// D1 refuses a statement above 100,000 bytes, so a longer row is written in pieces.
const MAX_STATEMENT=95000,PIECE=20000;
const quote=text=>text.includes('\0')?`CAST(X'${Buffer.from(text).toString('hex')}' AS TEXT)`:`'${text.replaceAll("'","''")}'`;
const literal=v=>v===null?'NULL':typeof v==='string'?quote(v):typeof v==='bigint'?String(v):typeof v!=='number'?stop('CONTENT'):Number.isFinite(v)?/[.e]/.test(String(v))?String(v):v+'.0':v>0?'9e999':'-9e999';
function pieces(text){const out=[];for(let at=0;at<text.length;){let end=at+PIECE;if(/[\uD800-\uDBFF]/.test(text[end-1]??''))end--;out.push(text.slice(at,end));at=end;}return out;}
function rowStatements(table,cols,row){
 const values=cols.map(c=>row[c.name]),insert=list=>`INSERT INTO ${name(table)}(${cols.map(c=>name(c.name)).join(',')}) VALUES(${list.map(literal).join(',')});`;
 const whole=insert(values);if(Buffer.byteLength(whole)<=MAX_STATEMENT)return [whole];
 const keys=cols.filter(c=>c.pk),where=keys.map(c=>`${name(c.name)}=${literal(row[c.name])}`).join(' AND '),later=[];
 const first=values.map((v,i)=>{if(typeof v!=='string'||v.length<=PIECE||cols[i].pk)return v;const [head,...rest]=pieces(v),c=name(cols[i].name);for(const x of rest)later.push(`UPDATE ${name(table)} SET ${c}=${c}||${quote(x)} WHERE ${where};`);return head;});
 const all=[insert(first),...later];if(!keys.length||all.some(x=>Buffer.byteLength(x)>MAX_STATEMENT))stop('ROW_TOO_LARGE');
 return all;
}
// A table comes after every table that points to it, so dropping in this order breaks no link.
function childrenFirst(db,names){
 const parents=new Map(names.map(n=>[n,db.prepare('SELECT "table" AS parent FROM pragma_foreign_key_list(?)').all(n).map(x=>x.parent).filter(p=>p!==n)])),out=[],seen=new Set();
 const visit=n=>{if(seen.has(n)||!parents.has(n))return;seen.add(n);for(const p of parents.get(n))visit(p);out.push(n);};
 names.forEach(visit);return out.reverse();
}
// --replace keeps a table that is newer than the backup but would lose its name from the list of
// applied migrations, and the release gate then refuses every release. So the name is added
// again, only if every table of that migration is really there. The numbered migrations are all older than the first backup.
function keptMigrations(db){
 const folder=new URL('../migrations/optional/',import.meta.url),listed=new Set(db.prepare('SELECT name FROM d1_migrations').all().map(x=>x.name));
 return fs.readdirSync(folder).filter(file=>/^\d{4}_[a-z0-9_]+\.sql$/.test(file)&&!listed.has(file)).sort().map(file=>{
  const made=[...fs.readFileSync(new URL(file,folder),'utf8').matchAll(/^CREATE (?:TABLE|INDEX|UNIQUE INDEX|TRIGGER|VIEW) ([A-Za-z0-9_]+)/gm)].map(x=>x[1]);if(!made.length)stop('CONTENT');
  return `INSERT INTO d1_migrations(name) SELECT '${file}' WHERE (SELECT COUNT(*) FROM sqlite_schema WHERE name IN(${made.map(x=>`'${x}'`).join(',')}))=${made.length};`;
 });
}
function sql(db,output,day,option){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day??'')||option!==undefined&&option!=='--replace')stop('USAGE: sql <restored.sqlite> <new file.sql> <day of the backup, such as 2027-01-30> [--replace]');
 // An old copy from an earlier practice must not go over newer data by mistake.
 const made=madeAt(db);if(made.slice(0,10)!==day)stop('BACKUP_IS_FROM_ANOTHER_DAY made='+made);
 // D1 enforces the links between tables, so it would refuse the whole file.
 const links=db.prepare('PRAGMA foreign_key_check');links.setReadBigInts(true);const broken=links.all();
 if(broken.length)stop(`BROKEN_LINKS rows=${broken.length} tables=${[...new Set(broken.map(x=>x.table))].join(',')}`);
 const target=newPath(output),all=tables(db),rest=db.prepare("SELECT type,name,sql FROM sqlite_schema WHERE type<>'table' AND sql IS NOT NULL ORDER BY type='trigger',name").all(),statement=x=>x.sql.trim().replace(/;$/,'')+';';
 // One transaction on D1: links between tables are checked at its end. A table with ON DELETE
 // CASCADE would be emptied when its parent is dropped. No table has that, and a test checks it.
 const lines=['PRAGMA defer_foreign_keys=TRUE;'];let rows=0;
 if(option)lines.push(...rest.filter(x=>x.type==='view').map(x=>`DROP VIEW IF EXISTS ${name(x.name)};`),...childrenFirst(db,all.map(x=>x.name)).map(x=>`DROP TABLE IF EXISTS ${name(x)};`));
 lines.push(...all.map(statement));
 for(const {name:table} of all){
  const cols=columns(db,table),select=db.prepare(`SELECT ${cols.map(c=>name(c.name)).join(',')} FROM ${name(table)}`);select.setReadBigInts(true);
  for(const row of select.all()){lines.push(...rowStatements(table,cols,row));rows++;}
 }
 // Triggers go last, so that loading the rows does not set them off.
 lines.push(...rest.map(statement));if(option&&all.some(x=>x.name==='d1_migrations'))lines.push(...keptMigrations(db));save(target,lines.join('\n')+'\n');
 const open=db.prepare("SELECT COUNT(*) AS n FROM tx_attempt WHERE state='open'").get().n;
 console.log(`PCC_WAY_BACK_SQL made=${made} tables=${all.length} rows=${rows} unfinished_changes=${open} mode=${option?'REPLACE':'NEW_DATABASE'}`);
 console.log('WARNING: the new file is NOT encrypted. Keep it private and delete it when you no longer need it.');
}

// The owner's identity and scope are in the backup. The other values are new: nothing in it depends on them.
function settings(db,folder,origin){
 if(!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.pages\.dev$/.test(origin??''))stop('SITE_ADDRESS_INVALID');
 const target=newPath(folder),found=db.prepare("SELECT s.owner,a.subject,s.recipient,s.authority_epoch AS a,s.recovery_epoch AS r,s.config_revision AS c FROM app_owner_scope s JOIN auth_owner_authority a ON a.owner=s.owner AND a.epoch=s.authority_epoch WHERE s.enabled=1 AND s.reconciled=1 AND a.active=1 AND a.reconciled=1 AND a.issuer='https://huggingface.co'").all();
 if(found.length!==1)stop('OWNER_NOT_FOUND');
 const {owner:ownerId,subject,recipient,a:authorityEpoch,r:recoveryEpoch,c:configRevision}=found[0],scope={origin,ownerId,recipient,authorityEpoch,recoveryEpoch,configRevision};
 const config=JSON.stringify({mode:'owner-read-only',origin,ownerId,subject,recipient,authorityEpoch,recoveryEpoch,configRevision}),key=()=>randomBytes(32).toString('hex');
 if(!readPilotConfig(config,Date.now()))stop('OWNER_NOT_FOUND');
 const values={PCC_PILOT_CONFIG:config,PCC_AUTH_KEY_HEX:key(),
  PCC_OWNER_PRIMARY_TASKS_POLICY:JSON.stringify({mode:'owner-primary-tasks-v1',...scope,cursorKeyHex:key(),dueReminders:true}),
  PCC_OWNER_PRIMARY_GATEWAY_POLICY:ownerPrimaryGatewayOnboarding(config).policy,
  PCC_PUBLIC_NEWS_POLICY:JSON.stringify({mode:'public-metadata-cache-v1',...scope,revision:1,validUntil:new Date(Date.now()+89*86400000).toISOString()})};
 createNew(()=>fs.mkdirSync(target,{mode:0o700}));for(const [file,value] of Object.entries(values))save(path.join(target,file+'.txt'),value);
 console.log('PCC_WAY_BACK_SETTINGS '+Object.keys(values).join(' '));
 console.log('WARNING: these files are secrets. Delete the folder after you have entered them.');
}
const [command,file,output,option,last,...extra]=process.argv.slice(2),run={read,sql,settings}[command];
try{
 if(!run||!output||extra.length||command==='read'&&option!==undefined||command!=='sql'&&last!==undefined)stop('USAGE: read | sql | settings, see docs/operations/BACKUP-WAY-BACK.md');
 if(!fs.existsSync(file))stop('FILE_NOT_FOUND');
 const db=new DatabaseSync(file,{readOnly:true});
 try{await run(db,output,option,last);}finally{db.close();}
}catch(error){console.error(/^PCC_WAY_BACK_/.test(error?.message??'')?error.message:'PCC_WAY_BACK_FAILED');process.exitCode=1;}
