// TEST ONLY. Independent synthetic policy and prescribed commands; never an
// actual consent/receipt witness or production authority. No real health data.
import {healthProofKey,healthCaptureDigest} from '../../apps/api/src/core/health-shared-admission.ts';
const TTL=28800000;
const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),v=>v.toString(16).padStart(2,'0')).join('');
export async function createSyntheticHealthFixture(db,{owner,recipient,issuer,subject,profile,today,run,scenario}){
 const expires=Date.now()+1800000,policyId='fixture-health-policy',key=JSON.stringify([owner,'health',profile,today,'weightG']);
 await run('INSERT INTO tx_retention VALUES(?,?,?,?,?)',key,owner,recipient,1,1);
 await run('INSERT INTO health_write_scope VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',owner,recipient,profile,today,'weightG',1,1,1,1,policyId,1,expires);
 const sequence=scenario==='health-write-revoke'?[['health-revoke',null,81000]]:scenario==='health-write-proof-deny'||scenario==='health-write-retire'||scenario==='health-write-expire'?[['health-create',null,81000],['health-blocked',1,80500]]:[['health-create',null,81000],['health-lost',1,80500],['health-blocked',2,80000],['health-final',2,80000]];
 // Expected commands and receipt identities originate from a declared inventory,
 // never the primary DB or request. The map below is a test witness only.
 const approved=new Map();
 for(const [key,expected,value] of sequence)approved.set(key,Object.freeze({profileId:profile,day:today,metric:'weightG',expected,key,digest:await digest([today,'weightG',value,expected])}));
 const authority={ownerId:owner,issuer,subject,authorityEpoch:1,active:true},authorityBytes=JSON.stringify(authority);
 let boundSession=null,revokeArmed=false,retiredOnce=false;
 const receiptCounts=new Map();
 const captureWitness=new Map(),valid=p=>p.kind==='owner'&&p.ownerId===owner&&p.issuer===issuer&&p.subject===subject&&p.revoked===false&&p.expiresAtMs>Date.now()&&typeof p.csrf==='string'&&/^[a-f0-9]{64}$/.test(p.csrf);
 async function sync(p){
 if(!valid(p))return false;
 if(boundSession===null){
 const bytes=JSON.stringify({...authority,sessionId:p.sessionId,csrf:p.csrf,issuedAtMs:p.expiresAtMs-TTL,expiresAtMs:p.expiresAtMs,revoked:false});
 const q=await db.prepare('INSERT INTO tx_authority(owner,recipient,session,authority,authority_epoch,recovery_epoch,config_revision,mutation_epoch,enabled,reconciled) SELECT ?,?,?,?,1,1,1,0,1,1 WHERE EXISTS(SELECT 1 FROM auth_session WHERE owner=? AND session_id=? AND issuer=? AND subject=? AND epoch=1 AND expires_at=? AND revoked=0) ON CONFLICT DO NOTHING').bind(owner,recipient,bytes,authorityBytes,owner,p.sessionId,issuer,subject,p.expiresAtMs).run();
 if(q.success!==true)return false;
 const row=await db.prepare('SELECT session,authority FROM tx_authority WHERE owner=? AND recipient=?').bind(owner,recipient).first();if(!row||row.session!==bytes||row.authority!==authorityBytes)return false;
 boundSession=p.sessionId;
 }
 if(boundSession!==p.sessionId)return false;
 // Fault injection: revoke the write-policy mirror only AFTER durable admission,
 // before the same-statement domain batch. Reads remain allowed for verification.
 if(revokeArmed){
 const held=await db.prepare("SELECT 1 AS held FROM tx_attempt WHERE owner=? AND kind='health' AND idem_key='health-revoke' AND state='open' AND execution_used=0").bind(owner).first();
 if(held?.held===1){await run('UPDATE health_write_scope SET enabled=0 WHERE owner_id=? AND profile_id=?',owner,profile);revokeArmed=false;}
 }
 return true;
 }
 const grant=p=>({ownerId:owner,profileId:profile,sessionId:p.sessionId,authorityVersion:1,expiresAtMs:Math.min(expires,p.expiresAtMs),today,readAllowed:true,writeAllowed:true});
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const proof={async prove(b,g,q,signal){
 const start=Date.now(),a=approved.get(q.attempt.key);
 if(signal.aborted||!a||!same(a,q.attempt)||!valid(b.principal)||b.principal.sessionId!==boundSession||b.recipientScope!==recipient||b.authorityEpoch!==1||b.recoveryEpoch!==1||b.configRevision!==1||!same(g,grant(b.principal))||q.bindingKey!==healthProofKey(b,g,a,q.phase,q.captureDigest)||start>=g.expiresAtMs)return null;
 const result=Object.freeze({bindingKey:q.bindingKey,policyId,observedAtMs:start,expiresAtMs:g.expiresAtMs});
 if(q.phase==='reserve'){
 if(q.captureDigest!==null||captureWitness.has(a.key))return null;
 captureWitness.set(a.key,await healthCaptureDigest(q.bindingKey,result));
 if(scenario==='health-write-revoke')revokeArmed=true;
 return result;
 }
 if(captureWitness.get(a.key)!==q.captureDigest)return null;
 if(q.phase==='execute'){
 // Independent denial after durable reserve, with the primary mirror unchanged.
 return scenario==='health-write-proof-deny'?null:result;
 }
 if(q.phase!=='receipt')return null;
 const n=(receiptCounts.get(a.key)??0)+1;receiptCounts.set(a.key,n);
 if(n===2){
 if(a.key==='health-lost')return null;
 if(scenario==='health-write-retire'){retiredOnce=true;return result;}
 if(scenario==='health-write-expire')return Object.freeze({...result,expiresAtMs:Date.now()});
 }
 return result;
 }};
 return Object.freeze({sync,grant,selectedProfile:()=>{if(retiredOnce){retiredOnce=false;return null;}return profile;},port:Object.freeze({db,proof})});
}
