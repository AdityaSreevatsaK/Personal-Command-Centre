// Offline, reviewed operator SQL generator. No remote execution or secret output.
 // Use only after explicit approval of the ordinary primary-authoritative mode,
 // verified backup/recovery, exact pending migrations and existing Pages target.
const fields=['mode','origin','ownerId','subject','recipient','authorityEpoch','recoveryEpoch','configRevision'];
const opaque=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>0;
const lit=x=>`CAST(X'${Buffer.from(x,'utf8').toString('hex')}' AS TEXT)`;
const tables=['tx_authority','tx_source','tx_retention','tx_attempt','tx_receipt','tx_event','tx_outbox','tx_occurrence','tx_batch_guard','pcc_automation_job','pcc_automation_run','gateway_directory_rows','intelligence_v2_snapshot'];
export function ownerPrimaryOnboarding(raw){
 if(typeof raw!=='string'||raw.length>4096)throw Error('invalid existing owner config');
 const c=JSON.parse(raw);
 if(!c||Array.isArray(c)||Object.keys(c).length!==fields.length||!fields.every(k=>Object.hasOwn(c,k))||JSON.stringify(Object.fromEntries(fields.map(k=>[k,c[k]])))!==raw||c.mode!=='owner-read-only'||!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.pages\.dev$/.test(c.origin)||!opaque(c.ownerId)||!opaque(c.recipient)||typeof c.subject!=='string'||c.subject.length<1||c.subject.length>512||/[\x00-\x20\x7f-\x9f]/.test(c.subject)||Buffer.from(c.subject,'utf8').toString('utf8')!==c.subject||![c.authorityEpoch,c.recoveryEpoch,c.configRevision].every(integer))throw Error('invalid existing owner config');
 const owner=lit(c.ownerId),recipient=lit(c.recipient),subject=lit(c.subject),a=c.authorityEpoch,r=c.recoveryEpoch,v=c.configRevision;
 const current=`s.owner=${owner} AND s.recipient=${recipient} AND s.authority_epoch=${a} AND s.recovery_epoch=${r} AND s.config_revision=${v} AND s.enabled=1 AND s.reconciled=1 AND a.issuer='https://huggingface.co' AND a.subject=${subject} AND a.active=1 AND a.reconciled=1`;
 const join='app_owner_scope s JOIN auth_owner_authority a ON a.owner=s.owner AND a.epoch=s.authority_epoch';
 const exact=`owner=${owner} AND recipient=${recipient} AND authority_epoch=${a} AND recovery_epoch=${r} AND config_revision=${v} AND session IS NULL AND authority IS NULL`;
 const empty=tables.map(t=>'NOT EXISTS(SELECT 1 FROM '+t+')').join(' AND ');
 const otherEmpty=tables.filter(t=>t!=='tx_authority').map(t=>'NOT EXISTS(SELECT 1 FROM '+t+')').join(' AND ');
 return Object.freeze({
  initialise:`INSERT INTO tx_authority(owner,recipient,session,authority,authority_epoch,recovery_epoch,config_revision,mutation_epoch,enabled,reconciled) SELECT s.owner,s.recipient,NULL,NULL,s.authority_epoch,s.recovery_epoch,s.config_revision,0,1,1 FROM ${join} WHERE ${current} AND (SELECT COUNT(*) FROM auth_owner_authority)=1 AND (SELECT COUNT(*) FROM app_owner_scope)=1 AND ${empty};\n`,
  verifyInitial:`SELECT CASE WHEN (SELECT COUNT(*) FROM tx_authority)=1 AND EXISTS(SELECT 1 FROM tx_authority WHERE ${exact} AND mutation_epoch=0 AND enabled=1 AND reconciled=1) AND EXISTS(SELECT 1 FROM ${join} WHERE ${current}) AND ${otherEmpty} THEN 1 ELSE 0 END AS exact_domain_initial_state;\n`,
  disable:`UPDATE tx_authority SET enabled=0,reconciled=0 WHERE ${exact};\n`,
  verifyDisabled:`SELECT CASE WHEN (SELECT COUNT(*) FROM tx_authority)=1 AND EXISTS(SELECT 1 FROM tx_authority WHERE ${exact} AND enabled=0 AND reconciled=0) THEN 1 ELSE 0 END AS exact_domain_disabled;\n`
 });
}
