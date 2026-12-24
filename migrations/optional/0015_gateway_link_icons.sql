-- Optional, applied only by the owner: needs approval and a backup.
-- Additive: small pictures for application links, kept apart from the directory
-- rows so the directory digest, revisions and receipts are unchanged. "data" is
-- base64 of a PNG, ICO or WebP of at most 8 KiB, checked again by the Worker.
CREATE TABLE gateway_link_icon(
 owner TEXT NOT NULL CHECK(length(owner) BETWEEN 1 AND 128),
 link_id TEXT NOT NULL CHECK(length(link_id) BETWEEN 1 AND 128),
 media TEXT NOT NULL CHECK(media IN('image/png','image/x-icon','image/webp')),
 data TEXT NOT NULL CHECK(length(data) BETWEEN 28 AND 10924),
 PRIMARY KEY(owner,link_id)
) STRICT;
