# Notes and Prompts

Owner-only private notes and reusable prompts, at `/notes` and `/prompts`. Signing in is enough. Source candidate: not deployed or activated.

## Behaviour

- Create, read, edit, pin and delete. Search and tag filtering run in the signed-in page. Prompts and notes can be copied.
- Limits: title 200 characters, text 32 KB, 10 tags of 40 characters, 500 records of each kind.
- Title, text, tags and pin are encrypted by the server before D1 stores them: see [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server).
- Every write names the revision it replaces, so an older copy never overwrites a newer one. A write whose answer is lost is checked by its original key, never sent again.
- Unsaved text is held in page memory only. It survives moving between pages, not a reload, sign-out or session expiry.
- A note write never pauses task or goal edits. The older `notes` assembly option (device-encrypted records) is separate and stays unused.

## Task notes

Each task and goal in the planner has a Notes button that opens one plain-text note for it, of up to 8 KB. Milestones share their goal's note.

- Stored in the same encrypted records as Notes (kind `task-note`, under the item's id), so they need the same key and table and switch on with them. No further migration. Until then the note area says notes aren't set up and the planner works as usual.
- A repeating task is one record that moves to its next date, so its note stays with every occurrence. Completing, reopening and editing keep the note too. Deleting the item keeps its note, still encrypted.
- "Has a note" comes from one request for the whole planner that returns ids only. The server opens nothing for it: a cleared note is recognised by the length of its ciphertext.
- A note's text is read only when it is opened. It is not on the homepage, in notifications, reviews or the planner export.
- Every save names the revision it replaces. If another device saved first, both versions are shown and the owner chooses. Clearing the text saves an empty note; there is no delete.
- Unsaved text is held in page memory. It survives changing the filter, item or page, is shown above the list when its item is not listed, and the browser warns before the tab closes. It does not survive sign-out or session expiry. While the planner is hidden no note text is in the page.
- At most 400 notes, matching the planner's 200 tasks and 200 goals, deleted ones included.
- A release without this feature ignores these records and keeps its own Notes and Prompts working, so rolling back is safe; the notes reappear when the feature returns.

## Activation

Until the owner adds the `PCC_PRIVATE_DATA_KEY` secret and applies `migrations/optional/0011_private_records.sql`, the two pages say "Not set up yet" and nothing else changes. Follow [switching on private records](../operations/PAGES-PRODUCTION-CICD.md#switching-on-private-records-notes-prompts-wellness); each production step needs owner approval.
