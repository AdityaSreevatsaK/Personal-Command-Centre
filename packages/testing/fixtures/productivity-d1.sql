-- Add only to the isolated synthetic productivity-storage.sql fixture, never a production migration.
-- A false assertion aborts a D1 batch through CHECK; both markers are removed on success.
CREATE TABLE tx_batch_guard(id INTEGER PRIMARY KEY CHECK(id IN(1,2)),ok INTEGER NOT NULL CHECK(ok=1));
