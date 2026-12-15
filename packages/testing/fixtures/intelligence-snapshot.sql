-- Isolated proposal only. One independently admitted current snapshot per owner.
-- The expected digest and version MUST come from independent current authority,
-- never from the row being read. No writer, live migration or default grant.
CREATE TABLE intelligence_snapshot(
 owner_scope TEXT PRIMARY KEY NOT NULL CHECK(typeof(owner_scope)='text' AND instr(owner_scope,char(0))=0 AND length(CAST(owner_scope AS BLOB)) BETWEEN 1 AND 128 AND owner_scope NOT GLOB '*[^A-Za-z0-9_-]*'),
 authority_epoch INTEGER NOT NULL CHECK(typeof(authority_epoch)='integer' AND authority_epoch BETWEEN 1 AND 9007199254740991),
 purge_epoch INTEGER NOT NULL CHECK(typeof(purge_epoch)='integer' AND purge_epoch BETWEEN 1 AND 9007199254740991),
 recovery_epoch INTEGER NOT NULL CHECK(typeof(recovery_epoch)='integer' AND recovery_epoch BETWEEN 1 AND 9007199254740991),
 state_revision INTEGER NOT NULL CHECK(typeof(state_revision)='integer' AND state_revision BETWEEN 1 AND 9007199254740991),
 snapshot_json TEXT NOT NULL CHECK(typeof(snapshot_json)='text' AND length(CAST(snapshot_json AS BLOB)) BETWEEN 1 AND 98304 AND json_valid(snapshot_json)),
 admitted_snapshot_digest TEXT NOT NULL CHECK(typeof(admitted_snapshot_digest)='text' AND instr(admitted_snapshot_digest,char(0))=0 AND length(CAST(admitted_snapshot_digest AS BLOB))=64 AND admitted_snapshot_digest NOT GLOB '*[^a-f0-9]*')
);
