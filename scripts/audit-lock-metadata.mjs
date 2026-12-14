import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const MAX_PACKAGES=300, MAX_ADVISORIES=64, MAX_BODY=1024*1024, MAX_REPORT=2*1024*1024;
const NAME=/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/;
const VERSION=/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const ADVISORY=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
async function json(url, options, fetcher){
  const r=await fetcher(url,{...options,redirect:'error',credentials:'omit',signal:AbortSignal.timeout(10000)});
  assert.ok(r.ok,`metadata HTTP ${r.status}`);
  const reader=r.body.getReader(),chunks=[];let size=0;
  try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;assert.ok(size<=MAX_BODY,'metadata response too large');chunks.push(value);}}
  finally {await reader.cancel().catch(()=>{});}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function pool(items, fn){for(let i=0;i<items.length;i+=8)await Promise.all(items.slice(i,i+8).map(fn));}
export async function audit(lock, report, fetcher=fetch){
  assert.equal(lock.lockfileVersion,3);assert.ok(lock.packages?.['']);
  const entries=Object.entries(lock.packages).filter(([path])=>path);
  assert.ok(entries.length>0&&entries.length<=MAX_PACKAGES,'lock package cap');
  const versions=new Map();
  for(const [path,p] of entries){
    const name=path.split('node_modules/').at(-1);assert.match(name,NAME);assert.match(p.version,VERSION);
    const key=`${name}@${p.version}`, prior=versions.get(key);
    if(prior)assert.ok(prior.integrity===p.integrity&&prior.resolved===p.resolved,'inconsistent duplicate package metadata');
    else versions.set(key,{name,version:p.version,integrity:p.integrity,resolved:p.resolved});
  }
  const list=[...versions.values()];report.entries=entries.length;report.uniqueVersions=list.length;
  await pool(list,async p=>{
    const url=`https://registry.npmjs.org/${encodeURIComponent(p.name)}/${encodeURIComponent(p.version)}`;
    const m=await json(url,{},fetcher);
    assert.ok(m.name===p.name&&m.version===p.version&&m.dist?.tarball===p.resolved&&m.dist?.integrity===p.integrity,'registry metadata mismatch');
    // Store public metadata only, not maintainer profiles, URLs from attestations, or script bodies.
    report.registry[`${p.name}@${p.version}`]={name:m.name,version:m.version,tarball:m.dist.tarball,integrity:m.dist.integrity,license:m.license??null,engines:m.engines??null,typeScriptVersion:m.typeScriptVersion??null,dependencies:m.dependencies??{},peerDependencies:m.peerDependencies??{},optionalDependencies:m.optionalDependencies??{},installHooks:['preinstall','install','postinstall'].filter(k=>Object.hasOwn(m.scripts??{},k)),signatureCount:Array.isArray(m.dist.signatures)?m.dist.signatures.length:0,attestationsPresent:!!m.dist.attestations};
  });
  const ids=new Set();
  for(let i=0;i<list.length;i+=50){
    const queries=list.slice(i,i+50).map(p=>({package:{ecosystem:'npm',name:p.name},version:p.version}));
    const result=await json('https://api.osv.dev/v1/querybatch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({queries})},fetcher);
    assert.ok(Array.isArray(result.results)&&result.results.length===queries.length,'OSV incomplete result count');
    report.osvBatches.push({queries,response:result});
    for(const r of result.results){
      assert.ok(r&&typeof r==='object'&&!Array.isArray(r)&&!r.next_page_token&&Object.keys(r).every(k=>k==='vulns'||k==='next_page_token'),'OSV invalid or paginated response; manual review required');
      assert.ok(r.vulns===undefined||Array.isArray(r.vulns),'OSV invalid vulnerability list');
      for(const v of r.vulns??[]){assert.match(v.id,ADVISORY);ids.add(v.id);assert.ok(ids.size<=MAX_ADVISORIES,'OSV advisory cap');}
    }
  }
  await pool([...ids],async id=>{const v=await json(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`,{},fetcher);assert.equal(v.id,id,'OSV advisory identity mismatch');report.advisories[id]=v;});
  report.complete=true; // Collection complete, not a security approval, signature verification or install test.
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const bytes=readFileSync('package-lock.json');
  const report={time:new Date().toISOString(),lockSha256:createHash('sha256').update(bytes).digest('hex'),complete:false,registry:Object.create(null),osvBatches:[],advisories:Object.create(null)};
  try {await audit(JSON.parse(bytes),report);} catch {process.exitCode=1;console.error('Metadata audit incomplete; hold lock for review.');}
  const output=JSON.stringify(report,null,2)+'\n';
  if(Buffer.byteLength(output)>MAX_REPORT){process.exitCode=1;writeFileSync('lock-metadata-audit.json',JSON.stringify({time:report.time,lockSha256:report.lockSha256,complete:false,error:'report size cap'})+'\n');}
  else writeFileSync('lock-metadata-audit.json',output);
  if(report.complete&&!process.exitCode)console.log(`Metadata collected for ${report.uniqueVersions} versions, ${Object.keys(report.advisories).length} advisory IDs; manual review required.`);
}
