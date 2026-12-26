-- Optional, applied only by the owner after 0012: one table for the Workouts page of Wellness.
-- Additive only: no existing table is read, changed or copied, and nothing is seeded.
-- "sealed" holds ciphertext from apps/api/src/core/private-records.ts. Readable here:
-- the owner id, random profile and record ids, which built-in exercises (b01, b02, ...) were
-- edited, the record type, the calendar month of workouts and stairs, revisions and sizes.
-- The kind is checked by its pattern, so that a later kind needs no new migration.
-- Writes use the receipts of 0012.
CREATE TABLE wellness_workout(
 owner TEXT NOT NULL,
 profile TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(length(kind)<=40 AND kind GLOB 'workout-[a-z]*' AND kind NOT GLOB '*[^a-z-]*'),
 id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 60 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),
 month TEXT CHECK(month IS NULL OR month GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>0),
 sealed TEXT NOT NULL CHECK(length(sealed) BETWEEN 40 AND 65536),
 CHECK(kind NOT IN('workout-session','workout-stairs') OR month IS NOT NULL),
 PRIMARY KEY(owner,profile,kind,id),
 FOREIGN KEY(owner,profile) REFERENCES wellness_profile(owner,id)
);
CREATE INDEX wellness_workout_month ON wellness_workout(owner,profile,kind,month);
