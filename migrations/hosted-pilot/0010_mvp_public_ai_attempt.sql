-- Reconstructible public-only inference accounting. No personal rows or keys.
-- Provisional next additive migration; coordinate exact filename with S01.
CREATE TABLE pcc_public_ai_attempt(
 digest TEXT NOT NULL CHECK(length(CAST(digest AS BLOB))=64 AND instr(digest,char(0))=0 AND digest NOT GLOB '*[^a-f0-9]*'),
 ordinal INTEGER NOT NULL CHECK(ordinal IN(1,2)),
 model_id TEXT NOT NULL CHECK(model_id IN('groq-oss20','cf-oss20')),
 started_ms INTEGER NOT NULL CHECK(started_ms>=0),
 reserved_tokens INTEGER NOT NULL CHECK(reserved_tokens=4096),
 state TEXT NOT NULL CHECK(state IN('claimed','rejected','unknown','complete')),
 output_json TEXT,
 actual_tokens INTEGER,
 PRIMARY KEY(digest,ordinal),
 CHECK((state='complete' AND output_json IS NOT NULL AND length(CAST(output_json AS BLOB))<=64 AND json_valid(output_json) AND actual_tokens IS NOT NULL AND actual_tokens BETWEEN 1 AND reserved_tokens)
 OR (state<>'complete' AND output_json IS NULL AND actual_tokens IS NULL))
) STRICT;
CREATE INDEX pcc_public_ai_attempt_model_time ON pcc_public_ai_attempt(model_id,started_ms);
CREATE INDEX pcc_public_ai_attempt_time ON pcc_public_ai_attempt(started_ms);
CREATE TRIGGER pcc_public_ai_attempt_terminal BEFORE UPDATE ON pcc_public_ai_attempt
WHEN OLD.state<>'claimed' OR NEW.state='claimed' OR NEW.digest<>OLD.digest OR NEW.ordinal<>OLD.ordinal OR NEW.model_id<>OLD.model_id OR NEW.started_ms<>OLD.started_ms OR NEW.reserved_tokens<>OLD.reserved_tokens
BEGIN SELECT RAISE(ABORT,'inference attempt immutable'); END;
