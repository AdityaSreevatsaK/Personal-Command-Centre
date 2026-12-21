-- Preserve all existing public-cache rows and throttle timestamps; only widen
-- the reviewed source allowlist. Run as one reviewed D1 migration, no private tables.
CREATE TABLE pcc_public_news_cache_next(
 source TEXT PRIMARY KEY CHECK(source IN('un-geneva','arxiv-ai','ht-india','ht-world','ht-technology')),
 attempted_ms INTEGER NOT NULL CHECK(typeof(attempted_ms)='integer' AND attempted_ms>=0),
 next_ms INTEGER NOT NULL CHECK(typeof(next_ms)='integer' AND next_ms=attempted_ms+21600000),
 snapshot_json TEXT CHECK(snapshot_json IS NULL OR (json_valid(snapshot_json) AND length(CAST(snapshot_json AS BLOB))<=8192))
);
INSERT INTO pcc_public_news_cache_next(source,attempted_ms,next_ms,snapshot_json)
 SELECT source,attempted_ms,next_ms,snapshot_json FROM pcc_public_news_cache;
DROP TABLE pcc_public_news_cache;
ALTER TABLE pcc_public_news_cache_next RENAME TO pcc_public_news_cache;
