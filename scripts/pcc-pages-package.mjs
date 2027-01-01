// Reuse the locked esbuild used by the existing native Worker checks.
// Produce a single Pages advanced-mode module and the existing React output.
// Manifest is outside the deployable site; all files are enumerated and hashed.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';
import {festivalAssets} from './pcc-festival-assets.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),hex=x=>typeof x==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(x);
const fail=()=>{throw Error('PCC_PAGES_PACKAGE_DENIED');};
const routes=JSON.stringify({version:1,include:['/*'],exclude:[]});
const taiyouAssets=Object.freeze({"assets/taiyou-sun-dark.webp":"565156eb5da784cdf1c4117a5d300b05dae71d35","assets/taiyou-sun-light.webp":"d292f5b3f8306925b93f1db4b7bee77324072a01","assets/taiyou-favicon-transparent-dark.svg":"42e095d41b8249e68c65dcf6b6301b254c99aa26","assets/taiyou-favicon-transparent-light.svg":"d707389b385d6322824b3e4e3ac5f4b96dd47df4","assets/pcc-scene-dawn-v2.webp":"65264565eac640ae6d9e06341a52b7ee63f758c1","assets/pcc-scene-day.webp":"f47dee5746886198eeb111942bd5b84b60449b0d","assets/pcc-scene-dusk-v2.webp":"8208cba154f394dd31c6e7c106bb8de44e5aba64","assets/pcc-scene-night-v2.webp":"8df76426a1c40abd1c9d345c15518529c393cb7e","assets/pcc-scene-night-phone-v2.webp":"356c1bbe29d8732ad54de7e027bbe2c5dd348965","assets/pcc-moon.webp":"8e099eb483780a9dd25ca11cb098b272d286ae08","assets/pcc-weather-clouds.webp":"ca4452812445dca1d34f3ee399d8be2e0aa889db","assets/pcc-weather-deck.webp":"4cd13aabe944b9bde0cfdff66ea4b57273bb3d3e","assets/pcc-weather-mist.webp":"76e16c6981f83190dd0c331d40ec96c30d6a9e0a","assets/taiyou.webmanifest":"98d9ec26b8fd94afcecef6836ff07347c686616f"});
const allowed=p=>['_worker.js','_routes.json','index.html'].includes(p)||/^assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(p)||Object.hasOwn(taiyouAssets,p)||festivalDigest(p)!==undefined;
// The digest pinned for a festival picture, or undefined for any other path.
function festivalDigest(p){const name=p.startsWith('assets/')?p.slice(7):'';return Object.hasOwn(festivalAssets,name)?festivalAssets[name]:undefined;}
function scan(dir,rel=''){
 const root=fs.lstatSync(dir);if(!root.isDirectory()||root.isSymbolicLink())fail();
 const out=[];
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const name=entry.name,p=rel?rel+'/'+name:name,absolute=path.join(dir,name);
  if(entry.isSymbolicLink())fail();
  if(entry.isDirectory()){if(p!=='assets')fail();out.push(...scan(absolute,p));}
  else {if(!entry.isFile()||!allowed(p))fail();const bytes=readPayload(absolute),str=bytes.toString('utf8');
   if(Object.hasOwn(taiyouAssets,p)&&createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==taiyouAssets[p])fail();
   const pinned=festivalDigest(p);if(pinned!==undefined&&sha(bytes)!==pinned)fail();
   if(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|hf_[A-Za-z0-9]{24,}|__fixture_authorize|Lock synthetic notes device|Synthetic secret text|sourceMappingURL=/.test(str))fail();
   out.push({path:p,size:bytes.length,sha256:sha(bytes)});
  }
 }
 return out.sort((a,b)=>a.path.localeCompare(b.path,'en'));
}
function manifest(dir,source,tree,lock){
 if(!hex(source)||!hex(tree)||!/^[a-f0-9]{64}$/.test(lock))fail();
 const site=path.join(dir,'site'),files=scan(site);
 if(files.length<4||files.length>96||files.reduce((n,e)=>n+e.size,0)>8*1024*1024||!['_worker.js','_routes.json','index.html'].every(p=>files.some(f=>f.path===p))||!files.some(f=>/^assets\/.+\.js$/.test(f.path))||fs.readFileSync(path.join(site,'_routes.json'),'utf8')!==routes)fail();
 return JSON.stringify({version:1,target:'pages',source,tree,lock,files});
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
 if(!/^[a-f0-9]{64}$/.test(digest)||JSON.stringify(fs.readdirSync(dir).sort())!=='["manifest.json","site"]')fail();
 const raw=readManifest(path.join(dir,'manifest.json')).toString('utf8');if(sha(raw)!==digest||raw!==manifest(dir,source,tree,lock))fail();
 return true;
}
// Reconstruct the earlier manifest using only its known metadata header and
// every candidate file triple. A matching pinned digest proves byte equality
// of the complete payload; verify() separately verifies all actual file bytes.
export function baselineManifest(raw,source,tree,lock,prior){
 try{
  if(typeof raw!=='string'||raw.length>8192||!hex(source)||!hex(tree)||!prior||lock!==prior.lock||source===prior.source||!hex(prior.source)||!hex(prior.tree)||! /^[a-f0-9]{64}$/.test(prior.digest))return null;
  const m=JSON.parse(raw);
  if(m.version!==1||m.target!=='pages'||m.source!==source||m.tree!==tree||m.lock!==lock||!Array.isArray(m.files)||raw!==JSON.stringify({version:1,target:'pages',source,tree,lock,files:m.files}))return null;
  const old=JSON.stringify({version:1,target:'pages',source:prior.source,tree:prior.tree,lock:prior.lock,files:m.files});
  return sha(old)===prior.digest?old:null;
 }catch{return null;}
}
export const knownGoodBaseline=Object.freeze({source:'86ca3cfcbccd2b8be8a38f5320727a6a60471669de1ee8f1198290d80d94e0dd',tree:'31f087b40d4089fb718d0dbb5a6eae6da88417720158066623dbeda2fc6e859e',lock:'d5b928830d8d0812d9ee4fa5679f6f5d87f9718101fa17eaeeda44d0c40a26b5',digest:'b8e9f462067007d27c8034bc8e6735f7b3467279775faf0b82a93a268829c0d7'});
export function verifyBaseline(dir,source,tree,lock){
 const raw=fs.readFileSync(path.join(dir,'manifest.json'),'utf8');
 verify(dir,source,tree,lock,sha(raw));
 const old=baselineManifest(raw,source,tree,lock,knownGoodBaseline);if(!old)throw Error('PCC_BASELINE_PAYLOAD_MISMATCH');
 return old;
}
export async function build(dir,source,tree,lock){
 const {buildSync}=await import('esbuild');
 fs.mkdirSync(dir,{mode:0o700});const site=path.join(dir,'site');fs.cpSync('dist/web',site,{recursive:true,errorOnExist:true,force:false});
 const worker=path.join(site,'_worker.js');if(fs.existsSync(worker)||fs.existsSync(path.join(site,'_routes.json')))fail();
 buildSync({entryPoints:['apps/api/src/pages-entry.ts'],bundle:true,format:'esm',platform:'browser',target:'es2022',external:['cloudflare:sockets'],outfile:worker,logLevel:'silent',sourcemap:false});
 fs.writeFileSync(path.join(site,'_routes.json'),routes,{flag:'wx'});
 const raw=manifest(dir,source,tree,lock),digest=sha(raw);fs.writeFileSync(path.join(dir,'manifest.json'),raw,{flag:'wx'});verify(dir,source,tree,lock,digest);return digest;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const [mode,dir,source,tree,lock,digest]=process.argv.slice(2);
  if(mode==='build')console.log('PCC_PAGES_PACKAGE_SHA256='+await build(dir,source,tree,lock));
  else if(mode==='verify'){verify(dir,source,tree,lock,digest);console.log('PCC_PAGES_PACKAGE_VERIFIED');}
  else if(mode==='verify-known-good-baseline'){verifyBaseline(dir,source,tree,lock);console.log('PCC_KNOWN_GOOD_BASELINE_PAYLOAD_VERIFIED');}
  else fail();
 }catch{console.error('PCC_PAGES_PACKAGE_DENIED');process.exitCode=1;}
}
