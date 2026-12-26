-- Optional, applied only by the owner: from then on the text of tasks and goals
-- (title, category, milestones, repeat pattern) is stored only as ciphertext.
-- The table holds nothing; its presence is the switch. Apply it only while
-- PCC_PRIVATE_DATA_KEY is set and proven, or no task or goal can be saved.
CREATE TABLE task_sealing(version INTEGER PRIMARY KEY CHECK(version=1)) STRICT;
