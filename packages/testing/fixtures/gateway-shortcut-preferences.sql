-- Isolated synthetic fixture only. Production schema, seed and retention are core-owned.
CREATE TABLE gateway_shortcut_preferences (
 owner_id TEXT PRIMARY KEY NOT NULL,
 revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 favourites TEXT NOT NULL CHECK(length(favourites)<=65536 AND json_valid(favourites) AND json_type(favourites)='array'),
 recent TEXT NOT NULL CHECK(length(recent)<=65536 AND json_valid(recent) AND json_type(recent)='array')
) STRICT;
