-- Additive synthetic fixture only; not a production migration.
-- Never expire an unresolved attempt. Keep resolved keys until reviewed independent
-- retention policy can prove safe retirement. One open attempt per owner, even
-- across recipient/session/recovery rotation. No raw command or credential fields.
CREATE TABLE tx_attempt(
 receipt_key TEXT PRIMARY KEY CHECK(length(CAST(receipt_key AS BLOB))<=1024),
 owner TEXT NOT NULL, recipient TEXT NOT NULL, authority_epoch INTEGER NOT NULL CHECK(authority_epoch>0),
 recovery_epoch INTEGER NOT NULL CHECK(recovery_epoch>0), kind TEXT NOT NULL CHECK(kind IN('task','goal','health','finance','note','gateway-shortcuts')),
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
 AND json_extract(scheduled_settlement,'$.epoch')=json_extract(scheduled_capture,'$.mutationEpoch')+1))))) ELSE 0 END)))) ELSE 0 END),0) ELSE (scheduled_capture IS NULL AND scheduled_settlement IS NULL AND (CASE WHEN kind='health' THEN COALESCE((CASE WHEN json_valid(target_id) THEN ((target_id=json_array(json_extract(target_id,'$[0]'),json_extract(target_id,'$[1]'),json_extract(target_id,'$[2]'))) AND ((typeof(json_extract(target_id,'$[0]'))='text' AND length(CAST(json_extract(target_id,'$[0]') AS BLOB)) BETWEEN 1 AND 128 AND instr(json_extract(target_id,'$[0]'),char(0))=0 AND json_extract(target_id,'$[0]') NOT GLOB '*[^A-Za-z0-9_-]*') AND (typeof(json_extract(target_id,'$[1]'))='text' AND length(CAST(json_extract(target_id,'$[1]') AS BLOB))=10 AND json_extract(target_id,'$[1]') BETWEEN '1900-01-01' AND '9999-12-31' AND date(json_extract(target_id,'$[1]'),'+0 days') IS json_extract(target_id,'$[1]'))) AND (json_extract(target_id,'$[2]') IN('steps','distanceMm','weightG','waterMl','supplement') AND operation='PUT:health:manual') AND ((expected_revision IS NULL OR (typeof(expected_revision)='integer' AND expected_revision BETWEEN 1 AND 9007199254740990)) AND state IN('open','committed')) AND (typeof(idem_key)='text' AND length(CAST(idem_key AS BLOB)) BETWEEN 1 AND 128 AND instr(idem_key,char(0))=0 AND idem_key NOT GLOB '*[^A-Za-z0-9_-]*') AND (typeof(digest)='text' AND length(CAST(digest AS BLOB))=64 AND digest NOT GLOB '*[^a-f0-9]*' AND instr(digest,char(0))=0)) ELSE 0 END),0) WHEN kind='gateway-shortcuts' THEN COALESCE(((target_id IS 'preferences' AND operation IS 'PUT:gateway-shortcuts:preferences' AND typeof(expected_revision)='integer' AND expected_revision BETWEEN 1 AND 9007199254740991 AND state IN('open','committed') AND typeof(idem_key)='text' AND instr(idem_key,char(0))=0 AND length(CAST(idem_key AS BLOB)) BETWEEN 1 AND 128 AND idem_key NOT GLOB '*[^A-Za-z0-9_-]*' AND typeof(digest)='text' AND instr(digest,char(0))=0 AND length(CAST(digest AS BLOB))=64 AND digest NOT GLOB '*[^a-f0-9]*') AND receipt_key IS json_array(owner,recipient,operation,idem_key)),0) WHEN kind='finance' THEN COALESCE(((target_id='ledger' AND operation='POST:finance:commands') AND ((typeof(expected_revision)='integer' AND expected_revision BETWEEN 0 AND 9007199254740990) AND state IN('open','committed')) AND ((typeof(idem_key)='text' AND length(CAST(idem_key AS BLOB)) BETWEEN 1 AND 128 AND instr(idem_key,char(0))=0 AND idem_key NOT GLOB '*[^A-Za-z0-9_-]*') AND (typeof(digest)='text' AND length(CAST(digest AS BLOB))=64 AND instr(digest,char(0))=0 AND digest NOT GLOB '*[^a-f0-9]*')) AND receipt_key=json_array(owner,recipient,operation,idem_key)),0) WHEN kind='note' THEN COALESCE((((typeof(target_id)='text' AND length(CAST(target_id AS BLOB)) BETWEEN 1 AND 128 AND instr(target_id,char(0))=0 AND target_id NOT GLOB '*[^A-Za-z0-9_-]*') AND target_id NOT IN('write-status','reconcile','create-target')) AND ((expected_revision IS NULL AND operation='POST:note:collection') OR (typeof(expected_revision)='integer' AND expected_revision BETWEEN 1 AND 9007199254740990 AND operation IN('PATCH:note:'||target_id,'DELETE:note:'||target_id))) AND ((typeof(idem_key)='text' AND length(CAST(idem_key AS BLOB)) BETWEEN 1 AND 128 AND instr(idem_key,char(0))=0 AND idem_key NOT GLOB '*[^A-Za-z0-9_-]*') AND (typeof(digest)='text' AND length(CAST(digest AS BLOB))=64 AND instr(digest,char(0))=0 AND digest NOT GLOB '*[^a-f0-9]*')) AND (state IN('open','committed') AND receipt_key=json_array(owner,recipient,operation,idem_key))),0) ELSE ((target_id IS NULL AND expected_revision IS NULL AND operation='POST:'||kind||':collection') OR (target_id IS NOT NULL AND expected_revision IS NOT NULL AND expected_revision>0 AND operation IN('PATCH:'||kind||':'||target_id,'DELETE:'||kind||':'||target_id))) END)) END)
);
CREATE UNIQUE INDEX tx_one_open_attempt ON tx_attempt(owner) WHERE state='open';
CREATE UNIQUE INDEX tx_note_idem ON tx_attempt(owner,recipient,idem_key) WHERE kind='note';
CREATE UNIQUE INDEX tx_note_create_target ON tx_attempt(owner,target_id) WHERE kind='note' AND expected_revision IS NULL;
CREATE INDEX tx_attempt_owner_integrity ON tx_attempt(owner);

