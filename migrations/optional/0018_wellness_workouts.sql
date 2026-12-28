-- Optional, applied only by the owner after 0012: the tables for the Workouts page of Wellness.
-- Additive only: no existing table is read, changed or copied, and nothing is seeded.
-- "sealed" holds ciphertext from apps/api/src/core/private-records.ts. Readable here:
-- the owner id, random profile and record ids, the record type, the calendar month of
-- workouts and stairs, revisions and sizes.
-- The kind is checked by its pattern, so that a later kind needs no new migration.
-- The code stores up to 400 KB of JSON in a record, which is 546179 characters when sealed.
-- The table allows more, because raising its limit later means rebuilding it. D1 allows
-- 2000000 bytes in a row.
-- Writes use the receipts of 0012.
CREATE TABLE wellness_workout(
 owner TEXT NOT NULL,
 profile TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(length(kind)<=40 AND kind GLOB 'workout-[a-z]*' AND kind NOT GLOB '*[^a-z-]*'),
 id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 60 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),
 month TEXT CHECK(month IS NULL OR month GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>0),
 sealed TEXT NOT NULL CHECK(length(sealed) BETWEEN 40 AND 1900000),
 CHECK(kind NOT IN('workout-session','workout-stairs') OR month IS NOT NULL),
 PRIMARY KEY(owner,profile,kind,id),
 FOREIGN KEY(owner,profile) REFERENCES wellness_profile(owner,id)
);
CREATE INDEX wellness_workout_month ON wellness_workout(owner,profile,kind,month);
-- At most one plan for each profile that an operator put here, and that Workouts has not taken
-- in yet. "file" is NOT sealed: only the Worker holds the key. It is readable until the owner
-- opens Workouts, which stores it sealed and deletes this row in one transaction.
-- "bytes" is the size of the whole file (120 KB at most). A file that arrived in part counts as none.
CREATE TABLE wellness_workout_waiting(
 owner TEXT NOT NULL,
 profile TEXT NOT NULL,
 id TEXT NOT NULL CHECK(length(id)=36 AND id NOT GLOB '*[^0-9a-f-]*'),
 bytes INTEGER NOT NULL CHECK(typeof(bytes)='integer' AND bytes BETWEEN 2 AND 122880),
 file TEXT NOT NULL CHECK(typeof(file)='text' AND length(CAST(file AS BLOB)) BETWEEN 1 AND bytes),
 PRIMARY KEY(owner,profile),
 FOREIGN KEY(owner,profile) REFERENCES wellness_profile(owner,id)
);
-- Pictures of exercises that an operator put here, one row for each exercise, under its name as
-- the app compares names. "file" and "name" are NOT sealed, like the plan above: they are readable
-- until Workouts has stored the pictures sealed, which deletes the row in the same transaction.
-- "ready" is 1 once the whole file is there. "file" stands last, so that a list of the names does
-- not read the pictures.
CREATE TABLE wellness_workout_waiting_picture(
 owner TEXT NOT NULL,
 profile TEXT NOT NULL,
 id TEXT NOT NULL CHECK(length(id)=36 AND id NOT GLOB '*[^0-9a-f-]*'),
 name TEXT NOT NULL CHECK(typeof(name)='text' AND length(name) BETWEEN 1 AND 2000),
 bytes INTEGER NOT NULL CHECK(typeof(bytes)='integer' AND bytes BETWEEN 2 AND 163840),
 ready INTEGER NOT NULL CHECK(ready IN(0,1)),
 file TEXT NOT NULL CHECK(typeof(file)='text' AND length(CAST(file AS BLOB)) BETWEEN 1 AND bytes),
 CHECK(ready=0 OR length(CAST(file AS BLOB))=bytes),
 PRIMARY KEY(owner,profile,name),
 FOREIGN KEY(owner,profile) REFERENCES wellness_profile(owner,id)
);
