-- PROPOSED, not numbered and not applied. Tables for the encrypted Wellness page.
-- Additive only: no existing table is read, changed or copied, and nothing is seeded.
-- "sealed" holds ciphertext from apps/api/src/core/private-records.ts. Readable here:
-- the owner id, random profile and record ids, the profile position, the record type,
-- the calendar month of daily records, revisions, sizes, and random write keys with times.
CREATE TABLE wellness_profile(
 owner TEXT NOT NULL,
 id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 60),
 slot INTEGER NOT NULL CHECK(slot IN(1,2)),
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>0),
 sealed TEXT NOT NULL CHECK(length(sealed) BETWEEN 40 AND 2048),
 PRIMARY KEY(owner,id),
 UNIQUE(owner,slot)
) WITHOUT ROWID;
CREATE TABLE wellness_record(
 owner TEXT NOT NULL,
 profile TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN('health-day','health-condition','health-medicine')),
 id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 60 AND (kind<>'health-day' OR id GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]')),
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>0),
 sealed TEXT NOT NULL CHECK(length(sealed) BETWEEN 40 AND 16384),
 PRIMARY KEY(owner,profile,kind,id),
 FOREIGN KEY(owner,profile) REFERENCES wellness_profile(owner,id)
);
-- One row per write key, inserted in the same transaction as its change. The CHECK on
-- "ok" makes that transaction fail when the session, revision or limits do not hold.
-- A "void" row closes the key of an unconfirmed write, so it can never apply later.
CREATE TABLE wellness_receipt(
 owner TEXT NOT NULL,
 write_key TEXT NOT NULL CHECK(length(write_key) BETWEEN 1 AND 128),
 state TEXT NOT NULL CHECK(state IN('saved','void')),
 ok INTEGER NOT NULL CHECK(ok=1),
 created_at_ms INTEGER NOT NULL CHECK(typeof(created_at_ms)='integer' AND created_at_ms>0),
 PRIMARY KEY(owner,write_key)
) WITHOUT ROWID;
