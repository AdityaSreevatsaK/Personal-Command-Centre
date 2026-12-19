import {intelligenceV2HistoricalEventEvidence} from './briefing-v2-event-integrity';
// Fixed module-specific SQL for S01's shared owner-wide integrity predicate.
// Historical evidence is not an independent authority/receipt witness.
const AND=(p:readonly string[]):string=>p.length===0?'1':p.length===1?p[0]!:((n)=>`(${AND(p.slice(0,n))}) AND (${AND(p.slice(n))})`)(Math.floor(p.length/2));
const opaque=(x:string)=>AND([`typeof(${x})='text'`,`instr(${x},char(0))=0`,`length(CAST(${x} AS BLOB)) BETWEEN 1 AND 128`,`${x} NOT GLOB '*[^A-Za-z0-9_-]*'`]);
const hex=(x:string)=>AND([`typeof(${x})='text'`,`instr(${x},char(0))=0`,`length(CAST(${x} AS BLOB))=64`,`${x} NOT GLOB '*[^a-f0-9]*'`]);
const integer=(x:string,min=1,max=9007199254740991)=>AND([`typeof(${x})='integer'`,`${x} BETWEEN ${min} AND ${max}`]);
const known=(x:string)=>`${x} IN('pib','un-geneva','arxiv-ai','arxiv-se','nist-it')`;
function shape(prefix:''|'t.'):string{
 const f=(n:string)=>prefix+n;
 return `COALESCE((${AND([
 `${f('kind')}='intelligence-v2'`,`${f('operation')}='REFRESH:intelligence:v2'`,`${f('target_id')}='inventory'`,
 opaque(f('owner')),opaque(f('recipient')),opaque(f('idem_key')),hex(f('digest')),hex(f('capture_binding_digest')),
 integer(f('expected_revision'),1,9007199254740990),integer(f('authority_epoch')),integer(f('recovery_epoch')),
 `${f('receipt_key')}=json_array(${f('owner')},${f('recipient')},${f('operation')},${f('idem_key')})`,
 `${f('state')} IN('open','committed')`,`${f('execution_used')} IN(0,1)`,
 `(${f('state')}='open' OR ${f('execution_used')}=1)`,`${f('finality_id')} IS NULL`,`${f('finality_digest')} IS NULL`,
 `${f('scheduled_capture')} IS NULL`,`${f('scheduled_settlement')} IS NULL`
 ])}),0)=1`;
}
// S01 inserts this exact unaliased expression in the non-reminder DDL branch.
export const intelligenceV2AttemptDDL=shape('');
export const intelligenceV2AttemptShape=shape('t.');
// Historical evidence is consumed only as WHERE truth or COALESCE(...,0).
// Each conjunct must independently be TRUE; FALSE and NULL both deny.
const truth=(p:readonly string[]):string=>'(CASE '+p.map(x=>'WHEN ('+x+') IS NOT TRUE THEN 0').join(' ')+' ELSE 1 END)';
const sourceKey="json_array(t.owner,'intelligence-v2','inventory')";
const d=(k:string)=>`json_extract(v.payload,'$.data.${k}')`;
const jobId="json_extract(j.payload,'$.jobId')";
const data=`json_object('revision',${d('revision')},'source',${d('source')},'sourceRevision',${d('sourceRevision')},'digest',${d('digest')},'transitionDigest',${d('transitionDigest')},'jobKey',${d('jobKey')},'jobRevision',${d('jobRevision')},'fence',${d('fence')},'epoch',${d('epoch')},'completedMs',${d('completedMs')},'captureDigest',${d('captureDigest')},'runFailed',json(CASE WHEN ${d('runFailed')}=1 THEN 'true' ELSE 'false' END))`;
const job=truth([
 `j.record_key=${d('jobKey')}`,`j.source_key=${sourceKey}`,'j.owner=t.owner','j.recipient=t.recipient','j.occurrence_key IS NULL',
 `j.revision=${d('jobRevision')}`,`j.fence=${d('fence')}`,"j.state='completed'",'j.lease_until_ms IS NULL',`j.policy_revision=${d('sourceRevision')}`,
 `j.due_ms<=${d('completedMs')}`,`${d('completedMs')}<j.deadline_ms`,
 `CASE WHEN json_valid(j.payload) THEN (${truth([opaque(jobId),`j.record_key=json_array(t.owner,t.recipient,'briefing.v2',${jobId})`,`j.payload=json_object('kind','intelligence-v2','jobId',${jobId},'source',${d('source')},'revision',${d('jobRevision')},'fence',${d('fence')},'state','completed')`])}) ELSE 0 END`,
 `EXISTS(SELECT 1 FROM pcc_automation_run u WHERE ${truth(['u.job_key=j.record_key','u.occurrence_key IS NULL','u.owner=t.owner','u.recipient=t.recipient','u.receipt_id=t.idem_key',`u.completed_ms=${d('completedMs')}`,"u.safe_code='SOURCE_REFRESHED'"])})`
]);
const retainedSource=`EXISTS(SELECT 1 FROM tx_source s WHERE ${truth([`s.source_key=${sourceKey}`,'s.owner=t.owner',"s.kind='intelligence-v2'","s.id='inventory'",'s.generation IS NULL',`s.revision>=${d('revision')}`,`s.payload=json_object('kind','intelligence-v2','targetId','inventory','revision',s.revision)`])})`;
const event=intelligenceV2HistoricalEventEvidence;
const validReceipt=truth([
 `v.payload=json_object('recordKey',t.receipt_key,'digest',t.digest,'data',${data})`,
 integer(d('revision')),`${d('revision')}=t.expected_revision+1`,known(d('source')),integer(d('sourceRevision')),hex(d('digest')),hex(d('transitionDigest')),
 integer(d('jobRevision'),2),integer(d('fence')),integer(d('epoch')),integer(d('completedMs'),0),hex(d('captureDigest')),`${d('captureDigest')}=t.capture_binding_digest`,
 "json_type(v.payload,'$.data.runFailed') IN('true','false')",
 retainedSource,event,`EXISTS(SELECT 1 FROM pcc_automation_job j WHERE ${job})`
]);
// Never require historical snapshot bytes to remain current after a later refresh.
export const intelligenceV2TerminalEvidence=`EXISTS(SELECT 1 FROM tx_receipt v WHERE ${truth(['v.record_key=t.receipt_key','v.owner=t.owner','v.recipient=t.recipient',`v.source_key=${sourceKey}`,'v.digest=t.digest','length(CAST(v.payload AS BLOB))<=4096',`CASE WHEN json_valid(v.payload) THEN COALESCE((${validReceipt}),0) ELSE 0 END`])})`;
// Include when either discriminator is present: malformed pair must block.
export const intelligenceV2Blocked=`CASE WHEN t.kind='intelligence-v2' OR t.operation='REFRESH:intelligence:v2' THEN CASE WHEN ${intelligenceV2AttemptShape} THEN (t.state='committed' AND NOT (${intelligenceV2TerminalEvidence})) ELSE 1 END ELSE 0 END`;
