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
