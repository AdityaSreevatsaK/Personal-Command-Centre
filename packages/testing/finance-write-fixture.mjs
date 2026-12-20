// Test-only independent witness over a prescribed synthetic command sequence.
// Never imported by the hosted entry; no real account, data or default authority.
import {financeProofKey} from '../../apps/api/src/core/finance-shared-admission.ts';
import {emptySource} from '../../apps/api/src/modules/finance/storage.ts';
import {initial,encode,plan,canonicalCommand,digest} from '../../apps/api/src/modules/finance/durable.ts';
import {hashText,sameReceipt} from '../../apps/api/src/modules/finance/authority.ts';
import {draft} from '../../apps/api/src/modules/finance/commitments.ts';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function createSyntheticFinanceFixture(db,{owner,recipient,issuer,subject,run}){
 const policyId='fixture-finance-policy',sourceKey=JSON.stringify([owner,'finance','ledger']);
 await run('CREATE TABLE IF NOT EXISTS finance_source(owner TEXT PRIMARY KEY,revision INTEGER NOT NULL CHECK(revision>=0),payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=262144))');
 await run('INSERT INTO finance_source VALUES(?,0,?)',owner,emptySource());
 await run('INSERT INTO tx_retention VALUES(?,?,?,?,?)',sourceKey,owner,recipient,1,1);
 const entry=draft({kind:'bill',label:'Synthetic utility',currency:'INR',amount:'100.25',due:'2026-12-31',frequency:'once',external_id:''});
 const changed=draft({kind:'bill',label:'Synthetic utility revised',currency:'INR',amount:'99.50',due:'2026-12-31',frequency:'once',external_id:''});
 const final=draft({kind:'bill',label:'Synthetic utility final',currency:'INR',amount:'98.50',due:'2026-12-31',frequency:'once',external_id:''});
 const sequence=[['finance-create',{expected:0,action:{kind:'add',entry}}],['finance-lost',{expected:1,action:{kind:'edit',id:'c1',revision:1,entry:changed}}],['finance-final',{expected:2,action:{kind:'edit',id:'c1',revision:2,entry:final}}]];
 const approved=new Map();let model=initial();
 for(const [key,raw] of sequence){
  const command=canonicalCommand(raw),ref={key,digest:await digest(command),expected:command.expected};
  const p=await plan(model,command);
  approved.set(key,{command,ref,source:{revision:model.ledger.revision,digest:await hashText(encode(model))},next:{revision:p.next.ledger.revision,digest:await hashText(encode(p.next))},receipt:p.receipt,model:p.next});model=p.next;
 }
 let independent=initial(),boundSession=null,lost=false;
 const captures=new Map(),executed=new Set();
 const authority={ownerId:owner,issuer,subject,authorityEpoch:1,active:true};
 const valid=p=>p.kind==='owner'&&p.ownerId===owner&&p.issuer===issuer&&p.subject===subject&&p.revoked===false&&p.expiresAtMs>Date.now()&&typeof p.csrf==='string'&&/^[a-f0-9]{64}$/.test(p.csrf);
 async function sync(p){
  if(!valid(p))return false;
  if(boundSession===null){
   const session=JSON.stringify({ownerId:owner,sessionId:p.sessionId,issuer,subject,authorityEpoch:1,issuedAtMs:p.expiresAtMs-28800000,expiresAtMs:p.expiresAtMs,revoked:false,csrf:p.csrf});
   const result=await db.prepare('INSERT INTO tx_authority(owner,recipient,session,authority,authority_epoch,recovery_epoch,config_revision,mutation_epoch,enabled,reconciled) SELECT ?,?,?,?,1,1,1,0,1,1 WHERE EXISTS(SELECT 1 FROM auth_session WHERE owner=? AND session_id=? AND issuer=? AND subject=? AND epoch=1 AND expires_at=? AND revoked=0) ON CONFLICT DO NOTHING').bind(owner,recipient,session,JSON.stringify(authority),owner,p.sessionId,issuer,subject,p.expiresAtMs).run();
   if(result.success!==true)return false;
   const row=await db.prepare('SELECT session,authority FROM tx_authority WHERE owner=? AND recipient=?').bind(owner,recipient).first();
   if(!row||row.session!==session||row.authority!==JSON.stringify(authority))return false;
   boundSession=p.sessionId;
  }
  return boundSession===p.sessionId;
 }
 const proof={async prove(c,q,signal){
  const now=Date.now(),expiresAtMs=Math.min(c.scopeExpiresAtMs,c.requestNowMs+10000),p=c.principal,t=q.target;
  if(signal.aborted||!valid(p)||p.sessionId!==boundSession||c.recipientScope!==recipient||c.authorityEpoch!==1||c.recoveryEpoch!==1||c.configRevision!==1||q.bindingKey!==financeProofKey(c)||now>=expiresAtMs||q.original!==null)return null;
  const answer=()=>({queryKey:JSON.stringify(q),policyId,observedAtMs:Date.now(),expiresAtMs});
  if(q.phase==='scope'&&t?.kind==='scope')return answer();
  if(q.phase==='source'&&t?.kind==='source')return eq(t.source,{revision:independent.ledger.revision,digest:await hashText(encode(independent))})?answer():null;
  if(t?.kind==='execute'){
   const a=approved.get(t.command.key);
   if(!a||!eq(t.command,a.ref)||!eq(t.source,a.source)||!eq(t.next,a.next)||!sameReceipt(t.receipt,a.receipt)||t.rollback!==null||q.action!==a.command.action.kind||independent.ledger.revision!==a.ref.expected)return null;
   if(q.phase==='plan'&&q.captureDigest===null)return answer();
   if(q.phase==='reserve'&&q.captureDigest===null&&!captures.has(a.ref.key)){
    const v=answer();captures.set(a.ref.key,await hashText(JSON.stringify(['pcc-finance-capture-v1',v.queryKey,policyId,expiresAtMs])));return v;
   }
   if(q.phase==='execute'&&q.captureDigest===captures.get(a.ref.key)&&!executed.has(a.ref.key)){executed.add(a.ref.key);return answer();}
   return null;
  }
  if(q.phase==='receipt'&&t?.kind==='terminal'){
   const a=approved.get(t.command.key);
   if(!a||!executed.has(a.ref.key)||!eq(t.command,a.ref)||!sameReceipt(t.receipt,a.receipt)||q.action!==a.command.action.kind||q.captureDigest!==captures.get(a.ref.key))return null;
   // Advance only to the separately derived expected postimage. The actual
   // core still has to prove the committed primary receipt, event and epoch.
   if(independent.ledger.revision===a.ref.expected)independent=a.model;
   if(independent.ledger.revision!==a.receipt.revision)return null;
   if(a.ref.key==='finance-lost'&&!lost){lost=true;return null;}
   return answer();
  }
  return null;
 }};
 return {port:{db,proof},sync};
}
