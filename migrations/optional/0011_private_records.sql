-- Optional, applied only by the owner: private notes and prompts, later task notes.
-- Title, body, tags and pin exist only inside sealed, as ciphertext. The key is
-- a Worker secret and never reaches this database.
-- A deleted record keeps its id, revision and times, never its content, so a
-- late duplicate of an earlier write cannot bring it back.
CREATE TABLE private_record(
 owner TEXT NOT NULL REFERENCES app_owner_scope(owner),
 kind TEXT NOT NULL CHECK(kind IN('note','prompt','task-note')),
 id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 128 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),
 revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 created_at INTEGER NOT NULL CHECK(created_at>0),
 updated_at INTEGER NOT NULL CHECK(updated_at>=created_at),
 deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN(0,1)),
 write_key TEXT NOT NULL CHECK(length(write_key) BETWEEN 1 AND 128 AND write_key NOT GLOB '*[^A-Za-z0-9_-]*'),
 sealed TEXT CHECK(CASE WHEN deleted=1 THEN sealed IS NULL ELSE sealed IS NOT NULL AND length(sealed) BETWEEN 40 AND 100000 AND sealed GLOB 'pcc1.*' END),
 PRIMARY KEY(owner,kind,id)
) STRICT;
