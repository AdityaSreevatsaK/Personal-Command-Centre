-- Inactive core fixture: current independent quota evidence, bounded scope and
-- durable one-use scan reservation. No separate owner-wide mutation barrier.
CREATE TABLE pcc_scheduler_quota(
 owner TEXT NOT NULL, recipient TEXT NOT NULL, policy_revision INTEGER NOT NULL CHECK(policy_revision>0), quota_revision INTEGER NOT NULL CHECK(quota_revision>0),
 observed_ms INTEGER NOT NULL CHECK(observed_ms>=0), expires_ms INTEGER NOT NULL CHECK(expires_ms>observed_ms),
 remaining_queries INTEGER NOT NULL CHECK(remaining_queries>=0), remaining_reads INTEGER NOT NULL CHECK(remaining_reads>=0), remaining_writes INTEGER NOT NULL CHECK(remaining_writes>=0), remaining_calls INTEGER NOT NULL CHECK(remaining_calls>=0),
 daily_queries INTEGER NOT NULL CHECK(daily_queries>=0), daily_reads INTEGER NOT NULL CHECK(daily_reads>=0), daily_writes INTEGER NOT NULL CHECK(daily_writes>=0), daily_calls INTEGER NOT NULL CHECK(daily_calls>=0), PRIMARY KEY(owner,recipient)
);
CREATE TABLE pcc_scheduler_tick(
 ticket TEXT PRIMARY KEY CHECK(length(CAST(ticket AS BLOB)) BETWEEN 1 AND 128 AND instr(ticket,char(0))=0 AND ticket NOT GLOB '*[^A-Za-z0-9_-]*'),
 owner TEXT NOT NULL, recipient TEXT NOT NULL, authority_epoch INTEGER NOT NULL CHECK(authority_epoch>0), recovery_epoch INTEGER NOT NULL CHECK(recovery_epoch>0), config_revision INTEGER NOT NULL CHECK(config_revision>0),
 policy_revision INTEGER NOT NULL CHECK(policy_revision>0), quota_revision INTEGER NOT NULL CHECK(quota_revision>0), proof_id TEXT NOT NULL,
 expires_ms INTEGER NOT NULL CHECK(expires_ms>0), state TEXT NOT NULL CHECK(state IN('scanned','held','settled','expired')),
 scan_queries INTEGER NOT NULL CHECK(scan_queries=4), scan_reads INTEGER NOT NULL CHECK(scan_reads=30), scan_writes INTEGER NOT NULL CHECK(scan_writes=6), scan_calls INTEGER NOT NULL CHECK(scan_calls=0),
 job_key TEXT REFERENCES pcc_automation_job(record_key), occurrence_key TEXT REFERENCES tx_occurrence(record_key),
 CHECK((state IN('scanned','expired') AND job_key IS NULL AND occurrence_key IS NULL) OR (state IN('held','settled') AND job_key IS NOT NULL AND occurrence_key IS NOT NULL))
);
