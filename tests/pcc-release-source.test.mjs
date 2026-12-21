import test from 'node:test';import a from 'node:assert/strict';import {checkEvidence,pins} from '../scripts/pcc-release-source.mjs';
const h=x=>x.repeat(64),p={version:2,base:h('a'),source:h('b'),releaseParent:h('f'),releasePR:1,tree:h('c'),lock:h('d'),allowedDelta:['apps/api/src/hosted-pilot.ts']};
const e={source:h('0'),parents:[p.releaseParent,p.source],tree:p.tree,lock:p.lock,controlLock:p.lock,ancestor:true,delta:[...p.allowedDelta],clean:true,controlClean:true,controlSha:h('e'),expectedControlSha:h('e'),equalPins:Object.fromEntries(pins.map(x=>[x,true]))};
test('trusted independent source policy accepts exact current reviewed source and control only',()=>a.equal(checkEvidence(p,e),true));
test('altered verification, CodeQL, publisher, package verifier, tests, lock, unsafe delta, wrong tree or ancestry deny',()=>{
 for(const change of [x=>x.equalPins['.github/workflows/pcc-verify-release.yml']=false,x=>x.equalPins['.github/workflows/pcc-release-codeql.yml']=false,x=>x.equalPins['scripts/pcc-release-publish.mjs']=false,x=>x.equalPins['apps/api/src/auth/oidc-flow.ts']=false,x=>x.equalPins['apps/api/src/auth/pilot-init-diagnostic.ts']=false,x=>x.equalPins['apps/api/src/hosted-pilot.ts']=false,x=>x.equalPins['scripts/pilot-init-probe.mjs']=false,x=>x.equalPins['scripts/pcc-release-package.mjs']=false,x=>x.equalPins['tests/pilot-root-readiness-native.test.cjs']=false,x=>x.lock=h('a'),x=>x.controlLock=h('a'),x=>x.ancestor=false,x=>x.delta.push('private.json'),x=>x.source=p.source,x=>x.parents=[p.source,p.releaseParent],x=>x.parents=[p.releaseParent,h('9')],x=>x.parents=[p.releaseParent],x=>x.tree=h('a'),x=>x.controlSha=h('a'),x=>x.clean=false,x=>x.controlClean=false]){const q=structuredClone(e);change(q);a.equal(checkEvidence(p,q),false);}
 a.equal(checkEvidence({...p,allowedDelta:['../escape']},e),false);a.equal(checkEvidence({...p,allowedDelta:['apps/api/src/hosted-pilot.ts','apps/api/src/hosted-pilot.ts']},e),false);
});

// Control-only read-only reconciliation regressions, no source/runtime mount.
import './pcc-release-reconcile.test.mjs';

// Explicit Pages policy cannot be consumed by the retained Worker publisher.
test('Pages target must be explicitly selected; old Worker publisher fails closed',()=>{const pages={...p,target:'pages'};a.equal(checkEvidence(pages,e),false);a.equal(checkEvidence(pages,e,'pages'),true);a.equal(checkEvidence(p,e,'pages'),false);});

// Trusted control-only deployment and setup checks.
import './pcc-pages-production.test.mjs';
import './pcc-production-schema-gate.test.mjs';
import './pcc-production-initial-setup.test.mjs';
import './pcc-pages-initial-catchup.test.mjs';
