-- Synthetic fixture only: never a production grant or migration.
CREATE TABLE fixture_health_selection(owner_id TEXT PRIMARY KEY,session_id TEXT NOT NULL,profile_id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),expires_at INTEGER NOT NULL);
CREATE TRIGGER fixture_health_selection_rotate AFTER UPDATE OF profile_id,revision ON fixture_health_selection BEGIN
 SELECT CASE WHEN NEW.session_id<>OLD.session_id OR NEW.owner_id<>OLD.owner_id OR NEW.expires_at<>OLD.expires_at OR NEW.revision<>OLD.revision+1 OR NEW.profile_id=OLD.profile_id THEN RAISE(ABORT,'selection generation') END;
 UPDATE fixture_health_profile SET version=NEW.revision,allowed=CASE WHEN profile_id=NEW.profile_id THEN 1 ELSE 0 END WHERE owner_id=NEW.owner_id AND version=OLD.revision;
 SELECT CASE WHEN changes()<>2 THEN RAISE(ABORT,'read mirror') END;
 SELECT CASE WHEN (SELECT COUNT(*) FROM fixture_health_profile WHERE owner_id=NEW.owner_id AND version=NEW.revision AND allowed=1 AND profile_id=NEW.profile_id)<>1 THEN RAISE(ABORT,'selection mirror') END;
 UPDATE health_write_scope SET profile_version=NEW.revision,enabled=CASE WHEN profile_id=NEW.profile_id THEN 1 ELSE 0 END WHERE owner_id=NEW.owner_id AND profile_version=OLD.revision;
 SELECT CASE WHEN changes()<>2 THEN RAISE(ABORT,'write mirror') END;
 SELECT CASE WHEN (SELECT COUNT(*) FROM health_write_scope WHERE owner_id=NEW.owner_id AND profile_id=NEW.profile_id AND profile_version=NEW.revision AND enabled=1)<>1 THEN RAISE(ABORT,'write target') END;
END;
