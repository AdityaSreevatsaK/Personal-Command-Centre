-- Synthetic proposed table only. S01 owns actual migration and encryption/visibility policy.
CREATE TABLE gateway_directory_rows (
 owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 128),
 id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
 kind TEXT NOT NULL CHECK(kind IN ('category','link')),
 visibility TEXT NOT NULL CHECK(visibility IN ('approved','blocked')),
 label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 120),
 sort_order INTEGER NOT NULL CHECK(sort_order BETWEEN 0 AND 9999),
 revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 category_id TEXT,
 destination TEXT,
 PRIMARY KEY(owner_id,id),
 FOREIGN KEY(owner_id,category_id) REFERENCES gateway_directory_rows(owner_id,id) ON DELETE RESTRICT,
 CHECK((kind='category' AND category_id IS NULL AND destination IS NULL) OR
       (kind='link' AND category_id IS NOT NULL AND length(category_id) BETWEEN 1 AND 128 AND destination IS NOT NULL AND length(destination) BETWEEN 1 AND 2048))
) STRICT;
