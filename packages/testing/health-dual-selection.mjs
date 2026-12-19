// TEST ONLY. Independent synthetic allowlist plus same-D1 atomic read/write generation mirror.
export function createDualHealthSelection(db,{owner,recipient,issuer,subject,profiles,expires}){
 const approved=Object.freeze(profiles.map(p=>Object.freeze({...p}))),clock=Date.now;
 if(approved.length!==2||new Set(approved.map(p=>p.profileId)).size!==2)throw Error('fixture inventory');
 const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
 const valid=p=>p.kind==='owner'&&p.ownerId===owner&&p.issuer===issuer&&p.subject===subject&&p.revoked===false&&p.expiresAtMs>clock();
 const bound=b=>valid(b.principal)&&b.recipientScope===recipient&&b.authorityEpoch===1&&b.recoveryEpoch===1&&b.configRevision===1&&b.scopeExpiresAtMs>clock();
 const live=`EXISTS(SELECT 1 FROM auth_session s JOIN auth_owner_authority a ON a.owner=s.owner AND a.issuer=s.issuer AND a.subject=s.subject AND a.epoch=s.epoch JOIN app_owner_scope b ON b.owner=s.owner AND b.authority_epoch=s.epoch WHERE s.owner=? AND s.session_id=? AND s.issuer=? AND s.subject=? AND s.epoch=1 AND s.revoked=0 AND s.expires_at=? AND s.expires_at>${dbNow} AND a.active=1 AND a.reconciled=1 AND b.recipient=? AND b.recovery_epoch=1 AND b.config_revision=1 AND b.enabled=1 AND b.reconciled=1)`;
 const args=p=>[owner,p.sessionId,issuer,subject,p.expiresAtMs,recipient];
 async function read(p){
  if(!valid(p)||clock()>=expires)return null;
  const row=await db.prepare(`SELECT profile_id,revision FROM fixture_health_selection WHERE owner_id=? AND session_id=? AND expires_at=? AND expires_at>${dbNow} AND ${live}`).bind(owner,p.sessionId,expires,...args(p)).first();
  return row&&approved.some(x=>x.profileId===row.profile_id)&&Number.isSafeInteger(row.revision)&&row.revision>0?Object.freeze({profileId:row.profile_id,revision:row.revision,profiles:approved}):null;
 }
 async function sync(p){
  if(!valid(p)||clock()>=expires)return false;
  const q=await db.prepare(`INSERT INTO fixture_health_selection SELECT ?,?,?,1,? WHERE ${live} ON CONFLICT DO NOTHING`).bind(owner,p.sessionId,approved[0].profileId,expires,...args(p)).run();
  return q.success===true&&!!await read(p);
 }
 const list=async(b,signal)=>bound(b)&&!signal.aborted?await read(b.principal):null;
 async function select(b,expected,id,signal){
  if(!bound(b)||signal.aborted||!Number.isSafeInteger(expected)||expected<1||expected>=Number.MAX_SAFE_INTEGER-1||!approved.some(p=>p.profileId===id))return null;
  const prior=await list(b,signal);if(!prior||prior.revision!==expected||prior.profileId===id||signal.aborted)return null;
  const q=await db.prepare(`UPDATE fixture_health_selection SET profile_id=?,revision=revision+1 WHERE owner_id=? AND session_id=? AND profile_id=? AND revision=? AND expires_at=? AND expires_at>${dbNow} AND ${dbNow}<? AND ${live} RETURNING profile_id,revision`).bind(id,owner,b.principal.sessionId,prior.profileId,expected,expires,b.scopeExpiresAtMs,...args(b.principal)).all();
  // D1 metadata may count trigger effects; prove exactly the CAS row instead.
  // Synthetic fixture diagnostics are counts and booleans only.
  console.log(JSON.stringify({phase:'fixture-health-cas',success:q.success===true,changes:q.meta?.changes??null,returned:Array.isArray(q.results)?q.results.length:null,exact:q.results?.[0]?.profile_id===id&&q.results?.[0]?.revision===expected+1}));
  if(q.success!==true||!Array.isArray(q.results)||q.results.length!==1||q.results[0]?.profile_id!==id||q.results[0]?.revision!==expected+1||signal.aborted)return null;
  const result=await list(b,signal);return result?.profileId===id&&result.revision===expected+1?result:null;
 }
 return Object.freeze({sync,read,selection:Object.freeze({list,select})});
}
