-- Proposed additive component of the one shared sensitive-primary migration.
-- No production ordinal or execution is authorised. No bootstrap/seed grants.
-- Used by isolated native tests, awaiting the actual verifier/consent/receipt
-- integration, final migration allocation and independent review.
CREATE TABLE pcc_sensitive_authority(
 owner TEXT NOT NULL,recipient TEXT NOT NULL,domain TEXT NOT NULL CHECK(domain IN('wellness','documents')),
 generation INTEGER NOT NULL CHECK(typeof(generation)='integer' AND generation>0),
 authority_epoch INTEGER NOT NULL CHECK(authority_epoch>0),recovery_epoch INTEGER NOT NULL CHECK(recovery_epoch>0),config_revision INTEGER NOT NULL CHECK(config_revision>0),policy_revision INTEGER NOT NULL CHECK(policy_revision>0),
 mutation_epoch INTEGER NOT NULL CHECK(typeof(mutation_epoch)='integer' AND mutation_epoch BETWEEN 0 AND 9007199254740991),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)),reconciled INTEGER NOT NULL DEFAULT 0 CHECK(reconciled IN(0,1)),
 PRIMARY KEY(owner,recipient,domain)
);
CREATE TABLE pcc_sensitive_consent(
 owner TEXT NOT NULL,recipient TEXT NOT NULL,domain TEXT NOT NULL,profile_id TEXT NOT NULL,
 generation INTEGER NOT NULL CHECK(generation>0),revision INTEGER NOT NULL CHECK(revision>0),
 kind TEXT NOT NULL CHECK(kind IN('self','delegated')),ceremony_ref TEXT NOT NULL CHECK(length(ceremony_ref) BETWEEN 32 AND 128 AND ceremony_ref NOT GLOB '*[^A-Za-z0-9_-]*'),
 issued_ms INTEGER NOT NULL CHECK(issued_ms>=0),expires_ms INTEGER NOT NULL CHECK(expires_ms>issued_ms),
 read_allowed INTEGER NOT NULL DEFAULT 0 CHECK(read_allowed IN(0,1)),write_allowed INTEGER NOT NULL DEFAULT 0 CHECK(write_allowed IN(0,1) AND write_allowed<=read_allowed),
 import_allowed INTEGER NOT NULL DEFAULT 0 CHECK(import_allowed IN(0,1) AND import_allowed<=write_allowed),revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN(0,1)),
 PRIMARY KEY(owner,recipient,domain,profile_id),
 FOREIGN KEY(owner,recipient,domain) REFERENCES pcc_sensitive_authority(owner,recipient,domain)
);
CREATE TABLE pcc_sensitive_credential(
 owner TEXT NOT NULL,recipient TEXT NOT NULL,fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64 AND fingerprint NOT GLOB '*[^0-9a-f]*'),
 generation INTEGER NOT NULL CHECK(generation>0),public_key_cose TEXT NOT NULL CHECK(length(public_key_cose) BETWEEN 1 AND 4096),
 sign_count INTEGER NOT NULL CHECK(typeof(sign_count)='integer' AND sign_count BETWEEN 0 AND 4294967295),
 revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN(0,1)),credential_id TEXT NOT NULL CHECK(length(credential_id) BETWEEN 22 AND 1366 AND credential_id NOT GLOB '*[^A-Za-z0-9_-]*'),PRIMARY KEY(owner,recipient,fingerprint),UNIQUE(owner,recipient,credential_id)
);
CREATE TABLE pcc_sensitive_selection(
 owner TEXT NOT NULL,recipient TEXT NOT NULL,domain TEXT NOT NULL,session_id TEXT NOT NULL,profile_id TEXT NOT NULL,
 generation INTEGER NOT NULL CHECK(generation>0),revision INTEGER NOT NULL CHECK(revision>0),consent_revision INTEGER NOT NULL CHECK(consent_revision>0),
 expires_ms INTEGER NOT NULL CHECK(expires_ms>0),revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN(0,1)),
 PRIMARY KEY(owner,recipient,domain,session_id),
 FOREIGN KEY(owner,recipient,domain,profile_id) REFERENCES pcc_sensitive_consent(owner,recipient,domain,profile_id)
);
CREATE TABLE pcc_sensitive_challenge(
 id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 32 AND 128 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),
 challenge_hash TEXT NOT NULL UNIQUE CHECK(length(challenge_hash)=64 AND challenge_hash NOT GLOB '*[^0-9a-f]*'),
 owner TEXT NOT NULL,recipient TEXT NOT NULL,domain TEXT NOT NULL,profile_id TEXT NOT NULL,session_id TEXT NOT NULL,
 generation INTEGER NOT NULL CHECK(generation>0),policy_revision INTEGER NOT NULL CHECK(policy_revision>0),consent_revision INTEGER NOT NULL CHECK(consent_revision>0),selection_revision INTEGER NOT NULL CHECK(selection_revision>0),
 purpose TEXT NOT NULL CHECK(purpose IN('read','write','import','delete','consent','key-recovery')),
 issued_ms INTEGER NOT NULL CHECK(issued_ms>=0),expires_ms INTEGER NOT NULL CHECK(expires_ms-issued_ms BETWEEN 1 AND 120000),
 consumed_ms INTEGER CHECK(consumed_ms IS NULL OR (consumed_ms>=issued_ms AND consumed_ms<expires_ms)),fingerprint TEXT NOT NULL,
 FOREIGN KEY(owner,recipient,fingerprint) REFERENCES pcc_sensitive_credential(owner,recipient,fingerprint),
 FOREIGN KEY(owner,recipient,domain,profile_id) REFERENCES pcc_sensitive_consent(owner,recipient,domain,profile_id)
);
CREATE TABLE pcc_sensitive_stepup(
 id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 32 AND 128 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),
 challenge_id TEXT NOT NULL UNIQUE REFERENCES pcc_sensitive_challenge(id),
 owner TEXT NOT NULL,recipient TEXT NOT NULL,domain TEXT NOT NULL,profile_id TEXT NOT NULL,session_id TEXT NOT NULL,
 generation INTEGER NOT NULL CHECK(generation>0),policy_revision INTEGER NOT NULL CHECK(policy_revision>0),consent_revision INTEGER NOT NULL CHECK(consent_revision>0),selection_revision INTEGER NOT NULL CHECK(selection_revision>0),
 fingerprint TEXT NOT NULL,purpose TEXT NOT NULL CHECK(purpose IN('read','write','import','delete','consent','key-recovery')),uv INTEGER NOT NULL CHECK(uv=1),
 issued_ms INTEGER NOT NULL CHECK(issued_ms>=0),expires_ms INTEGER NOT NULL CHECK(expires_ms-issued_ms BETWEEN 1 AND 600000 AND (purpose NOT IN('delete','consent','key-recovery') OR expires_ms-issued_ms<=120000)),
 revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN(0,1)),
 FOREIGN KEY(owner,recipient,domain,profile_id) REFERENCES pcc_sensitive_consent(owner,recipient,domain,profile_id),
 FOREIGN KEY(owner,recipient,fingerprint) REFERENCES pcc_sensitive_credential(owner,recipient,fingerprint)
);

