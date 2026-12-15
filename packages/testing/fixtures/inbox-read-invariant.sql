-- Isolated additive schema proposal. Apply as one reviewed atomic batch, never
-- against live data without independent retention/restore and migration approval.
-- All delivered occurrences are in_app (existing transition contract).
CREATE TABLE tx_inbox_migration_check(ok INTEGER NOT NULL CHECK(ok=1));
INSERT INTO tx_inbox_migration_check(ok)
SELECT CASE WHEN NOT EXISTS(
 SELECT 1 FROM tx_occurrence WHERE state='delivered' AND CASE
 WHEN typeof(payload)<>'text' OR length(CAST(payload AS BLOB))>16384 OR json_valid(payload)<>1 THEN 1
 WHEN json_extract(payload,'$.state') IS NOT 'delivered' OR json_extract(payload,'$.identity.channel') IS NOT 'in_app' THEN 1
 WHEN json_type(payload,'$.receiptId') IS NOT 'text' THEN 1
 WHEN instr(json_extract(payload,'$.receiptId'),char(0))<>0 OR length(CAST(json_extract(payload,'$.receiptId') AS BLOB)) NOT BETWEEN 1 AND 128 OR json_extract(payload,'$.receiptId') GLOB '*[^A-Za-z0-9_-]*' THEN 1
 ELSE 0 END=1
) THEN 1 ELSE 0 END;
CREATE UNIQUE INDEX tx_inbox_delivered_receipt ON tx_occurrence(owner,recipient,json_extract(payload,'$.receiptId')) WHERE state='delivered' AND json_extract(payload,'$.identity.channel')='in_app';
CREATE TRIGGER tx_inbox_valid_insert BEFORE INSERT ON tx_occurrence WHEN NEW.state='delivered' AND CASE
 WHEN typeof(NEW.payload)<>'text' OR length(CAST(NEW.payload AS BLOB))>16384 OR json_valid(NEW.payload)<>1 THEN 1
 WHEN json_extract(NEW.payload,'$.state') IS NOT 'delivered' OR json_extract(NEW.payload,'$.identity.channel') IS NOT 'in_app' THEN 1
 WHEN json_type(NEW.payload,'$.receiptId') IS NOT 'text' THEN 1
 WHEN instr(json_extract(NEW.payload,'$.receiptId'),char(0))<>0 OR length(CAST(json_extract(NEW.payload,'$.receiptId') AS BLOB)) NOT BETWEEN 1 AND 128 OR json_extract(NEW.payload,'$.receiptId') GLOB '*[^A-Za-z0-9_-]*' THEN 1
 ELSE 0 END=1 BEGIN SELECT RAISE(ABORT,'invalid delivered occurrence'); END;
CREATE TRIGGER tx_inbox_valid_update BEFORE UPDATE ON tx_occurrence WHEN NEW.state='delivered' AND CASE
 WHEN typeof(NEW.payload)<>'text' OR length(CAST(NEW.payload AS BLOB))>16384 OR json_valid(NEW.payload)<>1 THEN 1
 WHEN json_extract(NEW.payload,'$.state') IS NOT 'delivered' OR json_extract(NEW.payload,'$.identity.channel') IS NOT 'in_app' THEN 1
 WHEN json_type(NEW.payload,'$.receiptId') IS NOT 'text' THEN 1
 WHEN instr(json_extract(NEW.payload,'$.receiptId'),char(0))<>0 OR length(CAST(json_extract(NEW.payload,'$.receiptId') AS BLOB)) NOT BETWEEN 1 AND 128 OR json_extract(NEW.payload,'$.receiptId') GLOB '*[^A-Za-z0-9_-]*' THEN 1
 ELSE 0 END=1 BEGIN SELECT RAISE(ABORT,'invalid delivered occurrence'); END;
DROP TABLE tx_inbox_migration_check;
