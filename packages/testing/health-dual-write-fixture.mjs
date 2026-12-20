// TEST ONLY. Distinct independently prescribed profile inventory/commands; no production authority.
import {healthProofKey,healthCaptureDigest} from '../../apps/api/src/core/health-shared-admission.ts';
import {createDualHealthSelection} from './health-dual-selection.mjs';
const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),v=>v.toString(16).padStart(2,'0')).join('');
export async function createSyntheticDualHealthFixture(db,{owner,recipient,issuer,subject,profile,today,run,settings,iso}){
 const second='synthetic-profile-b',expires=Date.now()+1800000,policyId='fixture-health-dual-policy';
 const profiles=Object.freeze([{profileId:profile,label:'Synthetic profile A'},{profileId:second,label:'Synthetic profile B'}].map(Object.freeze));
 await run('INSERT INTO fixture_health_profile VALUES(?,?,?,?)',owner,second,1,0);
 await run('INSERT INTO health_settings VALUES(?,?,?)',owner,second,JSON.stringify(settings));
 await run('INSERT INTO health_observation VALUES(?,?,?,?,?,?,?,?,?)',owner,second,today,'waterMl',750,1,'manual',iso,iso);
 for(const [id,enabled] of [[profile,1],[second,0]]){
  await run('INSERT INTO tx_retention VALUES(?,?,?,?,?)',JSON.stringify([owner,'health',id,today,'weightG']),owner,recipient,1,1);
  await run('INSERT INTO health_write_scope VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',owner,recipient,id,today,'weightG',1,1,1,1,policyId,enabled,expires);
 }
 const provider=createDualHealthSelection(db,{owner,recipient,issuer,subject,profiles,expires});
 const commands=new Map();
 for(const [id,key,value] of [[profile,'health-dual-a',81000],[second,'health-dual-b',67000]]){
  commands.set(key,Object.freeze({profileId:id,day:today,metric:'weightG',expected:null,key,digest:await digest([today,'weightG',value,null])}));
 }
 const witnesses=new Map();let session=null;
 const valid=p=>p.kind==='owner'&&p.ownerId===owner&&p.issuer===issuer&&p.subject===subject&&p.revoked===false&&p.expiresAtMs>Date.now()&&typeof p.csrf==='string'&&/^[a-f0-9]{64}$/.test(p.csrf);
 async function sync(p){
  if(!valid(p)||session!==null&&session!==p.sessionId)return false;
  if(session===null){if(!await provider.sync(p))return false;session=p.sessionId;}
  return true;
 }
 async function grant(p,id){
  if(!valid(p)||p.sessionId!==session)return null;const s=await provider.read(p);
  return s&&s.profileId===id?{ownerId:owner,profileId:id,sessionId:p.sessionId,authorityVersion:s.revision,expiresAtMs:Math.min(expires,p.expiresAtMs),today,readAllowed:true,writeAllowed:true}:null;
 }
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const proof={async prove(b,g,q,signal){
  const start=Date.now(),a=commands.get(q.attempt.key);
  if(signal.aborted||!a||!same(a,q.attempt)||!valid(b.principal)||b.principal.sessionId!==session||b.recipientScope!==recipient||b.authorityEpoch!==1||b.recoveryEpoch!==1||b.configRevision!==1||!same(g,await grant(b.principal,g.profileId))||q.bindingKey!==healthProofKey(b,g,a,q.phase,q.captureDigest)||start>=g.expiresAtMs||signal.aborted)return null;
  const result=Object.freeze({bindingKey:q.bindingKey,policyId,observedAtMs:start,expiresAtMs:g.expiresAtMs});
  if(q.phase==='reserve'){
   if(q.captureDigest!==null||witnesses.has(a.key))return null;
   witnesses.set(a.key,await healthCaptureDigest(q.bindingKey,result));return result;
  }
  if(witnesses.get(a.key)!==q.captureDigest||!['execute','receipt'].includes(q.phase))return null;
  return result;
 }};
 return Object.freeze({sync,grant,selection:provider.selection,selectedProfile:async b=>(await provider.read(b.principal))?.profileId??null,port:Object.freeze({db,proof})});
}
