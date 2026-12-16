// Explicit TEST-ONLY synthetic authority for the actual assembled HTTPS Worker.
// Never use the legacy raw synthetic session mirror or declared journey in production.
const TTL=28800000;
const sequence=Object.freeze([
 {kind:'task',id:'journey-task',method:'POST',revision:1},
 {kind:'task',id:'journey-task',method:'PATCH',revision:2},
 {kind:'goal',id:'journey-goal',method:'POST',revision:1},
 {kind:'goal',id:'journey-goal',method:'PATCH',revision:2},
 {kind:'task',id:'journey-task',method:'PATCH',revision:3},
 {kind:'goal',id:'journey-goal',method:'PATCH',revision:3}
].map(Object.freeze));
export async function createSyntheticWriteFixture(db,{owner,recipient,issuer,subject,sourceInventory,run}){
 const keyFor=(kind,id)=>JSON.stringify([owner,kind,id]),inventory=new Map(sourceInventory.map(x=>[x.target.sourceKey,x]));
 for(const [kind,id] of [['task','journey-task'],['goal','journey-goal']])await run('INSERT INTO tx_retention VALUES(?,?,?,?,?)',keyFor(kind,id),owner,recipient,1,1);
 const authority={ownerId:owner,issuer,subject,authorityEpoch:1,active:true};
 const authorityBytes=JSON.stringify(authority);let boundSession=null,step=0,inflight=false;
 const valid=p=>p.kind==='owner'&&p.ownerId===owner&&p.issuer===issuer&&p.subject===subject&&p.revoked===false&&Number.isSafeInteger(p.expiresAtMs)&&p.expiresAtMs>Date.now()&&typeof p.csrf==='string'&&/^[a-f0-9]{64}$/.test(p.csrf);
 async function sync(p){
  if(!valid(p))return false;
  // Only the already verified, synthetic canonical session is mirrored for the
  // existing legacy executor. Canonical auth is also rechecked atomically.
  if(boundSession!==null)return boundSession===p.sessionId;
  const session={...authority,sessionId:p.sessionId,csrf:p.csrf,issuedAtMs:p.expiresAtMs-TTL,expiresAtMs:p.expiresAtMs,revoked:false};
  const bytes=JSON.stringify(session);
  const q=await db.prepare("INSERT INTO tx_authority(owner,recipient,session,authority,authority_epoch,recovery_epoch,config_revision,mutation_epoch,enabled,reconciled) SELECT ?,?,?,?,1,1,1,0,1,1 WHERE EXISTS(SELECT 1 FROM auth_session WHERE owner=? AND session_id=? AND issuer=? AND subject=? AND epoch=1 AND expires_at=? AND revoked=0) ON CONFLICT DO NOTHING").bind(owner,recipient,bytes,authorityBytes,owner,p.sessionId,issuer,subject,p.expiresAtMs).run();
  if(q.success!==true)return false;
  const row=await db.prepare('SELECT session,authority FROM tx_authority WHERE owner=? AND recipient=?').bind(owner,recipient).first();
  if(!row||row.session!==bytes||row.authority!==authorityBytes)return false;
  boundSession=p.sessionId;return true;
 }
 const current=b=>valid(b.principal)&&b.principal.sessionId===boundSession&&b.recipientScope===recipient&&b.authorityEpoch===1&&b.recoveryEpoch===1&&b.configRevision===1&&b.scopeExpiresAtMs>b.requestNowMs;
 const port=Object.freeze({db,policy:Object.freeze({maxAttempts:3,maxContinuations:3,leaseMs:1000,maxBackoffMs:60000}),
  async available(b){return current(b)&&!inflight&&step<sequence.length;},
  async authorize(b,target,now){
   const x=sequence[step];if(!current(b)||inflight||!x||target.kind!==x.kind||target.method!==x.method||target.id!==(x.method==='POST'?null:x.id)||now>=b.scopeExpiresAtMs)return null;
   inflight=true;return {owner,recipient,sessionId:b.principal.sessionId,authorityEpoch:1,recoveryEpoch:1,configRevision:1,kind:x.kind,method:x.method,id:x.id,proofId:'fixture-step-'+step,deadlineMs:Math.min(b.scopeExpiresAtMs,now+15000)};
  }
 });
 // A predeclared independent inventory advances only on the exact positive
 // receipt of its prescribed synthetic step; never derive it from DB rows.
 async function observe(request,response){
  if(!inflight||!['POST','PATCH'].includes(request.method))return response;
  const x=sequence[step],expected=x&&'/api/v1/'+(x.kind==='task'?'tasks':'goals')+(x.method==='POST'?'':'/'+x.id);
  if(!x||request.method!==x.method||new URL(request.url).pathname!==expected||response.status!==(x.method==='POST'?201:200))return response;
  const body=await response.clone().json();
  if(body?.ok!==true||body.data?.kind!==x.kind||body.data?.id!==x.id||body.data?.revision!==x.revision)return response;
  const sk=keyFor(x.kind,x.id);inventory.set(sk,Object.freeze({kind:x.kind,target:Object.freeze({sourceKey:sk,recordKey:sk,sortKey:x.id,revision:x.revision})}));
  step++;inflight=false;return response;
 }
 return Object.freeze({port,sync,observe,inventory:()=>Object.freeze([...inventory.values()])});
}
