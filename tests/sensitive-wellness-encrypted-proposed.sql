-- Additive data-table candidate; allocate only with reviewed consent and shared-ledger migration.
CREATE TABLE health_settings(
 owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 128 AND owner_id NOT GLOB '*[^A-Za-z0-9_-]*'),
 profile_id TEXT NOT NULL CHECK(length(profile_id) BETWEEN 1 AND 128 AND profile_id NOT GLOB '*[^A-Za-z0-9_-]*'),
 settings_json TEXT NOT NULL CHECK(length(settings_json)<=9000 AND CASE WHEN json_valid(settings_json) THEN COALESCE(json_type(settings_json)='object' AND json_type(settings_json,'$.revision')='integer' AND json_extract(settings_json,'$.revision') BETWEEN 1 AND 9007199254740991 AND json_type(settings_json,'$.consentEpoch')='integer' AND json_extract(settings_json,'$.consentEpoch') BETWEEN 1 AND 9007199254740991 AND json_type(settings_json,'$.envelope')='object' AND json_type(settings_json,'$.envelope.version')='integer' AND json_extract(settings_json,'$.envelope.version')=1 AND json_type(settings_json,'$.envelope.keyVersion')='integer' AND json_extract(settings_json,'$.envelope.keyVersion') BETWEEN 1 AND 9007199254740991 AND json_type(settings_json,'$.envelope.nonce')='text' AND length(json_extract(settings_json,'$.envelope.nonce'))=24 AND json_extract(settings_json,'$.envelope.nonce') NOT GLOB '*[^0-9a-f]*' AND json_type(settings_json,'$.envelope.ciphertext')='text' AND length(json_extract(settings_json,'$.envelope.ciphertext')) BETWEEN 34 AND 8224 AND length(json_extract(settings_json,'$.envelope.ciphertext'))%2=0 AND json_extract(settings_json,'$.envelope.ciphertext') NOT GLOB '*[^0-9a-f]*' AND settings_json=json_object('revision',json_extract(settings_json,'$.revision'),'consentEpoch',json_extract(settings_json,'$.consentEpoch'),'envelope',json_object('version',1,'keyVersion',json_extract(settings_json,'$.envelope.keyVersion'),'nonce',json_extract(settings_json,'$.envelope.nonce'),'ciphertext',json_extract(settings_json,'$.envelope.ciphertext'))),0) ELSE 0 END),
 PRIMARY KEY(owner_id,profile_id)
);
CREATE TABLE health_observation(
 owner_id TEXT NOT NULL,profile_id TEXT NOT NULL,
 local_date TEXT NOT NULL CHECK(length(local_date)=10 AND local_date BETWEEN '1900-01-01' AND '9999-12-31' AND date(local_date,'+0 days') IS local_date),
 metric TEXT NOT NULL CHECK(metric IN('steps','distanceMm','weightG','waterMl','supplement')),
 value TEXT NOT NULL CHECK(length(value)<=9000 AND CASE WHEN json_valid(value) THEN COALESCE(json_type(value)='object' AND json_type(value,'$.revision')='integer' AND json_extract(value,'$.revision')=revision AND json_type(value,'$.consentEpoch')='integer' AND json_extract(value,'$.consentEpoch') BETWEEN 1 AND 9007199254740991 AND json_type(value,'$.envelope')='object' AND json_type(value,'$.envelope.version')='integer' AND json_extract(value,'$.envelope.version')=1 AND json_type(value,'$.envelope.keyVersion')='integer' AND json_extract(value,'$.envelope.keyVersion') BETWEEN 1 AND 9007199254740991 AND json_type(value,'$.envelope.nonce')='text' AND length(json_extract(value,'$.envelope.nonce'))=24 AND json_extract(value,'$.envelope.nonce') NOT GLOB '*[^0-9a-f]*' AND json_type(value,'$.envelope.ciphertext')='text' AND length(json_extract(value,'$.envelope.ciphertext')) BETWEEN 34 AND 8224 AND length(json_extract(value,'$.envelope.ciphertext'))%2=0 AND json_extract(value,'$.envelope.ciphertext') NOT GLOB '*[^0-9a-f]*' AND value=json_object('revision',revision,'consentEpoch',json_extract(value,'$.consentEpoch'),'envelope',json_object('version',1,'keyVersion',json_extract(value,'$.envelope.keyVersion'),'nonce',json_extract(value,'$.envelope.nonce'),'ciphertext',json_extract(value,'$.envelope.ciphertext'))),0) ELSE 0 END),
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991),
 source TEXT NOT NULL CHECK(source='manual' OR source='native' AND metric IN('steps','distanceMm') OR source='pacer' AND metric IN('steps','weightG')),
 observed_at TEXT NOT NULL CHECK(length(observed_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',observed_at) IS observed_at),
 imported_at TEXT NOT NULL CHECK(length(imported_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',imported_at) IS imported_at AND imported_at>=observed_at),
 PRIMARY KEY(owner_id,profile_id,local_date,metric), FOREIGN KEY(owner_id,profile_id) REFERENCES health_settings(owner_id,profile_id)
);
CREATE TABLE health_receipt(
 owner_id TEXT NOT NULL,profile_id TEXT NOT NULL,
 local_date TEXT NOT NULL CHECK(length(local_date)=10 AND date(local_date,'+0 days') IS local_date),
 metric TEXT NOT NULL CHECK(metric IN('steps','distanceMm','weightG','waterMl','supplement')),
 request_key TEXT NOT NULL CHECK(length(request_key) BETWEEN 1 AND 128 AND request_key NOT GLOB '*[^A-Za-z0-9_-]*'),
 digest TEXT NOT NULL CHECK(length(digest)=64 AND digest NOT GLOB '*[^0-9a-f]*'),
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991),
 PRIMARY KEY(owner_id,profile_id,local_date,metric,request_key), FOREIGN KEY(owner_id,profile_id) REFERENCES health_settings(owner_id,profile_id)
);
