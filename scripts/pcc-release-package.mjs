// Only already-public built assets and the reviewed disabled Worker bundle may
// cross the build -> fresh deployment runner boundary. No source maps, config,
// credentials, database, logs or arbitrary archive extraction.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {festivalAssets} from './pcc-festival-assets.mjs';
const fail=()=>{throw Error('RELEASE_PACKAGE_DENIED');};
const hex=s=>typeof s==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(s);
const sha=b=>createHash('sha256').update(b).digest('hex');
const taiyouAssets=Object.freeze({"web/assets/taiyou-sun-dark.webp":"565156eb5da784cdf1c4117a5d300b05dae71d35","web/assets/taiyou-sun-light.webp":"d292f5b3f8306925b93f1db4b7bee77324072a01","web/assets/taiyou-favicon-transparent-dark.svg":"42e095d41b8249e68c65dcf6b6301b254c99aa26","web/assets/taiyou-favicon-transparent-light.svg":"d707389b385d6322824b3e4e3ac5f4b96dd47df4","web/assets/pcc-scene-dawn-v2.webp":"65264565eac640ae6d9e06341a52b7ee63f758c1","web/assets/pcc-scene-day.webp":"f47dee5746886198eeb111942bd5b84b60449b0d","web/assets/pcc-scene-dusk-v2.webp":"8208cba154f394dd31c6e7c106bb8de44e5aba64","web/assets/pcc-scene-night-v2.webp":"8df76426a1c40abd1c9d345c15518529c393cb7e","web/assets/pcc-scene-night-phone-v2.webp":"356c1bbe29d8732ad54de7e027bbe2c5dd348965","web/assets/pcc-moon.webp":"8e099eb483780a9dd25ca11cb098b272d286ae08","web/assets/pcc-weather-clouds.webp":"ca4452812445dca1d34f3ee399d8be2e0aa889db","web/assets/pcc-weather-deck.webp":"4cd13aabe944b9bde0cfdff66ea4b57273bb3d3e","web/assets/pcc-weather-mist.webp":"76e16c6981f83190dd0c331d40ec96c30d6a9e0a","web/assets/taiyou.webmanifest":"98d9ec26b8fd94afcecef6836ff07347c686616f"});
const safe=(n)=>n==='worker.js'||n==='web/index.html'||/^web\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(n)||Object.hasOwn(taiyouAssets,n)||festivalDigest(n)!==undefined;
// The digest pinned for a festival picture, or undefined for any other path.
function festivalDigest(p){const name=p.startsWith('web/assets/')?p.slice(11):'';return Object.hasOwn(festivalAssets,name)?festivalAssets[name]:undefined;}
const scan=(dir,rel='',skipManifest=false)=>{
 const root=fs.lstatSync(dir);if(!root.isDirectory()||root.isSymbolicLink())fail();
 const out=[];
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const name=entry.name;
  if(skipManifest&&rel===''&&name==='manifest.json')continue;
  const r=rel?rel+'/'+name:name,p=path.join(dir,name);
  if(entry.isSymbolicLink())fail();
  if(entry.isDirectory()){if(!['web','web/assets'].includes(r))fail();out.push(...scan(p,r));}
  else{if(!entry.isFile()||!safe(r))fail();
   const bytes=readPayload(p),str=bytes.toString('utf8');
   if(Object.hasOwn(taiyouAssets,r)&&createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==taiyouAssets[r])fail();
   const pinned=festivalDigest(r);if(pinned!==undefined&&sha(bytes)!==pinned)fail();
   if(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|hf_[A-Za-z0-9]{24,}|__fixture_authorize|Lock synthetic notes device|Synthetic secret text|sourceMappingURL=/.test(str))fail();
   out.push({path:r,size:bytes.length,sha256:sha(bytes)});
  }
 }
 return out.sort((a,b)=>a.path.localeCompare(b.path,'en'));
};
function manifest(dir,source,tree,lock){
 if(!hex(source)||!hex(tree)||!/^[a-f0-9]{64}$/.test(lock))fail();
 const entries=scan(dir);
 if(entries.length<3||entries.length>96||!entries.some(e=>e.path==='worker.js')||!entries.some(e=>e.path==='web/index.html')||!entries.some(e=>/^web\/assets\/.+\.js$/.test(e.path))||entries.reduce((n,e)=>n+e.size,0)>8*1024*1024)fail();
 return {version:1,source,tree,lock,disabledOnly:true,files:entries};
}
export function makeConfig(dir,db){
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(db))fail();
 return {name:'pcc-hosted-synthetic-pilot',main:path.join(dir,'worker.js'),compatibility_date:'2025-12-01',compatibility_flags:['fetch_redirect_error'],workers_dev:false,preview_urls:false,routes:[],keep_vars:true,observability:{enabled:false},assets:{directory:path.join(dir,'web'),binding:'ASSETS',run_worker_first:true,not_found_handling:'none'},d1_databases:[{binding:'DB',database_name:'pcc-hosted-synthetic-pilot-db',database_id:db}]};
}
export function seal(dir,source,tree,lock){
 const value=manifest(dir,source,tree,lock),bytes=JSON.stringify(value);
 fs.writeFileSync(path.join(dir,'manifest.json'),bytes,{flag:'wx',mode:0o600});
 return sha(bytes);
}
// One descriptor for the checks and the read, so the file cannot be swapped in between.
// Windows has no O_NOFOLLOW, so the path must also be no link and still name the open file.
function readRegular(file,checkSize){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0)|(fs.constants.O_NONBLOCK??0));
 try{
  const s=fs.fstatSync(fd),named=fs.lstatSync(file);
  if(!s.isFile()||named.isSymbolicLink()||named.dev!==s.dev||named.ino!==s.ino)fail();
  checkSize(s);
  return fs.readFileSync(fd);
 }finally{fs.closeSync(fd);}
}
const readManifest=file=>readRegular(file,s=>{if(s.size>16384)fail();});
const readPayload=file=>readRegular(file,s=>{if(s.size<1||s.size>4*1024*1024)fail();});
export function verify(dir,source,tree,lock,digest){
 if(!/^[a-f0-9]{64}$/.test(digest))fail();
 const raw=readManifest(path.join(dir,'manifest.json'));if(sha(raw)!==digest)fail();
 const value=JSON.parse(raw.toString('utf8'));
 // Enumerate the exact full directory without moving the manifest or trusting
 // path names supplied by the manifest.
 const actual=scan(dir,'',true);
 if(JSON.stringify(value)!==JSON.stringify({version:1,source,tree,lock,disabledOnly:true,files:actual})||actual.length<3||actual.length>96||!actual.some(x=>x.path==='worker.js')||!actual.some(x=>x.path==='web/index.html')||!actual.some(x=>/^web\/assets\/.+\.js$/.test(x.path))||actual.reduce((n,e)=>n+e.size,0)>8*1024*1024)fail();
 return true;
}
const envFor=(dir)=>({PATH:process.env.PATH,HOME:dir,TMPDIR:dir,CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false',CLOUDFLARE_INCLUDE_PROCESS_ENV:'false'});
export function dryRun(dir,state,db){
 const config=path.join(state,'wrangler.json');fs.writeFileSync(config,JSON.stringify(makeConfig(dir,db)),{flag:'wx',mode:0o600});
 const p=spawnSync(path.resolve('node_modules/.bin/wrangler'),['deploy','--dry-run','--no-bundle','--config',config,'--outdir',path.join(state,'out')],{env:envFor(state),stdio:'ignore',timeout:120000});
 if(p.status!==0)fail();
}
export function build(dir,state,source,tree,lock){
 const template=JSON.parse(fs.readFileSync('wrangler.hosted-pilot.template.jsonc','utf8'));
 if(template.name!=='pcc-hosted-synthetic-pilot'||template.main!=='apps/api/src/hosted-pilot.ts'||template.compatibility_date!=='2025-12-01'||JSON.stringify(template.compatibility_flags)!=='["fetch_redirect_error"]'||template.workers_dev!==false||template.preview_urls!==false||JSON.stringify(template.routes)!=='[]'||JSON.stringify(template.assets)!=='{"directory":"./dist/web","binding":"ASSETS","run_worker_first":true,"not_found_handling":"none"}'||template.d1_databases?.length!==1||template.d1_databases[0].binding!=='DB'||template.d1_databases[0].database_id!=='REPLACE_WITH_APPROVED_D1_ID')fail();
 const cfg={...template,main:path.resolve(template.main),assets:{...template.assets,directory:path.resolve('dist/web')},d1_databases:[{binding:'DB',database_name:'pcc-hosted-synthetic-pilot-db',database_id:'00000000-0000-4000-8000-000000000004'}],observability:{enabled:false}};
 const cfgPath=path.join(state,'build.json');fs.writeFileSync(cfgPath,JSON.stringify(cfg),{flag:'wx',mode:0o600});
 const out=path.join(state,'bundle'),p=spawnSync(path.resolve('node_modules/.bin/wrangler'),['deploy','--dry-run','--config',cfgPath,'--outdir',out],{env:envFor(state),stdio:'ignore',timeout:120000});if(p.status!==0)fail();
 const js=fs.readdirSync(out).filter(x=>/\.js$/.test(x));if(js.length!==1)fail();
 fs.mkdirSync(dir,{mode:0o700});let bundle=fs.readFileSync(path.join(out,js[0]),'utf8');
 // Wrangler generated sourcemap comments are not executable code; exclude the
 // map and its reference from the immutable deployment package.
 bundle=bundle.replace(/\n\/\/# sourceMappingURL=[^\r\n]*(?:\r?\n)?$/,'\n');
 fs.writeFileSync(path.join(dir,'worker.js'),bundle,{flag:'wx',mode:0o600});fs.cpSync('dist/web',path.join(dir,'web'),{recursive:true,errorOnExist:true,force:false});
 const digest=seal(dir,source,tree,lock);verify(dir,source,tree,lock,digest);return digest;
}
if(process.argv[1]&&path.resolve(process.argv[1])===new URL(import.meta.url).pathname){
 try{const [mode,dir,state,source,tree,lock,digest]=process.argv.slice(2);
  if(mode==='build'){console.log(build(dir,state,source,tree,lock));}
  else if(mode==='verify-dry'){verify(dir,source,tree,lock,digest);dryRun(dir,state,'00000000-0000-4000-8000-000000000004');console.log('PCC_IMMUTABLE_DRY_RUN_OK');}
  else fail();
 }catch{console.error('PCC_RELEASE_PACKAGE_DENIED');process.exitCode=1;}
}
