// Synthetic fixture only, prescribed independent shortcut inventory and command sequence.
import {bindingKey} from '../../apps/api/src/modules/gateway/shortcut-preferences.ts';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),v=>v.toString(16).padStart(2,'0')).join('');
export async function createSyntheticGatewayFixture(db,{owner,recipient,issuer,subject,run}){
 const source=JSON.stringify([owner,'gateway-shortcuts','preferences']),view='synthetic-view',policyId='fixture-shortcut-policy',link={id:'synthetic-link',revision:1};
 const directory=[{id:'synthetic-category',kind:'category',revision:1,categoryId:null,approved:1},{id:link.id,kind:'link',revision:1,categoryId:'synthetic-category',approved:1}];
 const row=(revision,favourites)=>({revision,favourites:JSON.stringify(favourites),recent:'[]'});
 const sequence=[{key:'gateway-pin',before:row(1,[]),after:row(2,[link])},{key:'gateway-held',before:row(2,[link]),after:row(3,[])},{key:'gateway-final',before:row(3,[]),after:row(4,[link])}];
 await run('INSERT INTO gateway_shortcut_preferences VALUES(?,?,?,?)',owner,1,'[]','[]');
 await run('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)',source,owner,'gateway-shortcuts','preferences',1,null,JSON.stringify({kind:'gateway-shortcuts',targetId:'preferences',revision:1}));
 await run('INSERT INTO tx_retention VALUES(?,?,?,?,?)',source,owner,recipient,1,1);
 let independent=row(1,[]),boundSession=null,lost=false;
 const captures=new Map(),executed=new Set(),authority={ownerId:owner,issuer,subject,authorityEpoch:1,active:true};
 const valid=p=>p.kind==='owner'&&p.ownerId===owner&&p.issuer===issuer&&p.subject===subject&&p.revoked===false&&p.expiresAtMs>Date.now()&&typeof p.csrf==='string'&&/^[a-f0-9]{64}$/.test(p.csrf);
 async function sync(p){
  if(!valid(p))return false;
  if(boundSession===null){
   const session=JSON.stringify({ownerId:owner,sessionId:p.sessionId,issuer,subject,authorityEpoch:1,issuedAtMs:p.expiresAtMs-28800000,expiresAtMs:p.expiresAtMs,revoked:false,csrf:p.csrf});
   const result=await db.prepare('INSERT INTO tx_authority(owner,recipient,session,authority,authority_epoch,recovery_epoch,config_revision,mutation_epoch,enabled,reconciled) SELECT ?,?,?,?,1,1,1,0,1,1 WHERE EXISTS(SELECT 1 FROM auth_session WHERE owner=? AND session_id=? AND issuer=? AND subject=? AND epoch=1 AND expires_at=? AND revoked=0) ON CONFLICT DO NOTHING').bind(owner,recipient,session,JSON.stringify(authority),owner,p.sessionId,issuer,subject,p.expiresAtMs).run();
   if(result.success!==true)return false;
   const read=await db.prepare('SELECT session,authority FROM tx_authority WHERE owner=? AND recipient=?').bind(owner,recipient).first();if(!read||read.session!==session||read.authority!==JSON.stringify(authority))return false;
   boundSession=p.sessionId;
  }
  return boundSession===p.sessionId;
 }
 const bound=c=>valid(c.principal)&&c.principal.sessionId===boundSession&&c.recipientScope===recipient&&c.authorityEpoch===1&&c.recoveryEpoch===1&&c.configRevision===1;
 const proof={currentView:async(c,s)=>bound(c)&&!s.aborted?view:null,async prove(c,q,signal){
  const p=c.principal,now=Date.now(),expiresAtMs=Math.min(c.scopeExpiresAtMs,now+40000);
  if(signal.aborted||!bound(c)||q.viewKey!==view||q.sourceKey!==source||!eq(q.directory,directory)||now>=expiresAtMs)return null;
  const b={ownerId:owner,sessionId:p.sessionId,issuer,subject,sessionExpiresAtMs:p.expiresAtMs,recipientScope:recipient,authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:c.requestNowMs,expiresAtMs:c.scopeExpiresAtMs};
  const {bindingDigest,...fields}=q;
  if(bindingDigest!==await hash(['pcc-shortcut-proof-v1',bindingKey(b),b.requestNowMs,fields]))return null;
  const answer=()=>({bindingDigest,policyId,observedAtMs:Date.now(),expiresAtMs});
  if(q.phase==='read')return q.attempt===null&&eq(q.before,independent)&&eq(q.after,independent)?answer():null;
  const a=sequence.find(x=>x.key===q.attempt?.key);
  if(!a||q.attempt.expected!==a.before.revision||q.attempt.revision!==a.after.revision||q.attempt.digest!==await hash(['gateway-shortcuts-v1',bindingKey(b),source,a.key,a.before.revision,{kind:'toggle-favourite',link}]))return null;
  if(q.phase==='reserve'){
   if(q.attempt.capture!==null||captures.has(a.key)||!eq(q.before,independent)||!eq(q.before,a.before)||!eq(q.after,a.after))return null;
   captures.set(a.key,await hash(['pcc-shortcuts-capture-v1',bindingDigest,policyId,expiresAtMs]));return answer();
  }
  if(q.attempt.capture!==captures.get(a.key))return null;
  if(q.phase==='execute'){
   if(executed.has(a.key)||!eq(q.before,independent)||!eq(q.before,a.before)||!eq(q.after,a.after))return null;
   executed.add(a.key);return answer();
  }
  if(q.phase==='receipt'){
   if(!executed.has(a.key)||!eq(q.before,a.after)||!eq(q.after,a.after)||!eq(independent,a.before)&&!eq(independent,a.after))return null;
   independent=a.after;
   if(a.key==='gateway-held'&&!lost){lost=true;return null;}
   return answer();
  }
  return null;
 }};
 return {port:{db,proof},sync};
}