-- Transaction-local sentinel; a false pre/post condition aborts the entire D1 batch.
CREATE TABLE pcc_sensitive_batch_guard(id TEXT PRIMARY KEY,passed INTEGER NOT NULL CHECK(passed=1));

-- Retained per-profile key versions only; wellness root keys never enter D1.
CREATE TABLE pcc_sensitive_key_version(
 owner TEXT NOT NULL,recipient TEXT NOT NULL,domain TEXT NOT NULL,profile_id TEXT NOT NULL,
 generation INTEGER NOT NULL CHECK(generation>0),consent_revision INTEGER NOT NULL CHECK(consent_revision>0),key_version INTEGER NOT NULL CHECK(key_version>0),
 key_ref TEXT NOT NULL CHECK(length(key_ref) BETWEEN 1 AND 128 AND key_ref NOT GLOB '*[^A-Za-z0-9_-]*'),
 retained INTEGER NOT NULL CHECK(retained IN(0,1)),revoked INTEGER NOT NULL CHECK(revoked IN(0,1)),
 PRIMARY KEY(owner,recipient,domain,profile_id,generation,consent_revision,key_version),
 FOREIGN KEY(owner,recipient,domain,profile_id) REFERENCES pcc_sensitive_consent(owner,recipient,domain,profile_id)
);

