# Notes and Prompts

Owner-only private notes and reusable prompts, at `#/notes` and `#/prompts`. Signing in is enough. Source candidate: not deployed or activated.

## Behaviour

- Create, read, edit, pin and delete. Search and tag filtering run in the signed-in page. Prompts and notes can be copied.
- Limits: title 200 characters, text 32 KB, 10 tags of 40 characters, 500 records of each kind.
- Title, text, tags and pin are encrypted by the server before D1 stores them: see [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server).
- Every write names the revision it replaces, so an older copy never overwrites a newer one. A write whose answer is lost is checked by its original key, never sent again.
- Unsaved text is held in page memory only. It survives moving between pages, not a reload, sign-out or session expiry.
- A note write never pauses task or goal edits. The older `notes` assembly option (device-encrypted records) is separate and stays unused.

## Task notes

Each task in the planner has a Notes button that opens one free-text note for it.

- Stored in the same encrypted records as Notes (kind `task-note`, under the task's id), so they need the same key and table and switch on with them. No further migration.
- Up to 8 KB of text. The note is read only when opened. It is not on the homepage, in reminders, reviews or the planner export.
- Saving names the revision it replaces. Clearing the text saves an empty note; there is no delete. Deleting a task keeps its note, still encrypted.
- At most 200 task notes. Unsaved text is lost on reload or on leaving the planner page.

## Activation

Until the owner adds the `PCC_PRIVATE_DATA_KEY` secret and applies `migrations/optional/0011_private_records.sql`, the two pages say "Not set up yet" and nothing else changes. Follow [switching on private records](../operations/PAGES-PRODUCTION-CICD.md#switching-on-private-records-notes-prompts-wellness); each production step needs owner approval.
