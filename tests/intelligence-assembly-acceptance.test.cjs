const {test}=require('node:test');
const a=require('node:assert/strict');
const {fixture,owner,stamp,day,digest}=require('./intelligence-assembly-fixture.cjs');
const {readIntelligence}=require('../.build/apps/api/src/modules/intelligence/upstream/read-service');
const unavailable={ok:false,code:'UNAVAILABLE'};

test('exact assembly reader + query: independently admitted dual-source snapshot, separate coverage and stale dates',async t=>{
 const f=fixture(t);f.reopen();const r=await f.read();a.equal(r.ok,true);const v=r.data;
 a.equal(v.briefing.freshness.status,'fresh');a.equal(v.briefing.data[0].title,f.news.title);a.equal(v.briefing.data[0].submittedAt,f.news.submittedAt);
 a.deepEqual(v.calendar.freshness,{status:'stale',observedAt:stamp(f.now-86400000)});a.equal(v.calendar.data[0].date,f.event.date);a.equal(v.calendar.data[0].kind,'office_holiday');
 a.equal(v.briefing.coverage,'partial');a.equal(v.calendar.coverage,'partial');a.deepEqual(v.categories,{national:'unknown',international:'unknown',politics:'unknown',ai_ml:'partial',technology:'unknown',economy:'unknown'});
 a.deepEqual(Object.keys(v).sort(),['briefing','calendar','categories']);a.equal(f.reads(),1);a.equal(f.authorityCalls(),3);
});
test('missing snapshot and restored older independently unadmitted revision cannot yield successful empty result',async t=>{
 const f=fixture(t);f.db().prepare('DELETE FROM intelligence_snapshot WHERE owner_scope=?').run(owner);a.deepEqual(await f.read(),unavailable);
 const old=f.declared(11,{runFailed:true});f.insert(old);a.deepEqual(await f.read(),unavailable);
 // A self-asserted restored row at the current version still cannot substitute the admitted digest.
 f.insert({...old,revision:f.admitted.revision});a.deepEqual(await f.read(),unavailable);
 f.insert(f.admitted);a.equal((await f.read()).ok,true);a.equal(f.reads(),4);
});
test('same-revision changed JSON with original digest and changed digest both deny; new independent admission permits only exact bytes',async t=>{
 const f=fixture(t);const altered=f.admitted.bytes.replace('Synthetic acceptance research','Substituted research');
 f.db().prepare('UPDATE intelligence_snapshot SET snapshot_json=? WHERE owner_scope=?').run(altered,owner);a.deepEqual(await f.read(),unavailable);
 f.db().prepare('UPDATE intelligence_snapshot SET admitted_snapshot_digest=? WHERE owner_scope=?').run(digest(altered),owner);a.deepEqual(await f.read(),unavailable);
 const next=f.declared(13,{runFailed:true});f.insert(next);a.deepEqual(await f.read(),unavailable);
 f.setTrusted(next);const r=await f.read();a.equal(r.ok,true);a.equal(r.data.briefing.freshness.status,'stale');a.equal(r.data.briefing.data[0].title,f.news.title);
});
test('current source policy mismatch hides only that source; no invented coverage or source date',async t=>{
 const f=fixture(t);f.setAuthority(x=>({...x,rights:[{...f.ar,revision:6,display:false},f.ca]}));
 const r=await f.read();a.equal(r.ok,true);a.deepEqual(r.data.briefing,{freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null});a.equal(r.data.categories.ai_ml,'unknown');a.equal(r.data.calendar.data[0].title,f.event.title);
 f.setAuthority(x=>({...x,rights:[f.ar,{...f.ca,revision:6,store:false}]}));const q=await f.read();a.equal(q.ok,true);a.equal(q.data.briefing.data[0].title,f.news.title);a.deepEqual(q.data.calendar,{freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null});
});
test('admitted observation-day retention/purge gates reject older batch even when event date itself is outside the watermark',async t=>{
 const f=fixture(t);f.setAuthority(x=>({...x,retainFromLocalDate:day(f.now)}));a.deepEqual(await f.read(),unavailable);
 f.setAuthority(x=>({...x,purgedThroughLocalDate:day(f.now-86400000)}));a.deepEqual(await f.read(),unavailable);
 f.setAuthority(x=>({...x,recoveryEpoch:10}));a.deepEqual(await f.read(),unavailable);
});
test('independent admitted state changes only after actual projection, result must not escape',async t=>{
 const f=fixture(t);let projected=false;f.setAuthority(x=>projected?{...x,stateRevision:x.stateRevision+1}:x);
 const r=await f.read(async(...args)=>{const view=await readIntelligence(...args);a.equal(view.briefing.data[0].title,f.news.title);projected=true;return view;});
 a.deepEqual(r,unavailable);a.equal(f.reads(),1);a.equal(f.authorityCalls(),3);
});
test('source rights expire between actual projection and response, not a stale successful response',async t=>{
 const f=fixture(t);const expires=f.now+10000;
 // Independently admit a new snapshot with a matching short-lived source policy.
 const state=JSON.parse(f.admitted.bytes);state.batches[0].rights.validUntil=stamp(expires);const record=f.declared(13,{batches:state.batches});f.insert(record);f.setTrusted(record);
 f.setAuthority(x=>({...x,rights:[{...f.ar,validUntil:stamp(expires)},f.ca]}));
 const r=await f.read(async(...args)=>{const v=await readIntelligence(...args);a.equal(v.briefing.data[0].title,f.news.title);f.setClock(expires);return v;});a.deepEqual(r,unavailable);a.equal(f.reads(),1);
});
test('IST day rolls after actual projection while authority and rights remain valid, old freshness is denied',async t=>{
 // Test-only SQLite strftime clock: deterministic rollover with the exact SELECT.
 const f=fixture(t,Date.parse('2026-12-15T18:29:00.000Z'));const boundary=Date.parse('2026-12-15T18:30:00.000Z');
 a.ok(boundary<f.binding.scopeExpiresAtMs);a.ok(boundary<Date.parse(f.ar.validUntil));a.ok(boundary<f.binding.principal.expiresAtMs);
 const r=await f.read(async(...args)=>{const v=await readIntelligence(...args);a.ok(v.briefing.data);a.equal(v.briefing.freshness.status,'fresh');f.setClock(boundary);return v;});a.deepEqual(r,unavailable);a.equal(f.reads(),1);a.equal(f.authorityCalls(),3);
});