-- One-use owner-attended bootstrap. A reserved ticket cannot be reissued
-- after loss of acknowledgement. Only a separately authorised plan can retry.
CREATE TABLE pcc_sensitive_enrolment(
 ticket_hash TEXT PRIMARY KEY CHECK(length(ticket_hash)=64 AND ticket_hash NOT GLOB '*[^0-9a-f]*'),
 challenge_hash TEXT NOT NULL UNIQUE CHECK(length(challenge_hash)=64 AND challenge_hash NOT GLOB '*[^0-9a-f]*'),
 challenge_id TEXT NOT NULL UNIQUE,owner TEXT NOT NULL,recipient TEXT NOT NULL,domain TEXT NOT NULL,profile_id TEXT NOT NULL CHECK(profile_id='self'),
 session_id TEXT NOT NULL,generation INTEGER NOT NULL CHECK(generation>0),policy_revision INTEGER NOT NULL CHECK(policy_revision>0),
 plan_digest TEXT NOT NULL CHECK(length(plan_digest)=64 AND plan_digest NOT GLOB '*[^0-9a-f]*'),
 issued_ms INTEGER NOT NULL CHECK(issued_ms>=0),expires_ms INTEGER NOT NULL CHECK(expires_ms-issued_ms BETWEEN 1 AND 120000),
 consumed_ms INTEGER CHECK(consumed_ms IS NULL OR consumed_ms>=issued_ms AND consumed_ms<expires_ms),
 fingerprint TEXT CHECK(fingerprint IS NULL OR length(fingerprint)=64 AND fingerprint NOT GLOB '*[^0-9a-f]*'),
 CHECK((consumed_ms IS NULL)=(fingerprint IS NULL)),
 FOREIGN KEY(owner,recipient,domain) REFERENCES pcc_sensitive_authority(owner,recipient,domain)
);
CREATE TRIGGER pcc_sensitive_enrolment_no_delete BEFORE DELETE ON pcc_sensitive_enrolment BEGIN SELECT RAISE(ABORT,'retained enrolment'); END;
CREATE TRIGGER pcc_sensitive_enrolment_terminal BEFORE UPDATE ON pcc_sensitive_enrolment WHEN OLD.consumed_ms IS NOT NULL BEGIN SELECT RAISE(ABORT,'retained enrolment'); END;

-- One primary-sensitive attempt ledger across Wellness/Pacer and documents.
-- Only opaque scope, keyed command fingerprint and bounded terminal receipt.
CREATE TABLE pcc_sensitive_attempt(
 owner TEXT NOT NULL,recipient TEXT NOT NULL,domain TEXT NOT NULL CHECK(domain IN('wellness','documents')),profile_id TEXT NOT NULL,
 generation INTEGER NOT NULL CHECK(generation>0),consent_revision INTEGER NOT NULL CHECK(consent_revision>0),selection_revision INTEGER NOT NULL CHECK(selection_revision>0),
 grant_id TEXT NOT NULL REFERENCES pcc_sensitive_stepup(id),purpose TEXT NOT NULL CHECK(purpose IN('write','import','delete','key-recovery')),
 idem_key TEXT NOT NULL CHECK(length(idem_key) BETWEEN 1 AND 128 AND idem_key NOT GLOB '*[^A-Za-z0-9_-]*'),
 command_hmac TEXT NOT NULL CHECK(length(command_hmac)=64 AND command_hmac NOT GLOB '*[^0-9a-f]*'),
 mutation_epoch INTEGER NOT NULL CHECK(typeof(mutation_epoch)='integer' AND mutation_epoch BETWEEN 0 AND 9007199254740990),
 state TEXT NOT NULL CHECK(state IN('open','committed')),receipt_json TEXT CHECK(receipt_json IS NULL OR json_valid(receipt_json) AND length(CAST(receipt_json AS BLOB))<=2048),
 CHECK((state='open')=(receipt_json IS NULL)),PRIMARY KEY(owner,recipient,idem_key),
 FOREIGN KEY(owner,recipient,domain,profile_id) REFERENCES pcc_sensitive_consent(owner,recipient,domain,profile_id)
);
CREATE UNIQUE INDEX pcc_sensitive_one_open ON pcc_sensitive_attempt(owner) WHERE state='open';
CREATE UNIQUE INDEX pcc_sensitive_one_destructive ON pcc_sensitive_attempt(grant_id) WHERE purpose IN('delete','key-recovery');
CREATE TRIGGER pcc_sensitive_attempt_no_delete BEFORE DELETE ON pcc_sensitive_attempt BEGIN SELECT RAISE(ABORT,'retained attempt'); END;
CREATE TRIGGER pcc_sensitive_attempt_terminal BEFORE UPDATE ON pcc_sensitive_attempt
 WHEN OLD.state<>'open' OR NEW.state<>'committed' OR OLD.owner<>NEW.owner OR OLD.recipient<>NEW.recipient OR OLD.domain<>NEW.domain OR OLD.profile_id<>NEW.profile_id OR OLD.generation<>NEW.generation OR OLD.consent_revision<>NEW.consent_revision OR OLD.selection_revision<>NEW.selection_revision OR OLD.grant_id<>NEW.grant_id OR OLD.purpose<>NEW.purpose OR OLD.idem_key<>NEW.idem_key OR OLD.command_hmac<>NEW.command_hmac OR OLD.mutation_epoch<>NEW.mutation_epoch
 BEGIN SELECT RAISE(ABORT,'retained attempt'); END;
