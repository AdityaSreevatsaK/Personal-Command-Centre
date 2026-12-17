-- Synthetic combined runtime fixture only, not a production migration or consent grant.
CREATE TABLE fixture_health_profile(owner_id TEXT NOT NULL,profile_id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),allowed INTEGER NOT NULL CHECK(allowed IN(0,1)),PRIMARY KEY(owner_id,profile_id));
CREATE TABLE health_settings(owner_id TEXT NOT NULL,profile_id TEXT NOT NULL,settings_json TEXT NOT NULL CHECK(json_valid(settings_json) AND length(CAST(settings_json AS BLOB))<=4096),PRIMARY KEY(owner_id,profile_id));
CREATE TABLE health_observation(owner_id TEXT NOT NULL,profile_id TEXT NOT NULL,local_date TEXT NOT NULL,metric TEXT NOT NULL,value INTEGER NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),source TEXT NOT NULL,observed_at TEXT NOT NULL,imported_at TEXT NOT NULL,PRIMARY KEY(owner_id,profile_id,local_date,metric));
CREATE TABLE health_receipt(owner_id TEXT NOT NULL,profile_id TEXT NOT NULL,local_date TEXT NOT NULL,metric TEXT NOT NULL,request_key TEXT NOT NULL,digest TEXT NOT NULL,revision INTEGER NOT NULL,PRIMARY KEY(owner_id,profile_id,local_date,metric,request_key));

-- Synthetic health consent/retention mirror only. Not a second attempt or receipt ledger.
-- Independent proof must verify the exact profile/day/metric, revision and original receipt.
CREATE TABLE health_write_scope(
 owner_id TEXT NOT NULL,recipient TEXT NOT NULL,profile_id TEXT NOT NULL,
 local_date TEXT NOT NULL,metric TEXT NOT NULL CHECK(metric IN('steps','distanceMm','weightG','waterMl','supplement')),
 profile_version INTEGER NOT NULL CHECK(profile_version>0),
 authority_epoch INTEGER NOT NULL CHECK(authority_epoch>0),recovery_epoch INTEGER NOT NULL CHECK(recovery_epoch>0),
 config_revision INTEGER NOT NULL CHECK(config_revision>0),policy_id TEXT NOT NULL,
 enabled INTEGER NOT NULL CHECK(enabled IN(0,1)),expires_at INTEGER NOT NULL CHECK(expires_at>0),
 PRIMARY KEY(owner_id,recipient,profile_id,local_date,metric)
);
