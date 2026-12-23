# Notes and Prompts

Owner-only private notes and reusable prompts, at `#/notes` and `#/prompts`. Signing in is enough. Source candidate: not deployed or activated.

## Behaviour

- Create, read, edit, pin and delete. Search and tag filtering run in the signed-in page. Prompts and notes can be copied.
- Limits: title 200 characters, text 32 KB, 10 tags of 40 characters, 500 records of each kind.
- Title, text, tags and pin are encrypted by the server before D1 stores them: see [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server).
- Every write names the revision it replaces, so an older copy never overwrites a newer one. A write whose answer is lost is checked by its original key, never sent again.
- Unsaved text is held in page memory only. It survives moving between pages, not a reload, sign-out or session expiry.
- A note write never pauses task or goal edits. The older `notes` assembly option (device-encrypted records) is separate and stays unused.

## Activation

Until both steps are done the two pages say "Not set up yet" and nothing else changes. Each needs owner approval.

1. Add the `PCC_PRIVATE_DATA_KEY` production secret ([format and backup](../operations/PAGES-PRODUCTION-CICD.md)).
2. Back up D1, then apply `migrations/proposed/private_notes.sql`. First give it a number, move it into `migrations/hosted-pilot/` and extend the pins and stages in `scripts/pcc-production-schema-gate.mjs`: the gate admits no unexpected table, so applying the SQL without that release change blocks later releases.
