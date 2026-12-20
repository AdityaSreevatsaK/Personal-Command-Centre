-- Additive empty domain storage for the existing hosted synthetic pilot.
-- No authority, credential mirror, records, grants, policy or mutation activation.
-- Retention rows require an independently approved current authority; an empty
-- database does not constitute proof of absence or permission to read/write.
CREATE TABLE tx_retention(source_key TEXT NOT NULL,owner TEXT NOT NULL,recipient TEXT NOT NULL,recovery_epoch INTEGER NOT NULL,allowed INTEGER NOT NULL CHECK(allowed IN(0,1)), PRIMARY KEY(source_key,owner,recipient));
CREATE TABLE tx_source(source_key TEXT PRIMARY KEY,owner TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN('task','goal','health','finance','note','gateway-shortcuts','intelligence-v2')),id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),generation INTEGER CHECK(generation>=0),payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=65536),UNIQUE(owner,kind,id),CHECK(kind='intelligence-v2' OR NOT (CASE WHEN json_valid(source_key) THEN json_extract(source_key,'$[1]') IS 'intelligence-v2' ELSE 0 END)),CHECK(kind<>'intelligence-v2' OR COALESCE((id IS 'inventory' AND generation IS NULL AND typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991 AND source_key IS json_array(owner,'intelligence-v2','inventory') AND payload IS json_object('kind','intelligence-v2','targetId','inventory','revision',revision)),0)),CHECK(kind<>'gateway-shortcuts' OR COALESCE((id IS 'preferences' AND generation IS NULL AND typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991 AND source_key IS json_array(owner,'gateway-shortcuts','preferences') AND payload IS json_object('kind','gateway-shortcuts','targetId','preferences','revision',revision)),0)),CHECK(kind<>'finance' OR (id='ledger' AND generation IS NULL AND source_key=json_array(owner,'finance','ledger') AND payload=json_object('kind','finance','targetId','ledger','revision',revision))),CHECK(kind<>'note' OR ((typeof(id)='text' AND length(CAST(id AS BLOB)) BETWEEN 1 AND 128 AND instr(id,char(0))=0 AND id NOT GLOB '*[^A-Za-z0-9_-]*') AND id NOT IN('write-status','reconcile','create-target') AND generation IS NULL AND source_key=json_array(owner,'note',id) AND payload=json_object('kind','note','targetId',id,'revision',revision))));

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

CREATE TABLE intelligence_v2_snapshot(
 owner TEXT NOT NULL,recipient TEXT NOT NULL,recovery_epoch INTEGER NOT NULL CHECK(recovery_epoch>0),
 key TEXT NOT NULL CHECK(key IN('pib','un-geneva','arxiv-ai','arxiv-se','nist-it','calendar')),
 digest TEXT NOT NULL CHECK(length(digest)=64 AND digest NOT GLOB '*[^a-f0-9]*'),
 source_revision INTEGER NOT NULL CHECK(source_revision>0),purge_epoch INTEGER NOT NULL CHECK(purge_epoch>0),state_revision INTEGER NOT NULL CHECK(state_revision>0),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json) AND length(CAST(snapshot_json AS BLOB))<=CASE WHEN key='calendar' THEN 32768 ELSE 8192 END),
 PRIMARY KEY(owner,recipient,key)
);

