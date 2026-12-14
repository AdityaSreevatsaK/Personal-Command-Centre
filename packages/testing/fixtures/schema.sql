-- Synthetic fixture schema, not a production migration.
CREATE TABLE fixture_owner_state(owner_id TEXT PRIMARY KEY, theme TEXT NOT NULL CHECK(theme IN ('light','dark')), density TEXT NOT NULL CHECK(density IN ('compact','comfortable')), revision INTEGER NOT NULL CHECK(revision >= 1), epoch INTEGER NOT NULL CHECK(epoch >= 1));
INSERT INTO fixture_owner_state VALUES ('fixture-owner','dark','comfortable',1,1), ('other-fixture','light','compact',1,1);