-- Shared terminal evidence must resolve in legacy interactive fixture compositions.
-- Proposed inactive synthetic schema only. Core owns actual migration and all
-- ticket/quota/attempt/epoch effects, no new authority or admission ledger.
CREATE TABLE pcc_automation_job(
 record_key TEXT PRIMARY KEY, source_key TEXT NOT NULL REFERENCES tx_source(source_key),
 occurrence_key TEXT NOT NULL UNIQUE REFERENCES tx_occurrence(record_key), owner TEXT NOT NULL, recipient TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0), state TEXT NOT NULL CHECK(state IN('pending','claimed','completed','failed','uncertain')),
 fence INTEGER NOT NULL CHECK(fence>=0), lease_until_ms INTEGER, due_ms INTEGER NOT NULL CHECK(due_ms>=0), deadline_ms INTEGER NOT NULL CHECK(deadline_ms>due_ms),
 policy_revision INTEGER NOT NULL CHECK(policy_revision>0), payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=16384),
 CHECK((state='claimed' AND lease_until_ms IS NOT NULL AND lease_until_ms>0) OR (state<>'claimed' AND lease_until_ms IS NULL))
);
CREATE INDEX pcc_automation_due ON pcc_automation_job(owner,recipient,due_ms,record_key) WHERE state='pending';
CREATE TABLE pcc_automation_run(
 job_key TEXT PRIMARY KEY REFERENCES pcc_automation_job(record_key), occurrence_key TEXT NOT NULL UNIQUE REFERENCES tx_occurrence(record_key),
 owner TEXT NOT NULL, recipient TEXT NOT NULL, receipt_id TEXT NOT NULL CHECK(length(CAST(receipt_id AS BLOB)) BETWEEN 1 AND 128 AND instr(receipt_id,char(0))=0 AND receipt_id NOT GLOB '*[^A-Za-z0-9_-]*'),
 completed_ms INTEGER NOT NULL CHECK(completed_ms>=0), safe_code TEXT NOT NULL CHECK(safe_code='AVAILABLE'), UNIQUE(owner,recipient,receipt_id)
);
