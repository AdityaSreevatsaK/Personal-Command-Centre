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

// Separate guarded empty-Gateway onboarding on the already initialised shared
// authority. Does not reinitialise or require emptiness of existing tasks/news.
export function ownerPrimaryGatewayOnboarding(raw){
 ownerPrimaryOnboarding(raw); // reuse exact local canonical config validation
 const c=JSON.parse(raw),o=lit(c.ownerId),r=lit(c.recipient),subject=lit(c.subject),a=c.authorityEpoch,e=c.recoveryEpoch,v=c.configRevision;
 const source="json_array("+o+",'gateway-directory','directory')";
 const payload="json_object('kind','gateway-directory','targetId','directory','revision',1,'directoryDigest','4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945','favourites',json('[]'),'recent',json('[]'))";
 const authority="EXISTS(SELECT 1 FROM tx_authority WHERE owner="+o+" AND recipient="+r+" AND authority_epoch="+a+" AND recovery_epoch="+e+" AND config_revision="+v+" AND session IS NULL AND authority IS NULL AND enabled=1 AND reconciled=1)";
 const current="EXISTS(SELECT 1 FROM app_owner_scope s JOIN auth_owner_authority a ON a.owner=s.owner AND a.epoch=s.authority_epoch WHERE s.owner="+o+" AND s.recipient="+r+" AND s.authority_epoch="+a+" AND s.recovery_epoch="+e+" AND s.config_revision="+v+" AND s.enabled=1 AND s.reconciled=1 AND a.issuer='https://huggingface.co' AND a.subject="+subject+" AND a.active=1 AND a.reconciled=1)";
 const related="CASE WHEN json_valid(source_key) THEN json_extract(source_key,'$[1]') IN('gateway-directory','gateway-category','gateway-link','gateway-shortcuts') ELSE 0 END";
 const empty="NOT EXISTS(SELECT 1 FROM gateway_directory_rows WHERE owner_id="+o+") AND NOT EXISTS(SELECT 1 FROM tx_source WHERE owner="+o+" AND kind IN('gateway-directory','gateway-shortcuts')) AND NOT EXISTS(SELECT 1 FROM tx_retention WHERE owner="+o+" AND "+related+") AND NOT EXISTS(SELECT 1 FROM tx_attempt WHERE owner="+o+" AND (state='open' OR kind IN('gateway-directory','gateway-shortcuts'))) AND NOT EXISTS(SELECT 1 FROM tx_batch_guard)";
 const verify=authority+" AND "+current+" AND EXISTS(SELECT 1 FROM tx_source WHERE source_key="+source+" AND owner="+o+" AND kind='gateway-directory' AND id='directory' AND revision=1 AND generation IS NULL AND payload="+payload+") AND EXISTS(SELECT 1 FROM tx_retention WHERE source_key="+source+" AND owner="+o+" AND recipient="+r+" AND recovery_epoch="+e+" AND allowed=1) AND NOT EXISTS(SELECT 1 FROM gateway_directory_rows WHERE owner_id="+o+") AND (SELECT COUNT(*) FROM tx_retention WHERE owner="+o+" AND "+related+")=1";
 return Object.freeze({
  // Must execute as one reviewed atomic D1 operation, not separate statements.
  initialiseGateway:"INSERT INTO tx_batch_guard(id,ok) SELECT 1,CASE WHEN "+authority+" AND "+current+" AND "+empty+" THEN 1 ELSE 0 END;\nINSERT INTO tx_source(source_key,owner,kind,id,revision,generation,payload) VALUES("+source+","+o+",'gateway-directory','directory',1,NULL,"+payload+");\nINSERT INTO tx_retention(source_key,owner,recipient,recovery_epoch,allowed) VALUES("+source+","+o+","+r+","+e+",1);\nINSERT INTO tx_batch_guard(id,ok) SELECT 2,CASE WHEN "+verify+" THEN 1 ELSE 0 END;\nDELETE FROM tx_batch_guard WHERE id IN(1,2);\n",
  verifyGateway:"SELECT CASE WHEN "+verify+" AND NOT EXISTS(SELECT 1 FROM tx_batch_guard) THEN 1 ELSE 0 END AS exact_gateway_initial_state;\n",
  // The owner sets this only after review of the exact existing production binding.
  policy:JSON.stringify({mode:'owner-primary-gateway-v1',origin:c.origin,ownerId:c.ownerId,recipient:c.recipient,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,importEnabled:false})
 });
}
