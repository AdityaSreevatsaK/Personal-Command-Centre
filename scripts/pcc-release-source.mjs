// Trusted control revision, not the release branch, owns these checks.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';
const deny=()=>{throw Error('PCC_SOURCE_POLICY_DENIED');};
const sha=s=>createHash('sha256').update(s).digest('hex');
const git=(dir,args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:1024*1024,timeout:30000});
const hex=x=>typeof x==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(x);
const safe=x=>typeof x==='string'&&/^[A-Za-z0-9_.\/-]{1,200}$/.test(x)&&!x.split('/').some(p=>!p||p==='.'||p==='..')&&(/^(apps\/api\/src\/|apps\/web\/src\/|packages\/shared-core\/|src\/|tests\/|scripts\/|\.github\/workflows\/)/.test(x)||x==='wrangler.hosted-pilot.template.jsonc');
export const pins=Object.freeze(['package.json','package-lock.json','reviewed-lock.sha256','scripts/validate-lock.mjs','scripts/pcc-release-package.mjs','scripts/pcc-release-publish.mjs','scripts/pcc-release-target.mjs','tests/pcc-release-target-fixture.mjs','tests/pcc-automated-release.test.mjs','tests/pilot-root-readiness-native.test.cjs','tests/pilot-config-preflight.test.mjs','apps/api/src/auth/pilot-readiness.ts','apps/api/src/auth/pilot-init-diagnostic.ts','apps/api/src/hosted-pilot.ts','scripts/pilot-config-preflight.mjs','scripts/pilot-init-probe.mjs','tests/pilot-init-diagnostic-native.test.cjs','.github/workflows/pcc-verify-release.yml','.github/workflows/pcc-release-codeql.yml']);
export function checkEvidence(p,e){
 if(!p||p.version!==2||!hex(p.base)||!hex(p.source)||!hex(p.releaseParent)||p.releaseParent===p.source||!Number.isSafeInteger(p.releasePR)||p.releasePR<1||!hex(p.tree)||!/^[a-f0-9]{64}$/.test(p.lock)||!Array.isArray(p.allowedDelta)||p.allowedDelta.length>128||p.allowedDelta.some(x=>!safe(x))||new Set(p.allowedDelta).size!==p.allowedDelta.length||JSON.stringify(p.allowedDelta)!==JSON.stringify([...p.allowedDelta].sort()))return false;
 return hex(e?.source)&&e.source!==p.source&&e.source!==p.releaseParent&&Array.isArray(e.parents)&&JSON.stringify(e.parents)===JSON.stringify([p.releaseParent,p.source])&&e.tree===p.tree&&e.lock===p.lock&&e.controlLock===p.lock&&e.ancestor===true&&Array.isArray(e.delta)&&JSON.stringify([...e.delta].sort())===JSON.stringify(p.allowedDelta)&&e.clean===true&&e.controlClean===true&&e.controlSha===e.expectedControlSha&&hex(e.controlSha)&&pins.every(x=>e.equalPins?.[x]===true);
}
const regular=(dir,p)=>{const f=path.join(dir,p),s=fs.lstatSync(f);if(!s.isFile()||s.isSymbolicLink()||fs.realpathSync(f)!==f)deny();return fs.readFileSync(f);};
export function verifySource(control,source,expectedControlSha){
 const p=JSON.parse(regular(control,'config/pcc-disabled-release-policy.json'));
 const actual=git(source,['rev-parse','HEAD']).trim();
 let ancestor=false;try{git(source,['merge-base','--is-ancestor',p.base,actual]);git(source,['merge-base','--is-ancestor',p.source,actual]);ancestor=true;}catch{}
 const e={source:actual,parents:git(source,['show','-s','--format=%P',actual]).trim().split(' '),tree:git(source,['rev-parse','HEAD^{tree}']).trim(),lock:sha(regular(source,'package-lock.json')),controlLock:sha(regular(control,'package-lock.json')),ancestor,delta:git(source,['diff','--name-only','-z',p.base,actual]).split('\0').filter(Boolean),clean:git(source,['status','--porcelain']).trim()==='',controlClean:git(control,['status','--porcelain']).trim()==='',controlSha:git(control,['rev-parse','HEAD']).trim(),expectedControlSha,equalPins:Object.fromEntries(pins.map(x=>[x,regular(control,['apps/api/src/auth/pilot-readiness.ts','apps/api/src/auth/pilot-init-diagnostic.ts','apps/api/src/hosted-pilot.ts','scripts/pilot-config-preflight.mjs','scripts/pilot-init-probe.mjs','tests/pilot-init-diagnostic-native.test.cjs','tests/pilot-config-preflight.test.mjs','tests/pilot-root-readiness-native.test.cjs'].includes(x)?'config/release-test-pins/'+x.split('/').pop():x).equals(regular(source,x))]))};
 if(!checkEvidence(p,e))deny();return p;
}
if(process.argv[1]&&path.resolve(process.argv[1])===new URL(import.meta.url).pathname){
 try{verifySource(...process.argv.slice(2));console.log('PCC_TRUSTED_CONTROL_SOURCE_OK');}catch{console.error('PCC_SOURCE_POLICY_DENIED');process.exitCode=1;}
}