-- A key change always invalidates already captured authority, even if the
-- affected key did not encrypt the current row. Retired refs are never reused.
CREATE TRIGGER pcc_sensitive_key_retire_epoch AFTER UPDATE ON pcc_sensitive_key_version
 BEGIN UPDATE pcc_sensitive_authority SET mutation_epoch=mutation_epoch+1 WHERE owner=NEW.owner AND recipient=NEW.recipient AND domain=NEW.domain AND generation=NEW.generation; END;
CREATE TRIGGER pcc_sensitive_key_no_delete BEFORE DELETE ON pcc_sensitive_key_version BEGIN SELECT RAISE(ABORT,'retained key'); END;
CREATE TRIGGER pcc_sensitive_key_immutable BEFORE UPDATE ON pcc_sensitive_key_version
 WHEN OLD.owner<>NEW.owner OR OLD.recipient<>NEW.recipient OR OLD.domain<>NEW.domain OR OLD.profile_id<>NEW.profile_id OR OLD.generation<>NEW.generation OR OLD.consent_revision<>NEW.consent_revision OR OLD.key_version<>NEW.key_version OR OLD.key_ref<>NEW.key_ref OR OLD.revoked>NEW.revoked OR OLD.retained<NEW.retained
 BEGIN SELECT RAISE(ABORT,'retained key'); END;

CREATE UNIQUE INDEX pcc_sensitive_key_ref ON pcc_sensitive_key_version(owner,recipient,domain,profile_id,generation,key_ref);
CREATE TABLE pcc_sensitive_document_keyring(
 owner TEXT NOT NULL,recipient TEXT NOT NULL,profile_id TEXT NOT NULL CHECK(profile_id='self'),generation INTEGER NOT NULL,consent_revision INTEGER NOT NULL,key_version INTEGER NOT NULL,key_ref TEXT NOT NULL,
 wrapped_json TEXT NOT NULL CHECK(json_valid(wrapped_json) AND length(CAST(wrapped_json AS BLOB))<=512),
 PRIMARY KEY(owner,recipient,profile_id,generation,key_ref),UNIQUE(owner,recipient,profile_id,generation,key_version)
);
CREATE TRIGGER pcc_sensitive_document_keyring_immutable BEFORE UPDATE ON pcc_sensitive_document_keyring BEGIN SELECT RAISE(ABORT,'retained wrapped key'); END;
CREATE TRIGGER pcc_sensitive_document_keyring_no_delete BEFORE DELETE ON pcc_sensitive_document_keyring BEGIN SELECT RAISE(ABORT,'retained wrapped key'); END;
CREATE TABLE pcc_sensitive_note_allocation(
 allocation_id TEXT PRIMARY KEY,note_id TEXT NOT NULL UNIQUE,owner TEXT NOT NULL,recipient TEXT NOT NULL,profile_id TEXT NOT NULL CHECK(profile_id='self'),
 generation INTEGER NOT NULL,consent_revision INTEGER NOT NULL,selection_revision INTEGER NOT NULL,grant_id TEXT NOT NULL REFERENCES pcc_sensitive_stepup(id),key_ref TEXT NOT NULL,
 expires_ms INTEGER NOT NULL CHECK(expires_ms>0),used INTEGER NOT NULL DEFAULT 0 CHECK(used IN(0,1)),task_id TEXT CHECK(task_id IS NULL OR length(task_id) BETWEEN 1 AND 128 AND task_id NOT GLOB '*[^A-Za-z0-9_-]*')
);
CREATE TRIGGER pcc_sensitive_note_allocation_no_delete BEFORE DELETE ON pcc_sensitive_note_allocation BEGIN SELECT RAISE(ABORT,'retained allocation'); END;
CREATE TRIGGER pcc_sensitive_note_allocation_used BEFORE UPDATE ON pcc_sensitive_note_allocation WHEN OLD.used=1 OR NEW.used<>1 OR OLD.allocation_id<>NEW.allocation_id OR OLD.note_id<>NEW.note_id OR OLD.owner<>NEW.owner OR OLD.recipient<>NEW.recipient OR OLD.profile_id<>NEW.profile_id OR OLD.generation<>NEW.generation OR OLD.consent_revision<>NEW.consent_revision OR OLD.selection_revision<>NEW.selection_revision OR OLD.grant_id<>NEW.grant_id OR OLD.key_ref<>NEW.key_ref OR OLD.expires_ms<>NEW.expires_ms OR OLD.task_id IS NOT NEW.task_id BEGIN SELECT RAISE(ABORT,'retained allocation'); END;

