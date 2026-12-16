const {test}=require('node:test');const a=require('node:assert/strict');
const {fixture,owner,recipient,stamp,day}=require('./intelligence-assembly-fixture.cjs');
const {INTELLIGENCE_PRIMARY_SELECT}=require('../.build/apps/api/src/modules/intelligence/primary-query');
const {prepareAuthenticatedBriefingHome}=require('../.build/apps/api/src/modules/intelligence/authenticated-home-summary');
function harness(t,now){
 const f=fixture(t,now),abort=new AbortController();let reads=0,resolutions=0,resolve=()=>f.binding;
 const db={prepare(query){a.equal(query,INTELLIGENCE_PRIMARY_SELECT);return {bind(...values){a.equal(values.length,16);return {async first(){reads++;return f.db().prepare(query).get(Object.fromEntries(values.map((v,i)=>[`?${i+1}`,v])))??null;}};}};}};
 const port={db,authority:{async readCurrent(b){return f.authority(b);}}};
 const prepare=(initial=f.binding)=>prepareAuthenticatedBriefingHome(initial,async()=>{resolutions++;return resolve(resolutions);},port,abort.signal,f.clock);
 return {f,abort,prepare,reads:()=>reads,resolutions:()=>resolutions,setResolve:x=>{resolve=x;}};
}
const expected=(f,status='fresh')=>({ownerScope:owner,recipientScope:recipient,projection:{freshness:{status,observedAt:stamp(f.now)},coverage:'partial',data:{count:1}}});
test('prepared handle reveals no count; exact admitted headline-only summary finalizes once, one primary read',async t=>{
 const h=harness(t);h.f.reopen();const prepared=await h.prepare();a.ok(prepared);a.deepEqual(Object.keys(prepared),['finalize']);a.equal(JSON.stringify(prepared),'{}');a.deepEqual(await prepared.finalize(),expected(h.f));a.equal(await prepared.finalize(),null);a.equal(h.reads(),1);
});
test('stale observation remains stale and partial; denied news is unavailable even with valid calendar',async t=>{
 const h=harness(t);const r=h.f.declared(13,{runFailed:true});h.f.insert(r);h.f.setTrusted(r);const p=await h.prepare();a.ok(p);a.deepEqual(await p.finalize(),expected(h.f,'stale'));
 h.f.setAuthority(x=>({...x,rights:[{...h.f.ar,display:false},h.f.ca]}));a.equal(await h.prepare(),null);
});
test('missing or tampered/restored primary snapshot never creates a summary handle',async t=>{
 const h=harness(t);h.f.db().prepare('DELETE FROM intelligence_snapshot WHERE owner_scope=?').run(owner);a.equal(await h.prepare(),null);
 h.f.insert(h.f.declared(11));a.equal(await h.prepare(),null);h.f.insert({...h.f.admitted,bytes:h.f.admitted.bytes.replace('Synthetic acceptance research','Substituted research')});a.equal(await h.prepare(),null);
});
test('initial request context must match freshly verified session and independent scope',async t=>{
 const h=harness(t);for(const delta of [{recipientScope:'foreign-recipient'},{configRevision:5},{recoveryEpoch:10},{scopeExpiresAtMs:h.f.binding.scopeExpiresAtMs-1000},{principal:{...h.f.binding.principal,sessionId:'other-session'}}]){
  h.setResolve(()=>({...h.f.binding,...delta}));a.equal(await h.prepare(),null);
 }a.equal(h.reads(),0);
});
test('revocation or scope change while other home work runs denies final acceptance',async t=>{
 const h=harness(t);const p=await h.prepare();a.ok(p);h.setResolve(()=>null);a.equal(await p.finalize(),null);
 h.setResolve(()=>h.f.binding);const q=await h.prepare();a.ok(q);h.setResolve(()=>({...h.f.binding,configRevision:5}));a.equal(await q.finalize(),null);a.equal(h.reads(),2);
});
test('independent admission or retention change during home aggregation invalidates count',async t=>{
 const h=harness(t);const p=await h.prepare();a.ok(p);h.f.setTrusted(h.f.declared(13));a.equal(await p.finalize(),null);
 h.f.setTrusted(h.f.admitted);const q=await h.prepare();a.ok(q);h.f.setAuthority(x=>({...x,purgedThroughLocalDate:day(h.f.now)}));a.equal(await q.finalize(),null);a.equal(h.reads(),2);
});
test('source rights expiry and authority deadline crossed during aggregation deny',async t=>{
 const h=harness(t,Date.parse('2026-12-16T01:00:00Z'));const p=await h.prepare();a.ok(p);h.f.setClock(h.f.now+1200000);a.equal(await p.finalize(),null);
 h.f.setClock(h.f.now);h.f.setAuthority(x=>({...x,authorityExpiresAtMs:h.f.now+2400000}));const q=await h.prepare();a.ok(q);h.f.setClock(h.f.now+1800000);a.equal(await q.finalize(),null);
});
test('IST day rollover during aggregation and backwards clock deny',async t=>{
 const h=harness(t,Date.parse('2026-12-15T18:29:59Z'));const p=await h.prepare();a.ok(p);h.f.setClock(h.f.now+2000);a.equal(await p.finalize(),null);
 h.f.setClock(h.f.now);const q=await h.prepare();a.ok(q);h.f.setClock(h.f.now-1);a.equal(await q.finalize(),null);
});
test('abort before read or during aggregation/final authority recheck hides count',async t=>{
 const h=harness(t);const p=await h.prepare();a.ok(p);h.f.setAuthority(x=>{h.abort.abort();return x;});a.equal(await p.finalize(),null);a.equal(await h.prepare(),null);a.equal(h.reads(),1);
});
test('fresh scope checked again after final independent authority I/O; concurrent finalize is single-use',async t=>{
 const h=harness(t);const p=await h.prepare();a.ok(p);h.f.setAuthority(x=>{h.setResolve(()=>null);return x;});a.deepEqual(await Promise.all([p.finalize(),p.finalize()]),[null,null]);a.equal(h.reads(),1);
});
