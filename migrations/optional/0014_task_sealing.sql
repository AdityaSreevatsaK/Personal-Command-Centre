-- Optional, applied only by the owner: from then on the free text of tasks and
-- goals (title, category, milestones) is stored as ciphertext. The table holds
-- nothing; its presence is the switch. Apply only while PCC_PRIVATE_DATA_KEY is
-- set, or no task or goal can be saved.
CREATE TABLE task_sealing(version INTEGER PRIMARY KEY CHECK(version=1)) STRICT;