-- Data epoch is profile-specific, distinct from authority/receipt mutation epoch.
CREATE TABLE pcc_sensitive_health_epoch(
 owner TEXT NOT NULL,recipient TEXT NOT NULL,profile_id TEXT NOT NULL,generation INTEGER NOT NULL CHECK(generation>0),
 data_epoch INTEGER NOT NULL CHECK(typeof(data_epoch)='integer' AND data_epoch BETWEEN 0 AND 9007199254740991),
 PRIMARY KEY(owner,recipient,profile_id,generation)
);
CREATE TABLE pcc_sensitive_import_scope(
 id TEXT PRIMARY KEY,grant_id TEXT NOT NULL UNIQUE REFERENCES pcc_sensitive_stepup(id),owner TEXT NOT NULL,recipient TEXT NOT NULL,profile_id TEXT NOT NULL,
 generation INTEGER NOT NULL,consent_revision INTEGER NOT NULL,selection_revision INTEGER NOT NULL,
 zone TEXT NOT NULL CHECK(length(zone) BETWEEN 1 AND 80),from_day TEXT NOT NULL,to_day TEXT NOT NULL CHECK(from_day<=to_day),
 expires_ms INTEGER NOT NULL CHECK(expires_ms>0)
);
CREATE TRIGGER pcc_sensitive_import_scope_immutable BEFORE UPDATE ON pcc_sensitive_import_scope BEGIN SELECT RAISE(ABORT,'retained import scope'); END;
CREATE TRIGGER pcc_sensitive_import_scope_no_delete BEFORE DELETE ON pcc_sensitive_import_scope BEGIN SELECT RAISE(ABORT,'retained import scope'); END;

-- Link metadata only. Ciphertext remains in the existing note_source.
CREATE TABLE pcc_sensitive_task_note_link(
 owner TEXT NOT NULL,recipient TEXT NOT NULL,generation INTEGER NOT NULL CHECK(generation>0),task_id TEXT NOT NULL CHECK(length(task_id) BETWEEN 1 AND 128 AND task_id NOT GLOB '*[^A-Za-z0-9_-]*'),
 note_id TEXT NOT NULL,active INTEGER NOT NULL CHECK(active IN(0,1)),
 PRIMARY KEY(owner,note_id)
);
CREATE UNIQUE INDEX pcc_sensitive_one_task_note ON pcc_sensitive_task_note_link(owner,recipient,generation,task_id) WHERE active=1;
CREATE TRIGGER pcc_sensitive_task_link_no_delete BEFORE DELETE ON pcc_sensitive_task_note_link BEGIN SELECT RAISE(ABORT,'retained task note'); END;
CREATE TRIGGER pcc_sensitive_task_link_terminal BEFORE UPDATE ON pcc_sensitive_task_note_link WHEN OLD.active<>1 OR NEW.active<>0 OR OLD.owner<>NEW.owner OR OLD.recipient<>NEW.recipient OR OLD.generation<>NEW.generation OR OLD.task_id<>NEW.task_id OR OLD.note_id<>NEW.note_id BEGIN SELECT RAISE(ABORT,'retained task note'); END;

