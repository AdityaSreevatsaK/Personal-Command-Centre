// Test-only controlled independent grant/receipt model with synthetic primary
// commit readback. Not production allocator, retained proof or device custody.
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),v=>v.toString(16).padStart(2,'0')).join('');
export async function createSyntheticNotesFixture(db,{owner,recipient,issuer,subject,run}){
 const id='synthetic-note',keyRef='synthetic-key',source=JSON.stringify([owner,'note',id]),policyId='fixture-note-policy';
 await run('INSERT INTO tx_retention VALUES(?,?,?,?,?)',source,owner,recipient,1,1);
 const plan=new Map([['notes-create',{expected:null,operation:'POST:note:collection'}],['notes-edit',{expected:1,operation:'PATCH:note:'+id}],['notes-delete',{expected:2,operation:'DELETE:note:'+id}]]);
 const witnessed=new Map(),executed=new Set();
 let expected=null,grant=null,boundSession=null,lost=false;
 const authority={ownerId:owner,issuer,subject,authorityEpoch:1,active:true};
 const valid=p=>p.kind==='owner'&&p.ownerId===owner&&p.issuer===issuer&&p.subject===subject&&p.revoked===false&&p.expiresAtMs>Date.now()&&typeof p.csrf==='string'&&/^[a-f0-9]{64}$/.test(p.csrf);
 async function sync(p){
  if(!valid(p))return false;
  if(boundSession===null){
   const session=JSON.stringify({ownerId:owner,sessionId:p.sessionId,issuer,subject,authorityEpoch:1,issuedAtMs:p.expiresAtMs-28800000,expiresAtMs:p.expiresAtMs,revoked:false,csrf:p.csrf});
   const result=await db.prepare('INSERT INTO tx_authority(owner,recipient,session,authority,authority_epoch,recovery_epoch,config_revision,mutation_epoch,enabled,reconciled) SELECT ?,?,?,?,1,1,1,0,1,1 WHERE EXISTS(SELECT 1 FROM auth_session WHERE owner=? AND session_id=? AND issuer=? AND subject=? AND epoch=1 AND expires_at=? AND revoked=0) ON CONFLICT DO NOTHING').bind(owner,recipient,session,JSON.stringify(authority),owner,p.sessionId,issuer,subject,p.expiresAtMs).run();
   if(result.success!==true)return false;const read=await db.prepare('SELECT session,authority FROM tx_authority WHERE owner=? AND recipient=?').bind(owner,recipient).first();
   if(!read||read.session!==session||read.authority!==JSON.stringify(authority))return false;boundSession=p.sessionId;
  }
  return boundSession===p.sessionId;
 }
 const bound=b=>b.owner===owner&&b.recipient===recipient&&b.sessionId===boundSession&&b.issuer===issuer&&b.subject===subject&&b.authorityEpoch===1&&b.recoveryEpoch===1&&b.configRevision===1&&b.scopeExpiresAtMs>Date.now();
 const hash64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 const grantValid=b=>bound(b)&&grant&&Date.now()<grant.expiresAtMs;
 // Closed, bounded synthetic deletion proof milestones. No query, key, digest,
 // identity, exception or payload is recorded.
 const deleteStages={reserve:'none',execute:'none',receipt:'none',pending:'none'};
 const rawProof={
  current:async b=>bound(b),
  keyAllowed:(b,i,rev,k)=>bound(b)&&i===id&&Number.isSafeInteger(rev)&&rev>=1&&rev<=3&&k===keyRef,
  async allocate(b,q,signal){
   if(!bound(b)||signal.aborted||grant||expected||q.mutationEpoch!==0||Date.now()>=q.deadlineMs)return null;
   grant=Object.freeze({noteId:id,allocationId:'notes-create',deviceId:'synthetic-device',keyRef,expiresAtMs:Date.now()+60000});
   return grant;
  },
  async creationGrant(b,q,signal){
   if(!grantValid(b)||signal.aborted||q.noteId!==id||q.allocationId!=='notes-create'||q.keyRef!==keyRef||q.mutationEpoch!==0||Date.now()>=q.deadlineMs||(q.phase==='execute'?!hash64(q.capture):q.capture!==null))return null;
   return grant;
  },
  async expected(b,q,k){
   if(!bound(b))return null;
   const targets=expected&&!expected.deleted&&id>(q.after??'')?[{id,revision:expected.revision,digest:await digest(expected)}]:[];
   return {key:k,targets,validUntilMs:Math.min(b.scopeExpiresAtMs,Date.now()+5000)};
  },
  async prove(b,q,signal){
   if(!bound(b)||signal.aborted||Date.now()>=q.deadlineMs||q.attempt.id!==id||q.attempt.sourceKey!==source)return null;
   const a=q.attempt,p=plan.get(a.key);if(!p||p.expected!==a.expected||p.operation!==a.operation||!hash64(a.digest)||a.recordKey!==JSON.stringify([owner,recipient,a.operation,a.key]))return null;
   const k=JSON.stringify(['pcc-note-proof-v1',q.phase,b,a,q.originalCapture,q.priorDigest,q.currentDigest,q.effectDigest,q.eventEpoch,q.keyRefs,q.mutationEpoch,q.deadlineMs,q.creationGrant]);
   if(q.key!==k)return null;
   const answer=(epoch=q.eventEpoch)=>({key:k,policyId,observedAtMs:Date.now(),expiresAtMs:q.deadlineMs,eventEpoch:epoch});
   if(q.phase==='reserve'){
    if(witnessed.has(a.key)||a.expected!==(expected?.revision??null)||q.originalCapture!==null||q.priorDigest!==(expected?await digest(expected):null)||!hash64(q.currentDigest)||!hash64(q.effectDigest)||q.eventEpoch!==q.mutationEpoch+1||!eq(q.keyRefs,[expected?.sealed?.keyRef??null,a.operation.startsWith('DELETE:')?null:keyRef]))return null;
    if(a.expected===null&&(!grantValid(b)||!eq(q.creationGrant,grant)))return null;
    const capture=await digest(['pcc-note-capture-v1',k,policyId,q.deadlineMs]);witnessed.set(a.key,{reserve:q,capture,epoch:q.eventEpoch});return answer();
   }
   const w=witnessed.get(a.key);if(!w||!eq(w.reserve.attempt,a)||q.originalCapture!==w.capture)return null;
   if(q.phase==='execute'){
    if(executed.has(a.key)||!eq(q.creationGrant,w.reserve.creationGrant)||q.priorDigest!==w.reserve.priorDigest||q.currentDigest!==w.reserve.currentDigest||q.effectDigest!==w.reserve.effectDigest||q.eventEpoch!==w.epoch)return null;
    executed.add(a.key);return answer();
   }
   if(q.phase==='pending')return answer();
   if(q.phase==='receipt'){
    if(!executed.has(a.key)||(q.eventEpoch!==null&&q.eventEpoch!==w.epoch)||q.mutationEpoch<w.epoch)return null;
    // Actual native synthetic effect readback must equal the prior independently
    // captured postimage digest. It is not a production independent witness.
    const r=await db.prepare('SELECT id,revision,created_at AS createdAt,updated_at AS updatedAt,sealed,deleted FROM note_source WHERE owner=? AND id=?').bind(owner,id).first();
    if(!r||r.revision!==(a.expected??0)+1)return null;
    const next={id:r.id,revision:r.revision,createdAt:r.createdAt,updatedAt:r.updatedAt,sealed:r.sealed===null?null:JSON.parse(r.sealed),deleted:!!r.deleted};
    if(await digest(next)!==w.reserve.currentDigest||q.currentDigest!==w.reserve.currentDigest)return null;
    expected=next;
    if(a.key==='notes-edit'&&!lost){lost=true;return null;}
    return answer(w.epoch);
   }
   return null;
  }
 };
 const proof={...rawProof,async prove(b,q,signal){
  const tracked=q.attempt?.operation==='DELETE:note:'+id&&Object.hasOwn(deleteStages,q.phase);
  try{
   const result=await rawProof.prove(b,q,signal);
   if(tracked)deleteStages[q.phase]=result===null?'denied':'accepted';
   return result;
  }catch(e){if(tracked)deleteStages[q.phase]='error';throw e;}
 }};
 // Only this isolated fixture may attach diagnostic metadata. All values are
 // fixed enums or booleans; no change to the actual route decision or effect.
 async function observeDelete(request,response){
  const u=new URL(request.url);
  if(request.method!=='DELETE'||u.pathname!=='/api/v1/notes/'+id||u.search)return response;
  let durable='unknown',source='unknown',epoch='unknown';
  try{
   const r=await db.prepare("SELECT state,execution_used FROM tx_attempt WHERE owner=? AND recipient=? AND kind='note' AND idem_key='notes-delete' LIMIT 2").bind(owner,recipient).all();
   if(r.success&&Array.isArray(r.results)){
    if(r.results.length===0)durable='absent';
    else if(r.results.length===1){const a=r.results[0];durable=a.state==='open'&&a.execution_used===0?'unused-hold':a.state==='open'&&a.execution_used===1?'used-hold':a.state==='committed'&&a.execution_used===1?'committed':'other';}
    else durable='other';
   }
   const n=await db.prepare('SELECT revision,deleted FROM note_source WHERE owner=? AND id=?').bind(owner,id).first();
   source=!n?'absent':n.revision===2&&n.deleted===0?'revision2-live':n.revision===3&&n.deleted===1?'revision3-deleted':'other';
   const e=await db.prepare('SELECT mutation_epoch FROM tx_authority WHERE owner=? AND recipient=?').bind(owner,recipient).first();
   epoch=e?.mutation_epoch===2?'two':e?.mutation_epoch===3?'three':'other';
  }catch{/* Preserve original response and bounded unknown observation. */}
  const h=new Headers(response.headers);
  h.set('X-Fixture-Notes-Delete',JSON.stringify({
   body:request.body===null?'null':'present',
   expectedKey:request.headers.get('Idempotency-Key')==='notes-delete',
   expectedRevision:request.headers.get('If-Match')==='"2"',
   originMatches:request.headers.get('Origin')===u.origin,
   reserve:deleteStages.reserve,execute:deleteStages.execute,receipt:deleteStages.receipt,pending:deleteStages.pending,
   durable,source,epoch
  }));
  return new Response(response.body,{status:response.status,headers:h});
 }
 return {port:{db,proof},sync,observeDelete};
}
