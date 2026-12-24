-- Optional, applied only by the owner: a second trusted computer.
-- One row per invited browser. It never holds a link, a cookie or a readable name:
-- only SHA-256 hashes of random values, and the name as ciphertext under the
-- existing sign-in key. The owner's own sign-in never reads this table.
-- A row is waiting (link_hash set), in use (secret_hash set) or cancelled (neither).
CREATE TABLE auth_remembered_browser(
 id TEXT PRIMARY KEY CHECK(length(id)=32 AND id NOT GLOB '*[^a-f0-9]*'),
 owner TEXT NOT NULL CHECK(length(owner) BETWEEN 1 AND 128),
 epoch INTEGER NOT NULL CHECK(epoch>0),
 sealed_name TEXT NOT NULL CHECK(length(sealed_name) BETWEEN 56 AND 1024 AND sealed_name NOT GLOB '*[^a-f0-9]*'),
 link_hash TEXT UNIQUE CHECK(length(link_hash)=64 AND link_hash NOT GLOB '*[^a-f0-9]*'),
 link_expires_at INTEGER NOT NULL,
 secret_hash TEXT UNIQUE CHECK(length(secret_hash)=64 AND secret_hash NOT GLOB '*[^a-f0-9]*'),
 previous_hash TEXT CHECK(length(previous_hash)=64 AND previous_hash NOT GLOB '*[^a-f0-9]*'),
 rotated_at INTEGER,
 expires_at INTEGER,
 created_at INTEGER NOT NULL CHECK(created_at>0),
 last_used_at INTEGER,
 cancelled_at INTEGER,
 cancel_reason TEXT CHECK(cancel_reason IN('owner','signed-out','copied')),
 CHECK(link_expires_at-created_at=3600000),
 CHECK((cancelled_at IS NULL)=(cancel_reason IS NULL)),
 CHECK((rotated_at IS NULL)=(expires_at IS NULL) AND (rotated_at IS NULL)=(last_used_at IS NULL)),
 CHECK(rotated_at IS NULL OR expires_at-rotated_at BETWEEN 1 AND 15552000000),
 CHECK(CASE WHEN cancelled_at IS NOT NULL THEN link_hash IS NULL AND secret_hash IS NULL AND previous_hash IS NULL
  WHEN link_hash IS NOT NULL THEN secret_hash IS NULL AND previous_hash IS NULL AND rotated_at IS NULL
  ELSE secret_hash IS NOT NULL AND rotated_at IS NOT NULL END)
) STRICT;
