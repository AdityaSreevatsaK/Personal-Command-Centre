-- Durable one-use acquisition intent, not independent authority or a receipt.
-- No grant or seed. Keep across completed/revoked jobs; never clear on timeout.
ALTER TABLE pcc_automation_job ADD COLUMN acquisition_ticket_digest TEXT CHECK(
 acquisition_ticket_digest IS NULL OR COALESCE((
 typeof(acquisition_ticket_digest)='text' AND length(CAST(acquisition_ticket_digest AS BLOB))=64
 AND instr(acquisition_ticket_digest,char(0))=0 AND acquisition_ticket_digest NOT GLOB '*[^a-f0-9]*'
 AND occurrence_key IS NULL AND json_extract(payload,'$.source') IS 'nist-it'
 AND state IN('claimed','completed')
 ),0)
);
CREATE UNIQUE INDEX pcc_automation_acquisition_ticket ON pcc_automation_job(acquisition_ticket_digest) WHERE acquisition_ticket_digest IS NOT NULL;
CREATE TRIGGER pcc_automation_acquisition_ticket_immutable BEFORE UPDATE OF acquisition_ticket_digest ON pcc_automation_job
WHEN OLD.acquisition_ticket_digest IS NOT NULL AND NEW.acquisition_ticket_digest IS NOT OLD.acquisition_ticket_digest
BEGIN SELECT RAISE(ABORT,'acquisition intent immutable'); END;
