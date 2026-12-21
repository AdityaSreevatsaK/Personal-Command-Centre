-- Reconstructible public metadata cache only. No private records, grants or receipts.
-- One global source row bounds outbound acquisition across sessions/isolates.
CREATE TABLE pcc_public_news_cache(
 source TEXT PRIMARY KEY CHECK(source IN('un-geneva','arxiv-ai')),
 attempted_ms INTEGER NOT NULL CHECK(typeof(attempted_ms)='integer' AND attempted_ms>=0),
 next_ms INTEGER NOT NULL CHECK(typeof(next_ms)='integer' AND next_ms=attempted_ms+21600000),
 snapshot_json TEXT CHECK(snapshot_json IS NULL OR (json_valid(snapshot_json) AND length(CAST(snapshot_json AS BLOB))<=8192))
);
