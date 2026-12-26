-- Optional, applied only by the owner: needs approval and a backup.
-- Additive: one row per 07:00 or 18:00 IST task email, so a retried or repeated
-- scheduler call sends nothing. It holds no task text or address.
CREATE TABLE pcc_task_email_slot(
 slot TEXT PRIMARY KEY CHECK(slot GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]-07' OR slot GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]-18'),
 claimed_ms INTEGER NOT NULL CHECK(typeof(claimed_ms)='integer' AND claimed_ms>=0)
) STRICT;
