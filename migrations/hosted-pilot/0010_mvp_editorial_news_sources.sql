-- Widen only the existing reconstructible public headline cache.
-- Retain inactive arXiv and UN rows and reservations; inherit cooldowns for their replacements.
CREATE TABLE pcc_public_news_cache_next(
 source TEXT PRIMARY KEY CHECK(source IN('un-geneva','arxiv-ai','ht-india','ht-world','ht-technology','ht-business','nist-it')),
 attempted_ms INTEGER NOT NULL CHECK(typeof(attempted_ms)='integer' AND attempted_ms>=0),
 next_ms INTEGER NOT NULL CHECK(typeof(next_ms)='integer' AND next_ms=attempted_ms+21600000),
 snapshot_json TEXT CHECK(snapshot_json IS NULL OR (json_valid(snapshot_json) AND length(CAST(snapshot_json AS BLOB))<=8192))
);
INSERT INTO pcc_public_news_cache_next(source,attempted_ms,next_ms,snapshot_json)
 SELECT source,attempted_ms,next_ms,snapshot_json FROM pcc_public_news_cache;
INSERT INTO pcc_public_news_cache_next(source,attempted_ms,next_ms,snapshot_json)
 SELECT CASE source WHEN 'arxiv-ai' THEN 'ht-business' ELSE 'nist-it' END,attempted_ms,next_ms,NULL FROM pcc_public_news_cache WHERE source IN('arxiv-ai','un-geneva');
DROP TABLE pcc_public_news_cache;
ALTER TABLE pcc_public_news_cache_next RENAME TO pcc_public_news_cache;
-- Retired rows are historical only. Prevent a prior deployment from acquiring
-- a new retired-source lease after the transactional cooldown transfer.
CREATE TRIGGER pcc_public_news_retired_insert BEFORE INSERT ON pcc_public_news_cache
WHEN NEW.source IN('arxiv-ai','un-geneva')
BEGIN SELECT RAISE(ABORT,'retired news source'); END;
CREATE TRIGGER pcc_public_news_retired_update BEFORE UPDATE ON pcc_public_news_cache
WHEN OLD.source IN('arxiv-ai','un-geneva') OR NEW.source IN('arxiv-ai','un-geneva')
BEGIN SELECT RAISE(ABORT,'retired news source'); END;
CREATE TRIGGER pcc_public_news_retired_delete BEFORE DELETE ON pcc_public_news_cache
WHEN OLD.source IN('arxiv-ai','un-geneva')
BEGIN SELECT RAISE(ABORT,'retired news source'); END;
