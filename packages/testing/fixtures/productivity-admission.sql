-- Additive synthetic fixture only; not a production migration.
-- Never expire an unresolved attempt. Keep resolved keys until reviewed independent
-- retention policy can prove safe retirement. One open attempt per owner, even
-- across recipient/session/recovery rotation. No raw command or credential fields.
CREATE TABLE tx_attempt(
 receipt_key TEXT PRIMARY KEY CHECK(length(CAST(receipt_key AS BLOB))<=1024),
 owner TEXT NOT NULL, recipient TEXT NOT NULL, authority_epoch INTEGER NOT NULL CHECK(authority_epoch>0),
 recovery_epoch INTEGER NOT NULL CHECK(recovery_epoch>0), kind TEXT NOT NULL CHECK(kind IN('task','goal')),
 target_id TEXT, operation TEXT NOT NULL, idem_key TEXT NOT NULL, digest TEXT NOT NULL CHECK(length(digest)=64),
 capture_binding_digest TEXT NOT NULL CHECK(typeof(capture_binding_digest)='text' AND instr(capture_binding_digest,char(0))=0 AND length(CAST(capture_binding_digest AS BLOB))=64 AND capture_binding_digest NOT GLOB '*[^a-f0-9]*'),
 expected_revision INTEGER, execution_used INTEGER NOT NULL DEFAULT 0 CHECK(execution_used IN(0,1)), state TEXT NOT NULL CHECK(state IN('open','committed','no_effect')),
 finality_id TEXT UNIQUE, finality_digest TEXT,
 CHECK(state<>'committed' OR execution_used=1),
 CHECK((state='no_effect' AND execution_used=0 AND finality_id IS NOT NULL AND typeof(finality_id)='text' AND instr(finality_id,char(0))=0 AND length(CAST(finality_id AS BLOB)) BETWEEN 1 AND 128 AND finality_id NOT GLOB '*[^A-Za-z0-9_-]*' AND finality_digest IS NOT NULL AND typeof(finality_digest)='text' AND instr(finality_digest,char(0))=0 AND length(CAST(finality_digest AS BLOB))=64 AND finality_digest NOT GLOB '*[^a-f0-9]*') OR (state<>'no_effect' AND finality_id IS NULL AND finality_digest IS NULL)),
 CHECK((target_id IS NULL AND expected_revision IS NULL AND operation='POST:'||kind||':collection') OR
 (target_id IS NOT NULL AND expected_revision IS NOT NULL AND expected_revision>0 AND operation IN('PATCH:'||kind||':'||target_id,'DELETE:'||kind||':'||target_id)))
);
CREATE UNIQUE INDEX tx_one_open_attempt ON tx_attempt(owner) WHERE state='open';
CREATE INDEX tx_attempt_owner_integrity ON tx_attempt(owner);