-- Proposed additive table only. S07 allocates migration after shared health-medical
-- attempt/receipt/retention constraints and sensitive consent/key custody review.
CREATE TABLE health_medical_record(
 owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 128 AND owner_id NOT GLOB '*[^A-Za-z0-9_-]*'),
 recipient TEXT NOT NULL CHECK(length(recipient) BETWEEN 1 AND 128 AND recipient NOT GLOB '*[^A-Za-z0-9_-]*'),
 profile_id TEXT NOT NULL CHECK(length(profile_id) BETWEEN 1 AND 128 AND profile_id NOT GLOB '*[^A-Za-z0-9_-]*'),
 kind TEXT NOT NULL CHECK(kind IN('ailments','medicines')),
 id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 128 AND id NOT GLOB '*[^A-Za-z0-9_-]*' AND id NOT IN('write-status','create-target','reconcile')),
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740990),
 deleted INTEGER NOT NULL CHECK(deleted IN(0,1)),
 key_ref TEXT,
 ciphertext TEXT,
 PRIMARY KEY(owner_id,recipient,profile_id,kind,id),
 CHECK((deleted=1 AND key_ref IS NULL AND ciphertext IS NULL) OR (deleted=0 AND typeof(key_ref)='text' AND length(key_ref) BETWEEN 1 AND 128 AND key_ref NOT GLOB '*[^A-Za-z0-9_-]*' AND typeof(ciphertext)='text' AND length(ciphertext) BETWEEN 39 AND 5500 AND ciphertext NOT GLOB '*[^A-Za-z0-9_-]*'))
);

CREATE TABLE pcc_sensitive_medical_allocation(
 allocation_id TEXT PRIMARY KEY,id TEXT NOT NULL UNIQUE,owner TEXT NOT NULL,recipient TEXT NOT NULL,profile_id TEXT NOT NULL,generation INTEGER NOT NULL,
 consent_revision INTEGER NOT NULL,selection_revision INTEGER NOT NULL,grant_id TEXT NOT NULL REFERENCES pcc_sensitive_stepup(id),kind TEXT NOT NULL CHECK(kind IN('ailments','medicines')),
 expires_ms INTEGER NOT NULL CHECK(expires_ms>0),used INTEGER NOT NULL DEFAULT 0 CHECK(used IN(0,1))
);
CREATE TRIGGER pcc_sensitive_medical_allocation_no_delete BEFORE DELETE ON pcc_sensitive_medical_allocation BEGIN SELECT RAISE(ABORT,'retained allocation'); END;
CREATE TRIGGER pcc_sensitive_medical_allocation_terminal BEFORE UPDATE ON pcc_sensitive_medical_allocation WHEN OLD.used<>0 OR NEW.used<>1 OR OLD.allocation_id<>NEW.allocation_id OR OLD.id<>NEW.id OR OLD.owner<>NEW.owner OR OLD.recipient<>NEW.recipient OR OLD.profile_id<>NEW.profile_id OR OLD.generation<>NEW.generation OR OLD.consent_revision<>NEW.consent_revision OR OLD.selection_revision<>NEW.selection_revision OR OLD.grant_id<>NEW.grant_id OR OLD.kind<>NEW.kind OR OLD.expires_ms<>NEW.expires_ms BEGIN SELECT RAISE(ABORT,'retained allocation'); END;
CREATE TRIGGER health_medical_no_delete BEFORE DELETE ON health_medical_record BEGIN SELECT RAISE(ABORT,'retained medical record'); END;
CREATE TRIGGER health_medical_terminal BEFORE UPDATE ON health_medical_record WHEN OLD.deleted<>0 OR NEW.revision<>OLD.revision+1 OR OLD.owner_id<>NEW.owner_id OR OLD.recipient<>NEW.recipient OR OLD.profile_id<>NEW.profile_id OR OLD.kind<>NEW.kind OR OLD.id<>NEW.id BEGIN SELECT RAISE(ABORT,'retained medical record'); END;
