// Additive route acceptance test helper for S01's existing assembly runtime fixture.
// Call only with a fresh fixture from candidate 6e4aea91; the fixture's independent
// digest/version were fixed from declared seeds before any database queries.
const a=require('node:assert/strict');
const {createHash}=require('node:crypto');
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
async function assertIntelligenceRoutes(f,owner){
 const routes=['/api/v1/briefing','/api/v1/calendar'];
 const session=await f.login(),get=p=>f.req(p,'GET',{Cookie:session});
 const ok=async p=>{const r=await get(p);a.equal(r.status,200,p);a.equal(r.headers.get('Cache-Control'),'private, no-store');const body=await r.json();a.equal(body.ok,true);a.deepEqual(Object.keys(body.data).sort(),['coverage','data','freshness']);return body.data;};
 const unavailable={freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null};
 const homeSummary=async()=>{const home=await get('/api/v1/home');a.equal(home.status,200);const h=await home.json();const entry=h.data.features.find(x=>x.id==='intelligence');a.equal(entry.enabled,true);return entry.summary;};
 const denied=async()=>{for(const p of routes){const r=await get(p);a.equal(r.status,503,p);const body=await r.json();a.equal(body.ok,false);a.equal(body.error.code,'UNAVAILABLE');a.equal(Object.hasOwn(body,'data'),false);}a.deepEqual(await homeSummary(),unavailable);};
 // The source data and digest are the existing synthetic fixture's independently
 // declared inventory. Reading the row here is only to restore exact fixture bytes
 // after intentional mutation; never used to authorise the read or create proof.
 const original=await f.db.prepare('SELECT state_revision,snapshot_json,admitted_snapshot_digest FROM intelligence_snapshot WHERE owner_scope=?').bind(owner).first();a.ok(original);a.equal(hash(original.snapshot_json),original.admitted_snapshot_digest);
 const briefing=await ok(routes[0]),calendar=await ok(routes[1]);
 a.equal(briefing.coverage,'partial');a.equal(briefing.data.length,1);a.equal(briefing.data[0].kind,'research_preprint');a.equal(briefing.data[0].eventDate,null);a.ok(briefing.data[0].submittedAt);
 a.equal(calendar.coverage,'partial');a.equal(calendar.data.length,1);a.equal(calendar.data[0].kind,'office_holiday');a.equal(calendar.data[0].region,'New Delhi office');
 a.equal(Object.hasOwn(briefing.data[0],'rights'),false);a.equal(Object.hasOwn(calendar.data[0],'admittedSnapshotDigest'),false);
 // The compact count derives only from the admitted briefing, not calendar or guessed data.
 const summary=await homeSummary();a.deepEqual(summary,{freshness:briefing.freshness,coverage:'partial',data:{count:1}});
 const run=async(s,...args)=>{const r=await f.db.prepare(s).bind(...args).run();a.equal(r.success,true);};
 const altered=original.snapshot_json.replace('Synthetic research record','Substituted research record');a.notEqual(altered,original.snapshot_json);
 await run('UPDATE intelligence_snapshot SET snapshot_json=? WHERE owner_scope=?',altered,owner);await denied();
 await run('UPDATE intelligence_snapshot SET admitted_snapshot_digest=? WHERE owner_scope=?',hash(altered),owner);await denied();
 // Even exact original bytes at an unadmitted revision cannot be served.
 await run('UPDATE intelligence_snapshot SET snapshot_json=?,admitted_snapshot_digest=?,state_revision=? WHERE owner_scope=?',original.snapshot_json,original.admitted_snapshot_digest,original.state_revision+1,owner);await denied();
 await run('DELETE FROM intelligence_snapshot WHERE owner_scope=?',owner);await denied();
 // Restore only the original independently admitted snapshot. The expected
 // digest/version in the fixture's independent authority never changed.
 await run('INSERT INTO intelligence_snapshot VALUES(?,?,?,?,?,?,?)',owner,1,1,1,original.state_revision,original.snapshot_json,original.admitted_snapshot_digest);
 for(const [p,prior] of [[routes[0],briefing],[routes[1],calendar]]){const restored=await ok(p);a.deepEqual(restored.data,prior.data);a.equal(restored.freshness.observedAt,prior.freshness.observedAt);a.equal(restored.coverage,prior.coverage);}
 a.deepEqual(await homeSummary(),summary);
 for(const p of routes)a.equal((await get(p+'?owner=foreign')).status,404);
}
module.exports={assertIntelligenceRoutes};
