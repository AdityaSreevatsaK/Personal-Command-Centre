// Test-only declared admission inventory, independent of mutable SQLite rows.
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const {mkdtempSync,readFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {INTELLIGENCE_PRIMARY_SELECT}=require('../.build/apps/api/src/modules/intelligence/primary-query');
const {createPersistentIntelligenceStore}=require('../.build/apps/api/src/modules/intelligence/upstream/persistent-store');
const {readIntelligence}=require('../.build/apps/api/src/modules/intelligence/upstream/read-service');
const {readAuthenticatedIntelligence}=require('../.build/apps/api/src/modules/intelligence/persistent-read');
const {SOURCES}=require('../.build/apps/api/src/modules/intelligence/upstream/recorded-sources');
const owner='acceptance-owner',recipient='acceptance-recipient',issuer='https://issuer.invalid',subject='acceptance-subject',session='acceptance-session';
const stamp=n=>new Date(n).toISOString(), day=n=>stamp(n+330*60000).slice(0,10), digest=s=>createHash('sha256').update(s,'utf8').digest('hex');
function fixture(t,controlledNow){
 const directory=mkdtempSync(join(tmpdir(),'pcc-intel-acceptance-'));const filename=join(directory,'primary.sqlite');let sql=new DatabaseSync(filename);
 t.after(()=>{sql.close();rmSync(directory,{recursive:true,force:true});});
 for(const f of ['security-auth','application-preferences','intelligence-snapshot'])sql.exec(readFileSync(join(__dirname,'../packages/testing/fixtures',f+'.sql'),'utf8'));
 // The initial clock is intentionally slightly earlier than the DB clock.
 const now=controlledNow??Date.now()-1000;let time=now;
 function configureClock(){if(controlledNow!==undefined)sql.function('strftime',(format,value)=>{assert.equal(value,'now');if(format==='%s')return String(Math.floor(time/1000));if(format==='%f')return new Date(time).toISOString().slice(17,23);throw Error('unexpected clock format');});}
 configureClock();
 const principal=Object.freeze({kind:'owner',ownerId:owner,sessionId:session,issuer,subject,expiresAtMs:now+7200000,revoked:false});
 const binding=Object.freeze({principal,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:9,configRevision:4,requestNowMs:now,scopeExpiresAtMs:now+3600000});
 const rights=(source,validUntil=now+1800000)=>({source,revision:5,validUntil:stamp(validUntil),display:true,store:true,verifiedFirstParty:true,document:SOURCES[source].document,edition:source==='arxiv'?'acceptance':'2026',region:source==='arxiv'?'global':'New Delhi office',kind:'recorded'});
 const ar=rights('arxiv'),ca=rights('cag-holidays');
 // These are deliberately fictional records with real parser shape, never provider data.
 const news={id:'arxiv-0000.00000',title:'Synthetic acceptance research',category:'ai_ml',submittedAt:stamp(now-2000),eventDate:null,url:'https://arxiv.org/abs/0000.00000',publisher:'arXiv',kind:'research_preprint'};
 const event={id:'cag:2026-12-15:Synthetic acceptance holiday',title:'Synthetic acceptance holiday',date:'2026-12-15',publisher:SOURCES['cag-holidays'].publisher,url:ca.document,region:ca.region,edition:ca.edition,kind:'office_holiday',classification:'gazetted'};
 const batch=(r,observedAt,headlines,events)=>({rights:r,observedAt,headlines,events});
 const declared=(revision=12,overrides={})=>{
  const state={batches:[batch(ar,stamp(now),[news],[]),batch(ca,stamp(now-86400000),[],[event])],runFailed:false,...overrides};
  const bytes=JSON.stringify(state);
  return Object.freeze({revision,bytes,digest:digest(bytes)});
 };
 const admitted=declared();let trusted=admitted;let modifyAuthority=x=>x;let authorityCalls=0,primaryReads=0;let resolve=()=>binding;
 function authority(b){
  assert.equal(b.principal.ownerId,owner);assert.equal(b.authorityEpoch,7);assert.equal(b.recoveryEpoch,9);
  return modifyAuthority({ownerScope:owner,authorityEpoch:7,purgeEpoch:8,recoveryEpoch:9,stateRevision:trusted.revision,admittedSnapshotDigest:trusted.digest,authorityExpiresAtMs:now+1200000,reconciled:true,revoked:false,retainFromLocalDate:day(now-172800000),purgedThroughLocalDate:null,rights:[ar,ca]},++authorityCalls);
 }
 const insert=(record)=>sql.prepare('INSERT OR REPLACE INTO intelligence_snapshot VALUES(?,?,?,?,?,?,?)').run(owner,7,8,9,record.revision,record.bytes,record.digest);
 sql.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,issuer,subject,7,1,1);
 sql.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,9,4,1,1);
 sql.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('synthetic-hash',session,owner,issuer,subject,7,principal.expiresAtMs-28800000,principal.expiresAtMs,'synthetic-sealed',0);
 insert(admitted);
 // D1-shaped local port; numbered placeholders use Node SQLite named bindings.
 // The primary SELECT is the exact S01 source, not a query copied into a mock.
 const database={prepare(query){return {bind(...values){return {async first(){assert.equal(query,INTELLIGENCE_PRIMARY_SELECT);primaryReads++;assert.equal(values.length,16);return sql.prepare(query).get(Object.fromEntries(values.map((v,i)=>[`?${i+1}`,v])))??null;}};}};}};
 const clock=()=>time;
 const create=b=>createPersistentIntelligenceStore(database,INTELLIGENCE_PRIMARY_SELECT,{readCurrent:async x=>authority(x)},b,clock);
 const read=(service=readIntelligence)=>readAuthenticatedIntelligence(async()=>resolve(),create,service,clock);
 return {now,clock,binding,read,admitted,declared,insert,db:()=>sql,authority,ar,ca,news,event,setTrusted:r=>{trusted=r;},setAuthority:f=>{modifyAuthority=f;authorityCalls=0;},setClock:n=>{time=n;},setResolve:f=>{resolve=f;},reads:()=>primaryReads,authorityCalls:()=>authorityCalls,reopen(){sql.close();sql=new DatabaseSync(filename);configureClock();}};
}
module.exports={fixture,owner,recipient,issuer,subject,stamp,day,digest};
