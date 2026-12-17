-- Test-only v2 public metadata primary relation. Never a production migration.
CREATE TABLE intelligence_v2_snapshot(
 owner TEXT NOT NULL,recipient TEXT NOT NULL,recovery_epoch INTEGER NOT NULL CHECK(recovery_epoch>0),
 key TEXT NOT NULL CHECK(key IN('pib','un-geneva','arxiv-ai','arxiv-se','nist-it','calendar')),
 digest TEXT NOT NULL CHECK(length(digest)=64 AND digest NOT GLOB '*[^a-f0-9]*'),
 source_revision INTEGER NOT NULL CHECK(source_revision>0),purge_epoch INTEGER NOT NULL CHECK(purge_epoch>0),state_revision INTEGER NOT NULL CHECK(state_revision>0),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json) AND length(CAST(snapshot_json AS BLOB))<=CASE WHEN key='calendar' THEN 32768 ELSE 8192 END),
 PRIMARY KEY(owner,recipient,key)
);
