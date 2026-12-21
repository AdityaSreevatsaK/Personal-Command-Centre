-- Ordinary Gateway aggregate on the existing canonical ledger. Separate reviewed migration.
-- Apply only in an atomic D1 migration after verified backup and quiescence; no seed or activation.
-- Preserve the original exact foreign-key graph, constraints, indexes and one-use acquisition trigger.
INSERT INTO tx_batch_guard(id,ok) VALUES(1,CASE WHEN (SELECT COUNT(*) FROM tx_authority)=1 AND EXISTS(SELECT 1 FROM tx_authority WHERE enabled=0 AND reconciled=0 AND session IS NULL AND authority IS NULL) AND NOT EXISTS(SELECT 1 FROM tx_attempt WHERE state='open' OR kind NOT IN('task','goal')) AND NOT EXISTS(SELECT 1 FROM tx_source WHERE kind NOT IN('task','goal') OR generation IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM tx_occurrence) AND NOT EXISTS(SELECT 1 FROM pcc_automation_job) AND NOT EXISTS(SELECT 1 FROM pcc_automation_run) AND NOT EXISTS(SELECT 1 FROM gateway_directory_rows) AND NOT EXISTS(SELECT 1 FROM tx_batch_guard) THEN 1 ELSE 0 END);
CREATE TABLE pcc_gateway_migration_copy_tx_source AS SELECT * FROM tx_source;
CREATE TABLE pcc_gateway_migration_copy_tx_attempt AS SELECT * FROM tx_attempt;
CREATE TABLE pcc_gateway_migration_copy_tx_occurrence AS SELECT * FROM tx_occurrence;
CREATE TABLE pcc_gateway_migration_copy_tx_receipt AS SELECT * FROM tx_receipt;
CREATE TABLE pcc_gateway_migration_copy_tx_event AS SELECT * FROM tx_event;
CREATE TABLE pcc_gateway_migration_copy_tx_outbox AS SELECT * FROM tx_outbox;
CREATE TABLE pcc_gateway_migration_copy_pcc_automation_job AS SELECT * FROM pcc_automation_job;
CREATE TABLE pcc_gateway_migration_copy_pcc_automation_run AS SELECT * FROM pcc_automation_run;
DROP TABLE pcc_automation_run;
DROP TABLE pcc_automation_job;
DROP TABLE tx_outbox;
DROP TABLE tx_event;
DROP TABLE tx_receipt;
DROP TABLE tx_occurrence;
DROP TABLE tx_attempt;
DROP TABLE tx_source;
CREATE TABLE tx_source(source_key TEXT PRIMARY KEY,owner TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN('task','goal','health','finance','note','gateway-shortcuts','intelligence-v2','gateway-directory')),id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),generation INTEGER CHECK(generation>=0),payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=65536),UNIQUE(owner,kind,id),CHECK(kind='intelligence-v2' OR NOT (CASE WHEN json_valid(source_key) THEN json_extract(source_key,'$[1]') IS 'intelligence-v2' ELSE 0 END)),CHECK(kind<>'intelligence-v2' OR COALESCE((id IS 'inventory' AND generation IS NULL AND typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991 AND source_key IS json_array(owner,'intelligence-v2','inventory') AND payload IS json_object('kind','intelligence-v2','targetId','inventory','revision',revision)),0)),CHECK(kind<>'gateway-shortcuts' OR COALESCE((id IS 'preferences' AND generation IS NULL AND typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991 AND source_key IS json_array(owner,'gateway-shortcuts','preferences') AND payload IS json_object('kind','gateway-shortcuts','targetId','preferences','revision',revision)),0)),CHECK(kind<>'finance' OR (id='ledger' AND generation IS NULL AND source_key=json_array(owner,'finance','ledger') AND payload=json_object('kind','finance','targetId','ledger','revision',revision))),CHECK(kind<>'note' OR ((typeof(id)='text' AND length(CAST(id AS BLOB)) BETWEEN 1 AND 128 AND instr(id,char(0))=0 AND id NOT GLOB '*[^A-Za-z0-9_-]*') AND id NOT IN('write-status','reconcile','create-target') AND generation IS NULL AND source_key=json_array(owner,'note',id) AND payload=json_object('kind','note','targetId',id,'revision',revision))),CHECK(kind='gateway-directory' OR NOT (CASE WHEN json_valid(source_key) THEN json_extract(source_key,'$[1]') IS 'gateway-directory' ELSE 0 END)),CHECK(kind<>'gateway-directory' OR COALESCE((id IS 'directory' AND generation IS NULL AND typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991 AND source_key IS json_array(owner,'gateway-directory','directory') AND json_type(payload,'$.directoryDigest')='text' AND length(json_extract(payload,'$.directoryDigest'))=64 AND json_extract(payload,'$.directoryDigest') NOT GLOB '*[^a-f0-9]*' AND json_type(payload,'$.favourites')='array' AND json_array_length(payload,'$.favourites')<=300 AND json_type(payload,'$.recent')='array' AND json_array_length(payload,'$.recent')<=20 AND payload IS json_object('kind','gateway-directory','targetId','directory','revision',revision,'directoryDigest',json_extract(payload,'$.directoryDigest'),'favourites',json_extract(payload,'$.favourites'),'recent',json_extract(payload,'$.recent'))),0)));
CREATE TABLE tx_attempt(
 receipt_key TEXT PRIMARY KEY CHECK(length(CAST(receipt_key AS BLOB))<=1024),
 owner TEXT NOT NULL, recipient TEXT NOT NULL, authority_epoch INTEGER NOT NULL CHECK(authority_epoch>0),
 recovery_epoch INTEGER NOT NULL CHECK(recovery_epoch>0), kind TEXT NOT NULL CHECK(kind IN('task','goal','health','finance','note','gateway-shortcuts','intelligence-v2','gateway-directory')),
 target_id TEXT, operation TEXT NOT NULL, idem_key TEXT NOT NULL, digest TEXT NOT NULL CHECK(length(digest)=64),
 capture_binding_digest TEXT NOT NULL CHECK(typeof(capture_binding_digest)='text' AND instr(capture_binding_digest,char(0))=0 AND length(CAST(capture_binding_digest AS BLOB))=64 AND capture_binding_digest NOT GLOB '*[^a-f0-9]*'),
 expected_revision INTEGER, execution_used INTEGER NOT NULL DEFAULT 0 CHECK(execution_used IN(0,1)), state TEXT NOT NULL CHECK(state IN('open','committed','no_effect')),
 finality_id TEXT UNIQUE, finality_digest TEXT,
 scheduled_capture TEXT, scheduled_settlement TEXT,
 CHECK(state<>'committed' OR execution_used=1),
 CHECK((state='no_effect' AND execution_used=0 AND finality_id IS NOT NULL AND typeof(finality_id)='text' AND instr(finality_id,char(0))=0 AND length(CAST(finality_id AS BLOB)) BETWEEN 1 AND 128 AND finality_id NOT GLOB '*[^A-Za-z0-9_-]*' AND finality_digest IS NOT NULL AND typeof(finality_digest)='text' AND instr(finality_digest,char(0))=0 AND length(CAST(finality_digest AS BLOB))=64 AND finality_digest NOT GLOB '*[^a-f0-9]*') OR (state<>'no_effect' AND finality_id IS NULL AND finality_digest IS NULL)),
 CHECK(CASE WHEN operation='DISPATCH:reminder.in_app' THEN COALESCE((CASE WHEN json_valid(scheduled_capture) THEN (((((((json_valid(scheduled_capture)
 AND (length(CAST(scheduled_capture AS BLOB))<=8192
 AND scheduled_capture=json_object('operation',json_extract(scheduled_capture,'$.operation'),'owner',json_extract(scheduled_capture,'$.owner'),'recipient',json_extract(scheduled_capture,'$.recipient'),'kind',json_extract(scheduled_capture,'$.kind'),'targetId',json_extract(scheduled_capture,'$.targetId'),'sourceKey',json_extract(scheduled_capture,'$.sourceKey'),'sourceRevision',json_extract(scheduled_capture,'$.sourceRevision'),'generation',json_extract(scheduled_capture,'$.generation'),'jobKey',json_extract(scheduled_capture,'$.jobKey'),'occurrenceKey',json_extract(scheduled_capture,'$.occurrenceKey'),'receiptId',json_extract(scheduled_capture,'$.receiptId'),'ledgerKey',json_extract(scheduled_capture,'$.ledgerKey'),'commandDigest',json_extract(scheduled_capture,'$.commandDigest'),'captureDigest',json_extract(scheduled_capture,'$.captureDigest'),'ticket',json_extract(scheduled_capture,'$.ticket'),'grantProofId',json_extract(scheduled_capture,'$.grantProofId'),'retentionProofId',json_extract(scheduled_capture,'$.retentionProofId'),'retentionDeadlineMs',json_extract(scheduled_capture,'$.retentionDeadlineMs'),'authorityEpoch',json_extract(scheduled_capture,'$.authorityEpoch'),'recoveryEpoch',json_extract(scheduled_capture,'$.recoveryEpoch'),'configRevision',json_extract(scheduled_capture,'$.configRevision'),'policyRevision',json_extract(scheduled_capture,'$.policyRevision'),'quotaRevision',json_extract(scheduled_capture,'$.quotaRevision'),'mutationEpoch',json_extract(scheduled_capture,'$.mutationEpoch'),'claimAtMs',json_extract(scheduled_capture,'$.claimAtMs'),'deadlineMs',json_extract(scheduled_capture,'$.deadlineMs'),'jobRevision',json_extract(scheduled_capture,'$.jobRevision'),'jobFence',json_extract(scheduled_capture,'$.jobFence'),'occurrenceRevision',json_extract(scheduled_capture,'$.occurrenceRevision'),'occurrenceFence',json_extract(scheduled_capture,'$.occurrenceFence'),'claimedJobRevision',json_extract(scheduled_capture,'$.claimedJobRevision'),'claimedJobFence',json_extract(scheduled_capture,'$.claimedJobFence'),'claimedOccurrenceRevision',json_extract(scheduled_capture,'$.claimedOccurrenceRevision'),'claimedOccurrenceFence',json_extract(scheduled_capture,'$.claimedOccurrenceFence'))))
 AND ((json_extract(scheduled_capture,'$.operation') IS operation
 AND json_extract(scheduled_capture,'$.owner') IS owner)
 AND (json_extract(scheduled_capture,'$.recipient') IS recipient
 AND json_extract(scheduled_capture,'$.kind') IS kind)))
 AND (((json_extract(scheduled_capture,'$.targetId') IS target_id
 AND json_extract(scheduled_capture,'$.sourceRevision') IS expected_revision)
 AND (json_extract(scheduled_capture,'$.receiptId') IS idem_key
 AND json_extract(scheduled_capture,'$.ledgerKey') IS receipt_key))
 AND ((json_extract(scheduled_capture,'$.commandDigest') IS digest
 AND json_extract(scheduled_capture,'$.captureDigest') IS capture_binding_digest)
 AND (json_extract(scheduled_capture,'$.authorityEpoch') IS authority_epoch
 AND json_extract(scheduled_capture,'$.recoveryEpoch') IS recovery_epoch))))
 AND ((((typeof(json_extract(scheduled_capture,'$.owner'))='text' AND length(CAST(json_extract(scheduled_capture,'$.owner') AS BLOB)) BETWEEN 1 AND 128 AND json_extract(scheduled_capture,'$.owner') NOT GLOB '*[^A-Za-z0-9_-]*' AND instr(json_extract(scheduled_capture,'$.owner'),char(0))=0)
 AND ((typeof(json_extract(scheduled_capture,'$.recipient'))='text' AND length(CAST(json_extract(scheduled_capture,'$.recipient') AS BLOB)) BETWEEN 1 AND 128 AND json_extract(scheduled_capture,'$.recipient') NOT GLOB '*[^A-Za-z0-9_-]*' AND instr(json_extract(scheduled_capture,'$.recipient'),char(0))=0)
 AND (typeof(json_extract(scheduled_capture,'$.targetId'))='text' AND length(CAST(json_extract(scheduled_capture,'$.targetId') AS BLOB)) BETWEEN 1 AND 128 AND json_extract(scheduled_capture,'$.targetId') NOT GLOB '*[^A-Za-z0-9_-]*' AND instr(json_extract(scheduled_capture,'$.targetId'),char(0))=0)))
 AND (((typeof(json_extract(scheduled_capture,'$.ticket'))='text' AND length(CAST(json_extract(scheduled_capture,'$.ticket') AS BLOB)) BETWEEN 1 AND 128 AND json_extract(scheduled_capture,'$.ticket') NOT GLOB '*[^A-Za-z0-9_-]*' AND instr(json_extract(scheduled_capture,'$.ticket'),char(0))=0)
 AND (typeof(json_extract(scheduled_capture,'$.grantProofId'))='text' AND length(CAST(json_extract(scheduled_capture,'$.grantProofId') AS BLOB)) BETWEEN 1 AND 128 AND json_extract(scheduled_capture,'$.grantProofId') NOT GLOB '*[^A-Za-z0-9_-]*' AND instr(json_extract(scheduled_capture,'$.grantProofId'),char(0))=0))
 AND ((typeof(json_extract(scheduled_capture,'$.retentionProofId'))='text' AND length(CAST(json_extract(scheduled_capture,'$.retentionProofId') AS BLOB)) BETWEEN 1 AND 128 AND json_extract(scheduled_capture,'$.retentionProofId') NOT GLOB '*[^A-Za-z0-9_-]*' AND instr(json_extract(scheduled_capture,'$.retentionProofId'),char(0))=0)
 AND (typeof(json_extract(scheduled_capture,'$.receiptId'))='text' AND length(CAST(json_extract(scheduled_capture,'$.receiptId') AS BLOB))=64 AND json_extract(scheduled_capture,'$.receiptId') NOT GLOB '*[^a-f0-9]*' AND instr(json_extract(scheduled_capture,'$.receiptId'),char(0))=0))))
 AND ((((typeof(json_extract(scheduled_capture,'$.commandDigest'))='text' AND length(CAST(json_extract(scheduled_capture,'$.commandDigest') AS BLOB))=64 AND json_extract(scheduled_capture,'$.commandDigest') NOT GLOB '*[^a-f0-9]*' AND instr(json_extract(scheduled_capture,'$.commandDigest'),char(0))=0)
 AND (typeof(json_extract(scheduled_capture,'$.captureDigest'))='text' AND length(CAST(json_extract(scheduled_capture,'$.captureDigest') AS BLOB))=64 AND json_extract(scheduled_capture,'$.captureDigest') NOT GLOB '*[^a-f0-9]*' AND instr(json_extract(scheduled_capture,'$.captureDigest'),char(0))=0))
 AND ((typeof(json_extract(scheduled_capture,'$.sourceRevision'))='integer' AND json_extract(scheduled_capture,'$.sourceRevision') BETWEEN 1 AND 9007199254740991)
 AND (typeof(json_extract(scheduled_capture,'$.authorityEpoch'))='integer' AND json_extract(scheduled_capture,'$.authorityEpoch') BETWEEN 1 AND 9007199254740991)))
 AND (((typeof(json_extract(scheduled_capture,'$.recoveryEpoch'))='integer' AND json_extract(scheduled_capture,'$.recoveryEpoch') BETWEEN 1 AND 9007199254740991)
 AND (typeof(json_extract(scheduled_capture,'$.configRevision'))='integer' AND json_extract(scheduled_capture,'$.configRevision') BETWEEN 1 AND 9007199254740991))
 AND ((typeof(json_extract(scheduled_capture,'$.policyRevision'))='integer' AND json_extract(scheduled_capture,'$.policyRevision') BETWEEN 1 AND 9007199254740991)
 AND (typeof(json_extract(scheduled_capture,'$.quotaRevision'))='integer' AND json_extract(scheduled_capture,'$.quotaRevision') BETWEEN 1 AND 9007199254740991))))))
 AND (((((typeof(json_extract(scheduled_capture,'$.retentionDeadlineMs'))='integer' AND json_extract(scheduled_capture,'$.retentionDeadlineMs') BETWEEN 1 AND 9007199254740991)
 AND ((typeof(json_extract(scheduled_capture,'$.deadlineMs'))='integer' AND json_extract(scheduled_capture,'$.deadlineMs') BETWEEN 1 AND 9007199254740991)
 AND (typeof(json_extract(scheduled_capture,'$.jobRevision'))='integer' AND json_extract(scheduled_capture,'$.jobRevision') BETWEEN 1 AND 9007199254740991)))
 AND (((typeof(json_extract(scheduled_capture,'$.occurrenceRevision'))='integer' AND json_extract(scheduled_capture,'$.occurrenceRevision') BETWEEN 1 AND 9007199254740991)
 AND (typeof(json_extract(scheduled_capture,'$.claimedJobRevision'))='integer' AND json_extract(scheduled_capture,'$.claimedJobRevision') BETWEEN 1 AND 9007199254740991))
 AND ((typeof(json_extract(scheduled_capture,'$.claimedOccurrenceRevision'))='integer' AND json_extract(scheduled_capture,'$.claimedOccurrenceRevision') BETWEEN 1 AND 9007199254740991)
 AND (typeof(json_extract(scheduled_capture,'$.claimedJobFence'))='integer' AND json_extract(scheduled_capture,'$.claimedJobFence') BETWEEN 1 AND 9007199254740991))))
 AND ((((typeof(json_extract(scheduled_capture,'$.claimedOccurrenceFence'))='integer' AND json_extract(scheduled_capture,'$.claimedOccurrenceFence') BETWEEN 1 AND 9007199254740991)
 AND (typeof(json_extract(scheduled_capture,'$.generation'))='integer' AND json_extract(scheduled_capture,'$.generation') BETWEEN 0 AND 9007199254740991))
 AND ((typeof(json_extract(scheduled_capture,'$.claimAtMs'))='integer' AND json_extract(scheduled_capture,'$.claimAtMs') BETWEEN 0 AND 9007199254740991)
 AND (typeof(json_extract(scheduled_capture,'$.jobFence'))='integer' AND json_extract(scheduled_capture,'$.jobFence') BETWEEN 0 AND 9007199254740991)))
 AND (((typeof(json_extract(scheduled_capture,'$.occurrenceFence'))='integer' AND json_extract(scheduled_capture,'$.occurrenceFence') BETWEEN 0 AND 9007199254740991)
 AND (typeof(json_extract(scheduled_capture,'$.mutationEpoch'))='integer' AND json_extract(scheduled_capture,'$.mutationEpoch') BETWEEN 0 AND 9007199254740991))
 AND (json_extract(scheduled_capture,'$.mutationEpoch')<9007199254740991
 AND json_extract(scheduled_capture,'$.kind') IN ('task','goal')))))
 AND (((json_extract(scheduled_capture,'$.sourceKey')=json_array(json_extract(scheduled_capture,'$.owner'),json_extract(scheduled_capture,'$.kind'),json_extract(scheduled_capture,'$.targetId'))
 AND (json_extract(scheduled_capture,'$.ledgerKey')=json_array(json_extract(scheduled_capture,'$.owner'),json_extract(scheduled_capture,'$.recipient'),'DISPATCH:reminder.in_app',json_extract(scheduled_capture,'$.receiptId'))
 AND json_extract(scheduled_capture,'$.occurrenceKey')=json_array(json_extract(scheduled_capture,'$.owner'),json_extract(scheduled_capture,'$.recipient'),'productivity',json_extract(scheduled_capture,'$.kind'),json_extract(scheduled_capture,'$.targetId'),json_extract(scheduled_capture,'$.kind')||'.due','due',json_extract(scheduled_capture,'$.generation'),'in_app')))
 AND ((CASE WHEN json_valid(json_extract(scheduled_capture,'$.jobKey')) THEN ((typeof(json_extract(json_extract(scheduled_capture,'$.jobKey'),'$[3]'))='text' AND length(CAST(json_extract(json_extract(scheduled_capture,'$.jobKey'),'$[3]') AS BLOB)) BETWEEN 1 AND 128 AND json_extract(json_extract(scheduled_capture,'$.jobKey'),'$[3]') NOT GLOB '*[^A-Za-z0-9_-]*' AND instr(json_extract(json_extract(scheduled_capture,'$.jobKey'),'$[3]'),char(0))=0) AND json_extract(scheduled_capture,'$.jobKey')=json_array(json_extract(scheduled_capture,'$.owner'),json_extract(scheduled_capture,'$.recipient'),'reminder.in_app',json_extract(json_extract(scheduled_capture,'$.jobKey'),'$[3]'))) ELSE 0 END
 AND json_extract(scheduled_capture,'$.claimAtMs')<json_extract(scheduled_capture,'$.deadlineMs'))
 AND (json_extract(scheduled_capture,'$.deadlineMs')<=json_extract(scheduled_capture,'$.retentionDeadlineMs')
 AND json_extract(scheduled_capture,'$.claimedJobRevision')=json_extract(scheduled_capture,'$.jobRevision')+1)))
 AND (((json_extract(scheduled_capture,'$.claimedOccurrenceRevision')=json_extract(scheduled_capture,'$.occurrenceRevision')+1
 AND json_extract(scheduled_capture,'$.claimedJobFence')=json_extract(scheduled_capture,'$.jobFence')+1)
 AND (json_extract(scheduled_capture,'$.claimedOccurrenceFence')=json_extract(scheduled_capture,'$.occurrenceFence')+1
 AND json_extract(scheduled_capture,'$.claimedJobRevision')<9007199254740991))
 AND ((json_extract(scheduled_capture,'$.claimedOccurrenceRevision')<9007199254740991
 AND execution_used=1)
 AND (finality_id IS NULL
 AND finality_digest IS NULL))))))) AND ((state='open' AND scheduled_settlement IS NULL) OR (state='committed' AND (CASE WHEN json_valid(scheduled_settlement) THEN (((((json_valid(scheduled_settlement)
 AND length(CAST(scheduled_settlement AS BLOB))<=2048)
 AND (scheduled_settlement=json_object('proofId',json_extract(scheduled_settlement,'$.proofId'),'proofDigest',json_extract(scheduled_settlement,'$.proofDigest'),'deadlineMs',json_extract(scheduled_settlement,'$.deadlineMs'),'availableAtMs',json_extract(scheduled_settlement,'$.availableAtMs'),'jobRevision',json_extract(scheduled_settlement,'$.jobRevision'),'occurrenceRevision',json_extract(scheduled_settlement,'$.occurrenceRevision'),'epoch',json_extract(scheduled_settlement,'$.epoch'))
 AND (typeof(json_extract(scheduled_settlement,'$.proofId'))='text' AND length(CAST(json_extract(scheduled_settlement,'$.proofId') AS BLOB)) BETWEEN 1 AND 128 AND json_extract(scheduled_settlement,'$.proofId') NOT GLOB '*[^A-Za-z0-9_-]*' AND instr(json_extract(scheduled_settlement,'$.proofId'),char(0))=0)))
 AND (((typeof(json_extract(scheduled_settlement,'$.proofDigest'))='text' AND length(CAST(json_extract(scheduled_settlement,'$.proofDigest') AS BLOB))=64 AND json_extract(scheduled_settlement,'$.proofDigest') NOT GLOB '*[^a-f0-9]*' AND instr(json_extract(scheduled_settlement,'$.proofDigest'),char(0))=0)
 AND (typeof(json_extract(scheduled_settlement,'$.deadlineMs'))='integer' AND json_extract(scheduled_settlement,'$.deadlineMs') BETWEEN 1 AND 9007199254740991))
 AND ((typeof(json_extract(scheduled_settlement,'$.jobRevision'))='integer' AND json_extract(scheduled_settlement,'$.jobRevision') BETWEEN 1 AND 9007199254740991)
 AND (typeof(json_extract(scheduled_settlement,'$.occurrenceRevision'))='integer' AND json_extract(scheduled_settlement,'$.occurrenceRevision') BETWEEN 1 AND 9007199254740991))))
 AND ((((typeof(json_extract(scheduled_settlement,'$.epoch'))='integer' AND json_extract(scheduled_settlement,'$.epoch') BETWEEN 1 AND 9007199254740991)
 AND (typeof(json_extract(scheduled_settlement,'$.availableAtMs'))='integer' AND json_extract(scheduled_settlement,'$.availableAtMs') BETWEEN 0 AND 9007199254740991))
 AND (json_extract(scheduled_settlement,'$.availableAtMs')>=json_extract(scheduled_capture,'$.claimAtMs')
 AND json_extract(scheduled_settlement,'$.availableAtMs')<json_extract(scheduled_settlement,'$.deadlineMs')))
 AND ((json_extract(scheduled_settlement,'$.deadlineMs')<=json_extract(scheduled_capture,'$.deadlineMs')
 AND json_extract(scheduled_settlement,'$.jobRevision')=json_extract(scheduled_capture,'$.claimedJobRevision')+1)
 AND (json_extract(scheduled_settlement,'$.occurrenceRevision')=json_extract(scheduled_capture,'$.claimedOccurrenceRevision')+1
 AND json_extract(scheduled_settlement,'$.epoch')=json_extract(scheduled_capture,'$.mutationEpoch')+1))))) ELSE 0 END)))) ELSE 0 END),0) ELSE (scheduled_capture IS NULL AND scheduled_settlement IS NULL AND (CASE WHEN kind='health' THEN COALESCE((CASE WHEN json_valid(target_id) THEN ((target_id=json_array(json_extract(target_id,'$[0]'),json_extract(target_id,'$[1]'),json_extract(target_id,'$[2]'))) AND ((typeof(json_extract(target_id,'$[0]'))='text' AND length(CAST(json_extract(target_id,'$[0]') AS BLOB)) BETWEEN 1 AND 128 AND instr(json_extract(target_id,'$[0]'),char(0))=0 AND json_extract(target_id,'$[0]') NOT GLOB '*[^A-Za-z0-9_-]*') AND (typeof(json_extract(target_id,'$[1]'))='text' AND length(CAST(json_extract(target_id,'$[1]') AS BLOB))=10 AND json_extract(target_id,'$[1]') BETWEEN '1900-01-01' AND '9999-12-31' AND date(json_extract(target_id,'$[1]'),'+0 days') IS json_extract(target_id,'$[1]'))) AND (json_extract(target_id,'$[2]') IN('steps','distanceMm','weightG','waterMl','supplement') AND operation='PUT:health:manual') AND ((expected_revision IS NULL OR (typeof(expected_revision)='integer' AND expected_revision BETWEEN 1 AND 9007199254740990)) AND state IN('open','committed')) AND (typeof(idem_key)='text' AND length(CAST(idem_key AS BLOB)) BETWEEN 1 AND 128 AND instr(idem_key,char(0))=0 AND idem_key NOT GLOB '*[^A-Za-z0-9_-]*') AND (typeof(digest)='text' AND length(CAST(digest AS BLOB))=64 AND digest NOT GLOB '*[^a-f0-9]*' AND instr(digest,char(0))=0)) ELSE 0 END),0) WHEN kind='intelligence-v2' OR operation='REFRESH:intelligence:v2' THEN COALESCE((((((kind='intelligence-v2') AND (operation='REFRESH:intelligence:v2')) AND ((target_id='inventory') AND (((typeof(owner)='text') AND (instr(owner,char(0))=0)) AND ((length(CAST(owner AS BLOB)) BETWEEN 1 AND 128) AND (owner NOT GLOB '*[^A-Za-z0-9_-]*'))))) AND (((((typeof(recipient)='text') AND (instr(recipient,char(0))=0)) AND ((length(CAST(recipient AS BLOB)) BETWEEN 1 AND 128) AND (recipient NOT GLOB '*[^A-Za-z0-9_-]*'))) AND (((typeof(idem_key)='text') AND (instr(idem_key,char(0))=0)) AND ((length(CAST(idem_key AS BLOB)) BETWEEN 1 AND 128) AND (idem_key NOT GLOB '*[^A-Za-z0-9_-]*')))) AND ((((typeof(digest)='text') AND (instr(digest,char(0))=0)) AND ((length(CAST(digest AS BLOB))=64) AND (digest NOT GLOB '*[^a-f0-9]*'))) AND ((((typeof(capture_binding_digest)='text') AND (instr(capture_binding_digest,char(0))=0)) AND ((length(CAST(capture_binding_digest AS BLOB))=64) AND (capture_binding_digest NOT GLOB '*[^a-f0-9]*'))) AND ((typeof(expected_revision)='integer') AND (expected_revision BETWEEN 1 AND 9007199254740990)))))) AND (((((typeof(authority_epoch)='integer') AND (authority_epoch BETWEEN 1 AND 9007199254740991)) AND ((typeof(recovery_epoch)='integer') AND (recovery_epoch BETWEEN 1 AND 9007199254740991))) AND ((receipt_key=json_array(owner,recipient,operation,idem_key)) AND ((state IN('open','committed')) AND (execution_used IN(0,1))))) AND ((((state='open' OR execution_used=1)) AND (finality_id IS NULL)) AND ((finality_digest IS NULL) AND ((scheduled_capture IS NULL) AND (scheduled_settlement IS NULL)))))),0)=1 WHEN kind='gateway-directory' THEN COALESCE(((target_id IS 'directory' AND operation IS 'POST:gateway-directory:command' AND typeof(expected_revision)='integer' AND expected_revision BETWEEN 1 AND 9007199254740990 AND state IN('open','committed') AND typeof(idem_key)='text' AND instr(idem_key,char(0))=0 AND length(CAST(idem_key AS BLOB)) BETWEEN 1 AND 128 AND idem_key NOT GLOB '*[^A-Za-z0-9_-]*' AND typeof(digest)='text' AND instr(digest,char(0))=0 AND length(CAST(digest AS BLOB))=64 AND digest NOT GLOB '*[^a-f0-9]*') AND receipt_key IS json_array(owner,recipient,operation,idem_key)),0) WHEN kind='gateway-shortcuts' THEN COALESCE(((target_id IS 'preferences' AND operation IS 'PUT:gateway-shortcuts:preferences' AND typeof(expected_revision)='integer' AND expected_revision BETWEEN 1 AND 9007199254740991 AND state IN('open','committed') AND typeof(idem_key)='text' AND instr(idem_key,char(0))=0 AND length(CAST(idem_key AS BLOB)) BETWEEN 1 AND 128 AND idem_key NOT GLOB '*[^A-Za-z0-9_-]*' AND typeof(digest)='text' AND instr(digest,char(0))=0 AND length(CAST(digest AS BLOB))=64 AND digest NOT GLOB '*[^a-f0-9]*') AND receipt_key IS json_array(owner,recipient,operation,idem_key)),0) WHEN kind='finance' THEN COALESCE(((target_id='ledger' AND operation='POST:finance:commands') AND ((typeof(expected_revision)='integer' AND expected_revision BETWEEN 0 AND 9007199254740990) AND state IN('open','committed')) AND ((typeof(idem_key)='text' AND length(CAST(idem_key AS BLOB)) BETWEEN 1 AND 128 AND instr(idem_key,char(0))=0 AND idem_key NOT GLOB '*[^A-Za-z0-9_-]*') AND (typeof(digest)='text' AND length(CAST(digest AS BLOB))=64 AND instr(digest,char(0))=0 AND digest NOT GLOB '*[^a-f0-9]*')) AND receipt_key=json_array(owner,recipient,operation,idem_key)),0) WHEN kind='note' THEN COALESCE((((typeof(target_id)='text' AND length(CAST(target_id AS BLOB)) BETWEEN 1 AND 128 AND instr(target_id,char(0))=0 AND target_id NOT GLOB '*[^A-Za-z0-9_-]*') AND target_id NOT IN('write-status','reconcile','create-target')) AND ((expected_revision IS NULL AND operation='POST:note:collection') OR (typeof(expected_revision)='integer' AND expected_revision BETWEEN 1 AND 9007199254740990 AND operation IN('PATCH:note:'||target_id,'DELETE:note:'||target_id))) AND ((typeof(idem_key)='text' AND length(CAST(idem_key AS BLOB)) BETWEEN 1 AND 128 AND instr(idem_key,char(0))=0 AND idem_key NOT GLOB '*[^A-Za-z0-9_-]*') AND (typeof(digest)='text' AND length(CAST(digest AS BLOB))=64 AND instr(digest,char(0))=0 AND digest NOT GLOB '*[^a-f0-9]*')) AND (state IN('open','committed') AND receipt_key=json_array(owner,recipient,operation,idem_key))),0) ELSE ((target_id IS NULL AND expected_revision IS NULL AND operation='POST:'||kind||':collection') OR (target_id IS NOT NULL AND expected_revision IS NOT NULL AND expected_revision>0 AND operation IN('PATCH:'||kind||':'||target_id,'DELETE:'||kind||':'||target_id))) END)) END)
);
CREATE TABLE tx_occurrence(record_key TEXT PRIMARY KEY,source_key TEXT NOT NULL REFERENCES tx_source(source_key),owner TEXT NOT NULL,recipient TEXT NOT NULL,generation INTEGER NOT NULL CHECK(generation>=0),revision INTEGER NOT NULL CHECK(revision>0),state TEXT NOT NULL CHECK(state IN('pending','claimed','delivered','failed','cancelled','uncertain')),payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=16384),UNIQUE(source_key,recipient,generation),CHECK(NOT (CASE WHEN json_valid(source_key) THEN json_extract(source_key,'$[1]') IS 'intelligence-v2' ELSE 0 END)));
CREATE TABLE tx_receipt(record_key TEXT PRIMARY KEY,owner TEXT NOT NULL,recipient TEXT NOT NULL,source_key TEXT NOT NULL REFERENCES tx_source(source_key),digest TEXT NOT NULL CHECK(length(digest)=64),payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=4096));
CREATE TABLE tx_event(owner TEXT NOT NULL,epoch INTEGER NOT NULL,source_key TEXT NOT NULL REFERENCES tx_source(source_key),payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=2048),PRIMARY KEY(owner,epoch));
CREATE TABLE tx_outbox(owner TEXT NOT NULL,epoch INTEGER NOT NULL,source_key TEXT NOT NULL REFERENCES tx_source(source_key),PRIMARY KEY(owner,epoch),FOREIGN KEY(owner,epoch) REFERENCES tx_event(owner,epoch));
CREATE TABLE pcc_automation_job(
 record_key TEXT PRIMARY KEY, source_key TEXT NOT NULL REFERENCES tx_source(source_key),
 occurrence_key TEXT UNIQUE REFERENCES tx_occurrence(record_key), owner TEXT NOT NULL, recipient TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0), state TEXT NOT NULL CHECK(state IN('pending','claimed','completed','failed','uncertain')),
 fence INTEGER NOT NULL CHECK(fence>=0), lease_until_ms INTEGER, due_ms INTEGER NOT NULL CHECK(due_ms>=0), deadline_ms INTEGER NOT NULL CHECK(deadline_ms>due_ms),
 policy_revision INTEGER NOT NULL CHECK(policy_revision>0), payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=16384),
 CHECK((state='claimed' AND lease_until_ms IS NOT NULL AND lease_until_ms>0) OR (state<>'claimed' AND lease_until_ms IS NULL)),
 CHECK(CASE WHEN occurrence_key IS NULL THEN COALESCE((CASE WHEN json_valid(payload) THEN ((((source_key IS json_array(owner,'intelligence-v2','inventory')) AND (((((typeof(owner)='text') AND (instr(owner,char(0))=0)) AND ((length(CAST(owner AS BLOB)) BETWEEN 1 AND 128) AND (owner NOT GLOB '*[^A-Za-z0-9_-]*'))) AND (((typeof(recipient)='text') AND (instr(recipient,char(0))=0)) AND ((length(CAST(recipient AS BLOB)) BETWEEN 1 AND 128) AND (recipient NOT GLOB '*[^A-Za-z0-9_-]*')))) AND ((((typeof(json_extract(payload,'$.jobId'))='text') AND (instr(json_extract(payload,'$.jobId'),char(0))=0)) AND ((length(CAST(json_extract(payload,'$.jobId') AS BLOB)) BETWEEN 1 AND 128) AND (json_extract(payload,'$.jobId') NOT GLOB '*[^A-Za-z0-9_-]*'))) AND (record_key IS json_array(owner,recipient,'briefing.v2',json_extract(payload,'$.jobId')))))) AND ((json_extract(payload,'$.source') IN('pib','un-geneva','arxiv-ai','arxiv-se','nist-it')) AND ((typeof(revision)='integer') AND (revision BETWEEN 1 AND 9007199254740991)))) AND ((((typeof(fence)='integer') AND (fence BETWEEN 1 AND 9007199254740991)) AND ((typeof(policy_revision)='integer') AND (policy_revision BETWEEN 1 AND 9007199254740991))) AND ((state IN('claimed','completed')) AND (((state='completed' OR (lease_until_ms>due_ms AND lease_until_ms<=deadline_ms))) AND (payload IS json_object('kind','intelligence-v2','jobId',json_extract(payload,'$.jobId'),'source',json_extract(payload,'$.source'),'revision',revision,'fence',fence,'state',state)))))) ELSE 0 END),0) ELSE (NOT (CASE WHEN json_valid(source_key) THEN json_extract(source_key,'$[1]') IS 'intelligence-v2' ELSE 0 END) AND NOT (CASE WHEN json_valid(record_key) THEN json_extract(record_key,'$[2]') IS 'briefing.v2' ELSE 0 END) AND json_extract(payload,'$.kind') IS NOT 'intelligence-v2') END)
);
CREATE TABLE pcc_automation_run(
 job_key TEXT PRIMARY KEY REFERENCES pcc_automation_job(record_key), occurrence_key TEXT UNIQUE REFERENCES tx_occurrence(record_key),
 owner TEXT NOT NULL, recipient TEXT NOT NULL, receipt_id TEXT NOT NULL CHECK(length(CAST(receipt_id AS BLOB)) BETWEEN 1 AND 128 AND instr(receipt_id,char(0))=0 AND receipt_id NOT GLOB '*[^A-Za-z0-9_-]*'),
 completed_ms INTEGER NOT NULL CHECK(completed_ms>=0), safe_code TEXT NOT NULL CHECK(safe_code IN('AVAILABLE','SOURCE_REFRESHED')), UNIQUE(owner,recipient,receipt_id),
 CHECK(CASE WHEN safe_code='SOURCE_REFRESHED' THEN COALESCE((occurrence_key IS NULL AND CASE WHEN json_valid(job_key) THEN (((((typeof(owner)='text') AND (instr(owner,char(0))=0)) AND ((length(CAST(owner AS BLOB)) BETWEEN 1 AND 128) AND (owner NOT GLOB '*[^A-Za-z0-9_-]*'))) AND (((typeof(recipient)='text') AND (instr(recipient,char(0))=0)) AND ((length(CAST(recipient AS BLOB)) BETWEEN 1 AND 128) AND (recipient NOT GLOB '*[^A-Za-z0-9_-]*')))) AND ((((typeof(json_extract(job_key,'$[3]'))='text') AND (instr(json_extract(job_key,'$[3]'),char(0))=0)) AND ((length(CAST(json_extract(job_key,'$[3]') AS BLOB)) BETWEEN 1 AND 128) AND (json_extract(job_key,'$[3]') NOT GLOB '*[^A-Za-z0-9_-]*'))) AND (job_key IS json_array(owner,recipient,'briefing.v2',json_extract(job_key,'$[3]'))))) ELSE 0 END),0) ELSE (safe_code='AVAILABLE' AND occurrence_key IS NOT NULL AND NOT (CASE WHEN json_valid(job_key) THEN json_extract(job_key,'$[2]') IS 'briefing.v2' ELSE 0 END)) END)
);
-- Additive hosted MVP review-binding schema; no grant, seed or remote migration approval.
-- The independently authorised issuer must update or clear the binding in this
-- same database before review replacement, rights withdrawal or revocation is effective.
-- A null binding is never authority. No metadata body, token or identity is stored here.
ALTER TABLE pcc_automation_job ADD COLUMN review_binding TEXT CHECK(
 review_binding IS NULL OR COALESCE(CASE WHEN json_valid(review_binding) THEN (
 typeof(review_binding)='text' AND length(CAST(review_binding AS BLOB))<=1024
 AND occurrence_key IS NULL AND json_extract(payload,'$.source') IS 'nist-it'
 AND json_type(review_binding)='array' AND json_array_length(review_binding)=14
 AND json_extract(review_binding,'$[0]') IS 'pcc-nist-review-v1'
 AND json_extract(review_binding,'$[1]') IS owner AND json_extract(review_binding,'$[2]') IS recipient
 AND json_extract(review_binding,'$[3]') IS json_extract(payload,'$.jobId')
 AND typeof(json_extract(review_binding,'$[4]'))='integer' AND json_extract(review_binding,'$[4]') BETWEEN 1 AND 9007199254740990
 AND json_extract(review_binding,'$[4]') IS revision-CASE WHEN state='completed' THEN 1 ELSE 0 END
 AND json_extract(review_binding,'$[5]') IS fence
 AND typeof(json_extract(review_binding,'$[6]'))='integer' AND json_extract(review_binding,'$[6]') BETWEEN 1 AND 9007199254740991
 AND typeof(json_extract(review_binding,'$[7]'))='integer' AND json_extract(review_binding,'$[7]') BETWEEN 1 AND 9007199254740991
 AND typeof(json_extract(review_binding,'$[8]'))='integer' AND json_extract(review_binding,'$[8]') BETWEEN 1 AND 9007199254740991
 AND json_extract(review_binding,'$[9]') IS policy_revision
 AND typeof(json_extract(review_binding,'$[10]'))='text' AND length(CAST(json_extract(review_binding,'$[10]') AS BLOB)) BETWEEN 1 AND 128
 AND instr(json_extract(review_binding,'$[10]'),char(0))=0 AND json_extract(review_binding,'$[10]') NOT GLOB '*[^A-Za-z0-9_-]*'
 AND typeof(json_extract(review_binding,'$[11]'))='text' AND length(CAST(json_extract(review_binding,'$[11]') AS BLOB))=64
 AND instr(json_extract(review_binding,'$[11]'),char(0))=0 AND json_extract(review_binding,'$[11]') NOT GLOB '*[^a-f0-9]*'
 AND typeof(json_extract(review_binding,'$[12]'))='integer' AND json_extract(review_binding,'$[12]') BETWEEN 1 AND 9007199254740991
 AND json_extract(review_binding,'$[13]') IS 1
 AND review_binding IS json_array(json_extract(review_binding,'$[0]'),owner,recipient,json_extract(payload,'$.jobId'),json_extract(review_binding,'$[4]'),fence,json_extract(review_binding,'$[6]'),json_extract(review_binding,'$[7]'),json_extract(review_binding,'$[8]'),policy_revision,json_extract(review_binding,'$[10]'),json_extract(review_binding,'$[11]'),json_extract(review_binding,'$[12]'),1)
 ) ELSE 0 END,0)
);
-- Durable one-use acquisition intent, not independent authority or a receipt.
-- No grant or seed. Keep across completed/revoked jobs; never clear on timeout.
ALTER TABLE pcc_automation_job ADD COLUMN acquisition_ticket_digest TEXT CHECK(
 acquisition_ticket_digest IS NULL OR COALESCE((
 typeof(acquisition_ticket_digest)='text' AND length(CAST(acquisition_ticket_digest AS BLOB))=64
 AND instr(acquisition_ticket_digest,char(0))=0 AND acquisition_ticket_digest NOT GLOB '*[^a-f0-9]*'
 AND occurrence_key IS NULL AND json_extract(payload,'$.source') IS 'nist-it'
 AND state IN('claimed','completed')
 ),0)
);
CREATE UNIQUE INDEX pcc_automation_acquisition_ticket ON pcc_automation_job(acquisition_ticket_digest) WHERE acquisition_ticket_digest IS NOT NULL;
CREATE TRIGGER pcc_automation_acquisition_ticket_immutable BEFORE UPDATE OF acquisition_ticket_digest ON pcc_automation_job
WHEN OLD.acquisition_ticket_digest IS NOT NULL AND NEW.acquisition_ticket_digest IS NOT OLD.acquisition_ticket_digest
BEGIN SELECT RAISE(ABORT,'acquisition intent immutable'); END;
CREATE UNIQUE INDEX tx_one_active ON tx_occurrence(source_key,recipient) WHERE state IN('pending','claimed');
CREATE INDEX tx_event_owner_source_payload ON tx_event(owner,source_key,payload);
CREATE INDEX tx_event_owner_source_revision ON tx_event(owner,source_key,(CASE WHEN json_valid(payload) THEN json_extract(payload,'$.revision') ELSE 0 END));
CREATE UNIQUE INDEX tx_event_v2_revision ON tx_event(owner,source_key,(CASE WHEN json_valid(payload) THEN json_extract(payload,'$.revision') ELSE 0 END)) WHERE source_key=json_array(owner,'intelligence-v2','inventory');
CREATE UNIQUE INDEX tx_one_open_attempt ON tx_attempt(owner) WHERE state='open';
CREATE UNIQUE INDEX tx_note_idem ON tx_attempt(owner,recipient,idem_key) WHERE kind='note';
CREATE UNIQUE INDEX tx_note_create_target ON tx_attempt(owner,target_id) WHERE kind='note' AND expected_revision IS NULL;
CREATE INDEX tx_attempt_owner_integrity ON tx_attempt(owner);
CREATE INDEX pcc_automation_due ON pcc_automation_job(owner,recipient,due_ms,record_key) WHERE state='pending';
CREATE UNIQUE INDEX tx_gateway_directory_revision ON tx_attempt(owner,expected_revision) WHERE kind='gateway-directory';
INSERT INTO tx_source SELECT * FROM pcc_gateway_migration_copy_tx_source;
INSERT INTO tx_attempt SELECT * FROM pcc_gateway_migration_copy_tx_attempt;
INSERT INTO tx_occurrence SELECT * FROM pcc_gateway_migration_copy_tx_occurrence;
INSERT INTO tx_receipt SELECT * FROM pcc_gateway_migration_copy_tx_receipt;
INSERT INTO tx_event SELECT * FROM pcc_gateway_migration_copy_tx_event;
INSERT INTO tx_outbox SELECT * FROM pcc_gateway_migration_copy_tx_outbox;
INSERT INTO pcc_automation_job SELECT * FROM pcc_gateway_migration_copy_pcc_automation_job;
INSERT INTO pcc_automation_run SELECT * FROM pcc_gateway_migration_copy_pcc_automation_run;
INSERT INTO tx_batch_guard(id,ok) SELECT 2,CASE WHEN (SELECT COUNT(*) FROM tx_source)=(SELECT COUNT(*) FROM pcc_gateway_migration_copy_tx_source) AND NOT EXISTS(SELECT * FROM tx_source EXCEPT SELECT * FROM pcc_gateway_migration_copy_tx_source) AND NOT EXISTS(SELECT * FROM pcc_gateway_migration_copy_tx_source EXCEPT SELECT * FROM tx_source) THEN 1 ELSE 0 END;
DELETE FROM tx_batch_guard WHERE id=2;
INSERT INTO tx_batch_guard(id,ok) SELECT 2,CASE WHEN (SELECT COUNT(*) FROM tx_attempt)=(SELECT COUNT(*) FROM pcc_gateway_migration_copy_tx_attempt) AND NOT EXISTS(SELECT * FROM tx_attempt EXCEPT SELECT * FROM pcc_gateway_migration_copy_tx_attempt) AND NOT EXISTS(SELECT * FROM pcc_gateway_migration_copy_tx_attempt EXCEPT SELECT * FROM tx_attempt) THEN 1 ELSE 0 END;
DELETE FROM tx_batch_guard WHERE id=2;
INSERT INTO tx_batch_guard(id,ok) SELECT 2,CASE WHEN (SELECT COUNT(*) FROM tx_occurrence)=(SELECT COUNT(*) FROM pcc_gateway_migration_copy_tx_occurrence) AND NOT EXISTS(SELECT * FROM tx_occurrence EXCEPT SELECT * FROM pcc_gateway_migration_copy_tx_occurrence) AND NOT EXISTS(SELECT * FROM pcc_gateway_migration_copy_tx_occurrence EXCEPT SELECT * FROM tx_occurrence) THEN 1 ELSE 0 END;
DELETE FROM tx_batch_guard WHERE id=2;
INSERT INTO tx_batch_guard(id,ok) SELECT 2,CASE WHEN (SELECT COUNT(*) FROM tx_receipt)=(SELECT COUNT(*) FROM pcc_gateway_migration_copy_tx_receipt) AND NOT EXISTS(SELECT * FROM tx_receipt EXCEPT SELECT * FROM pcc_gateway_migration_copy_tx_receipt) AND NOT EXISTS(SELECT * FROM pcc_gateway_migration_copy_tx_receipt EXCEPT SELECT * FROM tx_receipt) THEN 1 ELSE 0 END;
DELETE FROM tx_batch_guard WHERE id=2;
INSERT INTO tx_batch_guard(id,ok) SELECT 2,CASE WHEN (SELECT COUNT(*) FROM tx_event)=(SELECT COUNT(*) FROM pcc_gateway_migration_copy_tx_event) AND NOT EXISTS(SELECT * FROM tx_event EXCEPT SELECT * FROM pcc_gateway_migration_copy_tx_event) AND NOT EXISTS(SELECT * FROM pcc_gateway_migration_copy_tx_event EXCEPT SELECT * FROM tx_event) THEN 1 ELSE 0 END;
DELETE FROM tx_batch_guard WHERE id=2;
INSERT INTO tx_batch_guard(id,ok) SELECT 2,CASE WHEN (SELECT COUNT(*) FROM tx_outbox)=(SELECT COUNT(*) FROM pcc_gateway_migration_copy_tx_outbox) AND NOT EXISTS(SELECT * FROM tx_outbox EXCEPT SELECT * FROM pcc_gateway_migration_copy_tx_outbox) AND NOT EXISTS(SELECT * FROM pcc_gateway_migration_copy_tx_outbox EXCEPT SELECT * FROM tx_outbox) THEN 1 ELSE 0 END;
DELETE FROM tx_batch_guard WHERE id=2;
INSERT INTO tx_batch_guard(id,ok) SELECT 2,CASE WHEN (SELECT COUNT(*) FROM pcc_automation_job)=(SELECT COUNT(*) FROM pcc_gateway_migration_copy_pcc_automation_job) AND NOT EXISTS(SELECT * FROM pcc_automation_job EXCEPT SELECT * FROM pcc_gateway_migration_copy_pcc_automation_job) AND NOT EXISTS(SELECT * FROM pcc_gateway_migration_copy_pcc_automation_job EXCEPT SELECT * FROM pcc_automation_job) THEN 1 ELSE 0 END;
DELETE FROM tx_batch_guard WHERE id=2;
INSERT INTO tx_batch_guard(id,ok) SELECT 2,CASE WHEN (SELECT COUNT(*) FROM pcc_automation_run)=(SELECT COUNT(*) FROM pcc_gateway_migration_copy_pcc_automation_run) AND NOT EXISTS(SELECT * FROM pcc_automation_run EXCEPT SELECT * FROM pcc_gateway_migration_copy_pcc_automation_run) AND NOT EXISTS(SELECT * FROM pcc_gateway_migration_copy_pcc_automation_run EXCEPT SELECT * FROM pcc_automation_run) THEN 1 ELSE 0 END;
DELETE FROM tx_batch_guard WHERE id=2;
DROP TABLE pcc_gateway_migration_copy_tx_source;
DROP TABLE pcc_gateway_migration_copy_tx_attempt;
DROP TABLE pcc_gateway_migration_copy_tx_occurrence;
DROP TABLE pcc_gateway_migration_copy_tx_receipt;
DROP TABLE pcc_gateway_migration_copy_tx_event;
DROP TABLE pcc_gateway_migration_copy_tx_outbox;
DROP TABLE pcc_gateway_migration_copy_pcc_automation_job;
DROP TABLE pcc_gateway_migration_copy_pcc_automation_run;
DELETE FROM tx_batch_guard WHERE id=1;
