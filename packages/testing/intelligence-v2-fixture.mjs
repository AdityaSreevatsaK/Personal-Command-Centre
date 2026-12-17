// TEST ONLY: recorded publicly available metadata, not live ingestion or rights authority.
import recorded from './fixtures/intelligence-public-recorded.json';
import {importRecordedPublic} from '../../apps/api/src/modules/intelligence/upstream/public-feeds.ts';
const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),v=>v.toString(16).padStart(2,'0')).join('');
export async function createSyntheticV2Fixture(db,{owner,recipient,run,scenario}){
 const now=Date.now(),validUntil=new Date(now+3600000).toISOString(),news=[];
 if(Date.parse(recorded.observedAt)>now)throw Error('recorded fixture future');
 for(const [source,rows] of Object.entries(recorded.news)){
  const policy={source,revision:5,validUntil,display:true,store:true,firstPartyMetadataOnly:true,allowFetch:false,allowAI:false};
  const batch=importRecordedPublic(source,rows,policy,recorded.observedAt,new Date(now).toISOString());
  if(!batch)throw Error('invalid recorded fixture');
  const bytes=JSON.stringify(batch),digest=await sha(bytes);
  news.push(Object.freeze({source,digest,policy:Object.freeze(policy),acquisition:'recorded_public'}));
  await run('INSERT INTO intelligence_v2_snapshot VALUES(?,?,?,?,?,?,?,?,?)',owner,recipient,1,source,digest,5,1,1,bytes);
 }
 const calendarBytes=JSON.stringify({observedAt:recorded.observedAt,rows:recorded.festivals}),calendarDigest=await sha(calendarBytes);
 const calendar=Object.freeze({digest:calendarDigest,revision:1,validUntil,display:true,store:true});
 await run('INSERT INTO intelligence_v2_snapshot VALUES(?,?,?,?,?,?,?,?,?)',owner,recipient,1,'calendar',calendarDigest,1,1,1,calendarBytes);
 if(scenario==='intelligence-v2-mismatch')await run('UPDATE intelligence_v2_snapshot SET state_revision=2 WHERE owner=? AND recipient=? AND key=?',owner,recipient,'pib');
 // Independently declared expected inventory from the recorded fixture, not SQL rows.
 return Object.freeze({db,readAuthority:async(b,signal)=>{
  if(signal.aborted||b.principal.ownerId!==owner||b.recipientScope!==recipient||b.authorityEpoch!==1||b.recoveryEpoch!==1||b.configRevision!==1||Date.now()>=now+3600000)return null;
  return {ownerScope:owner,recipientScope:recipient,authorityEpoch:1,recoveryEpoch:1,configRevision:1,purgeEpoch:1,stateRevision:1,authorityExpiresAtMs:Math.min(b.scopeExpiresAtMs,now+3600000),retainFromLocalDate:'2026-12-15',purgedThroughLocalDate:null,reconciled:true,revoked:false,runFailed:false,news,calendar};
 }});
}
