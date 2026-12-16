const {test}=require('node:test');const a=require('node:assert/strict');
const {fixture}=require('./intelligence-assembly-fixture.cjs');
const {projectBriefingHomeSummary}=require('../.build/apps/api/src/modules/intelligence/home-summary');
const unavailable={freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null};
test('compact home count reflects admitted headlines only, original stale observation and partial coverage',async t=>{
 const f=fixture(t);const admitted=f.declared(13,{runFailed:true});f.insert(admitted);f.setTrusted(admitted);const r=await f.read();a.equal(r.ok,true);a.equal(r.data.calendar.data.length,1);
 a.deepEqual(projectBriefingHomeSummary(r.data),{freshness:{status:'stale',observedAt:r.data.briefing.freshness.observedAt},coverage:'partial',data:{count:1}});
});
test('missing or denied briefing remains unavailable, not zero or a substitute calendar count',async t=>{
 const f=fixture(t);f.setAuthority(x=>({...x,rights:[{...f.ar,display:false},f.ca]}));const r=await f.read();a.equal(r.ok,true);a.ok(r.data.calendar.data);a.deepEqual(projectBriefingHomeSummary(r.data),unavailable);a.deepEqual(projectBriefingHomeSummary(null),unavailable);
});
