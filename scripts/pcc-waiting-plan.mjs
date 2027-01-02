// Run by the operator, on their own machine: turns one file with a plan, with spare exercises, with a workout for every day, with new names for workouts or with changes to exercises, or the pictures of exercises, into
// SQL that leaves them waiting for one Wellness profile. It connects to nothing and prints sizes and
// counts, never what a file says. The SQL is readable, so it is never written into a Git checkout.
import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import {randomUUID} from 'node:crypto';import {fileURLToPath} from 'node:url';
const ROOT=fileURLToPath(new URL('..',import.meta.url)),BUILT='.build/apps/api/src/modules/health/';
// D1 refuses a statement above 100 KB, so a long file goes in parts. Until the last one is there,
// the row counts as no file at all.
const MOST_IN_ONE=80000;
// Pictures go in several SQL files, so that a cut-off costs little. Each file can be run again by itself.
const MOST_IN_FILE=1000000;
const quoted=text=>"'"+text.replaceAll("'","''")+"'",size=text=>Buffer.byteLength(text);
// The app's own decoders, compiled by `tsc -p tsconfig.local.json`.
function decoder(){
 const load=createRequire(import.meta.url);
 try{return Object.assign({},...['workouts','workout-step','workout-daily','workout-names','workout-changes','workout-pictures','wellness','domain'].map(name=>load(path.join(ROOT,BUILT,name+'.js'))));}
 catch{throw Error('The decoder is not built. Run "npx tsc -p tsconfig.local.json" in this checkout first.');}
}
function inParts(text){
 const parts=[];let part='',bytes=0;
 for(const letter of text){const more=size(letter)+(letter==="'"?1:0);if(bytes+more>MOST_IN_ONE){parts.push(part);part='';bytes=0;}part+=letter;bytes+=more;}
 return [...parts,part];
}
function parsed(bytes){try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('The file is not JSON in UTF-8.');}}
function checkIds(opaque,owner,profile){if(!opaque(owner)||!opaque(profile))throw Error('The owner id or the profile id is not one that this app gives.');}
export function waitingPlanSQL(bytes,owner,profile,id=randomUUID()){
 const {isChangesFile,isDailyFile,isNamesFile,isSpareFile,MAX_PLAN_FILE_BYTES,opaque,readChangesFile,readDailyFile,readNamesFile,readPlanFile,readSpareFile}=decoder();
 checkIds(opaque,owner,profile);
 if(bytes.length>MAX_PLAN_FILE_BYTES)throw Error('The file is larger than '+MAX_PLAN_FILE_BYTES/1024+' KB.');
 const raw=parsed(bytes),spare=isSpareFile(raw),daily=!spare&&isDailyFile(raw),names=!spare&&!daily&&isNamesFile(raw),changes=!spare&&!daily&&!names&&isChangesFile(raw);
 // What a line or a new name stands for may be something that the profile has already, so that is left to the app.
 const file=(spare?readSpareFile:daily?readDailyFile:names?readNamesFile:changes?readChangesFile:readPlanFile)(raw);if('wrong' in file)throw Error('The file is wrong at '+file.wrong.place+(file.wrong.field?', field "'+file.wrong.field+'"':'')+'.');
 const text=JSON.stringify(raw),total=size(text),[first,...rest]=inParts(text),where=' WHERE owner='+quoted(owner)+' AND profile='+quoted(profile)+' AND id='+quoted(id)+';';
 if(total>MAX_PLAN_FILE_BYTES)throw Error('The file is larger than '+MAX_PLAN_FILE_BYTES/1024+' KB.');
 // A file that waits already, such as one that was refused, gives its place to this one.
 const statements=['INSERT INTO wellness_workout_waiting(owner,profile,id,bytes,file) VALUES('+[owner,profile,id].map(quoted).join(',')+','+total+','+quoted(first)+') ON CONFLICT(owner,profile) DO UPDATE SET id=excluded.id,bytes=excluded.bytes,file=excluded.file;',
  ...rest.map(part=>'UPDATE wellness_workout_waiting SET file=file||'+quoted(part)+where)];
 if(spare)return {sql:statements.join('\n')+'\n',counts:{spares:file.spares.length,grows:file.grows.length,bytes:total,statements:statements.length}};
 if(daily)return {sql:statements.join('\n')+'\n',counts:{exercises:file.exercises.length,workouts:1,lines:file.workout.lines.length,bytes:total,statements:statements.length}};
 if(names)return {sql:statements.join('\n')+'\n',counts:{names:file.names.length,bytes:total,statements:statements.length}};
 if(changes){const of=kind=>file.changes.filter(change=>kind in change).length;return {sql:statements.join('\n')+'\n',counts:{renamed:of('rename'),replaced:of('replace'),added:of('add'),removed:of('remove'),sets:of('setsOf'),seconds:of('secondsOf'),steps:of('stepsOf'),bytes:total,statements:statements.length}};}
 const {exercises,plan}=file;
 return {sql:statements.join('\n')+'\n',counts:{exercises:exercises.length,workouts:plan.templates.length,lines:plan.templates.reduce((sum,{lines})=>sum+lines.length,0),stages:plan.buildUp?.stages.length??0,bytes:total,statements:statements.length}};
}
// `read` gives the bytes of one picture by its name in the file. The sizes come from the picture itself.
export function waitingPicturesSQL(bytes,owner,profile,read,newId=randomUUID){
 const {PICTURE_LIMITS:most,decodePictures,exact,nameKey,opaque,text,webpInfo,WORKOUT_LIMITS}=decoder(),wrong=(place,why)=>Error('The file is wrong at '+place+': '+why+'.');
 checkIds(opaque,owner,profile);
 const raw=parsed(bytes);
 if(!exact(raw,['pictures'])||!Array.isArray(raw.pictures)||raw.pictures.length<1||raw.pictures.length>most.exercises)throw wrong('"pictures"','a list of 1 to '+most.exercises+' exercises is expected');
 const names=new Set(),files=[];let part='',statements=0,frames=0,pictureBytes=0;
 for(const [at,entry] of raw.pictures.entries()){
  const here='exercise '+(at+1);
  if(!exact(entry,['exercise','frames'])||!text(entry.exercise,1,WORKOUT_LIMITS.name))throw wrong(here,'"exercise" and "frames" are expected, with a name of 1 to '+WORKOUT_LIMITS.name+' characters');
  const name=nameKey(entry.exercise);if(names.has(name))throw wrong(here,'its name stands further up already');names.add(name);
  if(!Array.isArray(entry.frames)||entry.frames.length<1||entry.frames.length>most.frames)throw wrong(here,'1 to '+most.frames+' frames are expected');
  let sum=0;
  const made=entry.frames.map((frame,n)=>{
   const place=here+', frame '+(n+1);
   if(!exact(frame,['file','alt'])||typeof frame.file!=='string'||!text(frame.alt,1,most.alt))throw wrong(place,'"file" and "alt" are expected, with a text of 1 to '+most.alt+' characters on one line');
   let picture;try{picture=read(frame.file);}catch{throw wrong(place,'the picture cannot be read from the folder of the file');}
   if(picture.length>most.frameBytes)throw wrong(place,'it is larger than '+most.frameBytes/1024+' KB');
   const info=webpInfo(picture.toString('latin1'));if(!info)throw wrong(place,'it is not a WebP picture without metadata and colour profile, up to '+most.side+' wide and high');
   sum+=picture.length;return {data:picture.toString('base64'),...info,alt:frame.alt};
  });
  if(sum>most.bytes)throw wrong(here,'its frames together are larger than '+most.bytes/1024+' KB');
  if(!decodePictures({frames:made}))throw wrong(here,'the app would refuse it');
  // Pictures that wait already for this name give their place to these.
  const file=JSON.stringify({frames:made}),[first,...rest]=inParts(file),id=newId(),where=' WHERE owner='+quoted(owner)+' AND profile='+quoted(profile)+' AND id='+quoted(id)+';';
  const own=['INSERT INTO wellness_workout_waiting_picture(owner,profile,id,name,bytes,ready,file) VALUES('+[owner,profile,id,name].map(quoted).join(',')+','+size(file)+','+(rest.length?0:1)+','+quoted(first)+') ON CONFLICT(owner,profile,name) DO UPDATE SET id=excluded.id,bytes=excluded.bytes,ready=excluded.ready,file=excluded.file;',
   ...rest.map((more,n)=>'UPDATE wellness_workout_waiting_picture SET file=file||'+quoted(more)+(n===rest.length-1?',ready=1':'')+where)],sql=own.join('\n')+'\n';
  if(part&&size(part)+size(sql)>MOST_IN_FILE){files.push(part);part='';}
  part+=sql;statements+=own.length;frames+=made.length;pictureBytes+=sum;
 }
 files.push(part);
 return {files,counts:{exercises:names.size,frames,'picture bytes':pictureBytes,'SQL bytes':files.reduce((all,sql)=>all+size(sql),0),'SQL files':files.length,statements}};
}
// A checkout has .git in its top folder: a folder, or a file in a worktree.
function inCheckout(folder){
 for(let at=folder;;at=path.dirname(at)){if(fs.lstatSync(path.join(at,'.git'),{throwIfNoEntry:false}))return true;if(at===path.dirname(at))return false;}
}
const within=(folder,file)=>{const to=path.relative(folder,file);return !to||to!=='..'&&!to.startsWith('..'+path.sep)&&!path.isAbsolute(to);};
// The real folder, so that a link cannot lead back into a repository.
function privateFolder(folder){
 const real=fs.realpathSync(folder);
 if(within(fs.realpathSync(ROOT),real)||inCheckout(real))throw Error('Choose a private folder outside every Git repository.');
 return real;
}
const print=counts=>console.log(Object.entries(counts).map(([name,n])=>name+' '+n).join(', '));
function runPlan([from,owner,profile,to]){
 const folder=privateFolder(path.dirname(path.resolve(to))),{sql,counts}=waitingPlanSQL(fs.readFileSync(from),owner,profile);
 fs.writeFileSync(path.join(folder,path.basename(to)),sql,{flag:'wx',mode:0o600});
 print(counts);
}
function runPictures([from,owner,profile,to]){
 const source=privateFolder(path.dirname(path.resolve(from))),parent=privateFolder(path.dirname(path.resolve(to)));
 const read=name=>{const file=fs.realpathSync(path.join(source,name));if(path.isAbsolute(name)||!within(source,file))throw Error('outside');return fs.readFileSync(file);};
 const {files,counts}=waitingPicturesSQL(fs.readFileSync(from),owner,profile,read),folder=path.join(parent,path.basename(to));
 fs.mkdirSync(folder,{mode:0o700});
 for(const [at,sql] of files.entries())fs.writeFileSync(path.join(folder,String(at+1).padStart(2,'0')+'.sql'),sql,{flag:'wx',mode:0o600});
 print(counts);
}
function run(args){
 const pictures=args[0]==='--pictures',own=pictures?args.slice(1):args;
 if(own.length!==4)throw Error('Usage: node scripts/pcc-waiting-plan.mjs <plan.json, spares.json, daily.json, names.json or changes.json> <owner id> <profile id> <new file.sql>\n   or: node scripts/pcc-waiting-plan.mjs --pictures <pictures.json> <owner id> <profile id> <new folder>');
 (pictures?runPictures:runPlan)(own);
}
// A system error holds a path, so only its code is shown.
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))try{run(process.argv.slice(2));}catch(error){console.error(error.code?'A file could not be read or written: '+error.code:error.message);process.exitCode=1;}
