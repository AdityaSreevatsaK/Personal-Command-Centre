-- Additive hosted MVP review-binding schema; no grant, seed or remote migration approval.
-- The independently authorised issuer must update or clear the binding in this
-- same database before review replacement, rights withdrawal or revocation is effective.
-- A null binding is never authority. No metadata body, token or identity is stored here.
ALTER TABLE pcc_automation_job ADD COLUMN review_binding TEXT CHECK(
 review_binding IS NULL OR COALESCE(CASE WHEN json_valid(review_binding) THEN (
 typeof(review_binding)='text' AND length(CAST(review_binding AS BLOB))<=1024
 AND occurrence_key IS NULL AND json_extract(payload,'$.source') IS 'nist-it'
 AND json_type(review_binding)='array' AND json_array_length(review_binding)=14
 AND json_extract(review_binding,'$[0]') IS 'pcc-nist-review-v1'
 AND json_extract(review_binding,'$[1]') IS owner AND json_extract(review_binding,'$[2]') IS recipient
 AND json_extract(review_binding,'$[3]') IS json_extract(payload,'$.jobId')
 AND typeof(json_extract(review_binding,'$[4]'))='integer' AND json_extract(review_binding,'$[4]') BETWEEN 1 AND 9007199254740990
 AND json_extract(review_binding,'$[4]') IS revision-CASE WHEN state='completed' THEN 1 ELSE 0 END
 AND json_extract(review_binding,'$[5]') IS fence
 AND typeof(json_extract(review_binding,'$[6]'))='integer' AND json_extract(review_binding,'$[6]') BETWEEN 1 AND 9007199254740991
 AND typeof(json_extract(review_binding,'$[7]'))='integer' AND json_extract(review_binding,'$[7]') BETWEEN 1 AND 9007199254740991
 AND typeof(json_extract(review_binding,'$[8]'))='integer' AND json_extract(review_binding,'$[8]') BETWEEN 1 AND 9007199254740991
 AND json_extract(review_binding,'$[9]') IS policy_revision
 AND typeof(json_extract(review_binding,'$[10]'))='text' AND length(CAST(json_extract(review_binding,'$[10]') AS BLOB)) BETWEEN 1 AND 128
 AND instr(json_extract(review_binding,'$[10]'),char(0))=0 AND json_extract(review_binding,'$[10]') NOT GLOB '*[^A-Za-z0-9_-]*'
 AND typeof(json_extract(review_binding,'$[11]'))='text' AND length(CAST(json_extract(review_binding,'$[11]') AS BLOB))=64
 AND instr(json_extract(review_binding,'$[11]'),char(0))=0 AND json_extract(review_binding,'$[11]') NOT GLOB '*[^a-f0-9]*'
 AND typeof(json_extract(review_binding,'$[12]'))='integer' AND json_extract(review_binding,'$[12]') BETWEEN 1 AND 9007199254740991
 AND json_extract(review_binding,'$[13]') IS 1
 AND review_binding IS json_array(json_extract(review_binding,'$[0]'),owner,recipient,json_extract(payload,'$.jobId'),json_extract(review_binding,'$[4]'),fence,json_extract(review_binding,'$[6]'),json_extract(review_binding,'$[7]'),json_extract(review_binding,'$[8]'),policy_revision,json_extract(review_binding,'$[10]'),json_extract(review_binding,'$[11]'),json_extract(review_binding,'$[12]'),1)
 ) ELSE 0 END,0)
);
