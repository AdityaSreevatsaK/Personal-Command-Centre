-- PROPOSED, NOT APPLIED. Assign a number at merge; needs owner approval and a backup.
-- Additive: the public headline cache with a four-hour waiting period. The six-hour
-- table stays untouched, so removing the scheduler token returns to it.
CREATE TABLE pcc_public_news_cache_4h(
 source TEXT PRIMARY KEY CHECK(source IN('ht-india','ht-world','ht-technology')),
 attempted_ms INTEGER NOT NULL CHECK(typeof(attempted_ms)='integer' AND attempted_ms>=0),
 next_ms INTEGER NOT NULL CHECK(typeof(next_ms)='integer' AND next_ms=attempted_ms+14400000),
 snapshot_json TEXT CHECK(snapshot_json IS NULL OR (json_valid(snapshot_json) AND length(CAST(snapshot_json AS BLOB))<=8192))
);
-- Carry over saved headlines so the News page is not empty at the switch.
INSERT INTO pcc_public_news_cache_4h(source,attempted_ms,next_ms,snapshot_json)
 SELECT source,attempted_ms,attempted_ms+14400000,snapshot_json FROM pcc_public_news_cache
 WHERE source IN('ht-india','ht-world','ht-technology');
