# Notes and Prompts

Owner-only private notes and reusable prompts, at `/notes` and `/prompts`. Signing in is enough. Live, with optional migration 0011 applied.

## Behaviour

- Create, read, edit, pin and delete. Search and tag filtering run in the signed-in page. Prompts and notes can be copied.
- Limits: title 200 characters, text 32 KB, 10 tags of 40 characters, 500 records of each kind.
- Title, text, tags and pin are encrypted by the server before D1 stores them: see [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server).
- Every write names the revision it replaces, so an older copy never overwrites a newer one. A write whose answer is lost is checked by its original key, never sent again.
- Unsaved text is held in page memory only. It survives moving between pages, not a reload, sign-out or session expiry.
- Each note and prompt has its own address, `/notes/<id>` or `/prompts/<id>`. Its form is at `…/edit` and a new one at `/notes/new` or `/prompts/new`. The address holds the record id only, never the title, and the browser tab names the section only. The entries of the list are real links. Both pages share one component, `AddressedLibrary.tsx`.
- Back and Forward move between the list, a record and its form. The list keeps its search, tag and scroll position until the page is left or reloaded. Saving, cancelling or deleting steps back where it can, so no finished form is left behind Back.
- Leaving a form by Back keeps the typed text and shows "Continue editing" and "Discard" above the record or the list. Until one is chosen, no other record of that kind can be changed.
- A form opens only once the list has been read again, so it never starts from the text of an earlier visit while the current one is on its way. If that read fails, it opens on the text held; saving over a newer version is refused as always.
- The page finds a record in the owner's own list and sends no request for one id. An unknown, deleted or malformed id shows "This note was not found" or "This prompt was not found". A signed-out visitor sees the sign-in page for any id and returns to the address afterwards.
- A note write never pauses task or goal edits. The older `notes` assembly option (device-encrypted records) is separate and stays unused.

## Database trips

Reading notes, prompts, task notes, [bills](bills.md) or the hidden festivals takes two D1 trips: the session check before the handler, and one statement that reads the records and proves the session, owner scope and release settings again. That statement is the last trip before the reply, so a session that ended before it gets no data. Only when the read fails does a third trip ask whether the optional table exists, with the same proof, so that a missing table is reported as not set up. A save still takes four.

## Formatting

The text of prompts, notes and task notes is shown with common Markdown. The titles of tasks, goals, milestones, prompts and notes use a small part of it. What is stored, its limits and the Copy button do not change: the text stays exactly as typed, and "Show original text" shows it in a prompt or note.

- In text: paragraphs with their line breaks, headings, bold, italic, strikethrough, `code` and fenced code, bulleted, numbered and nested lists, quotes, rules, simple tables, links and bare addresses. In titles: bold, italic, code and links. `[ ]` and `[x]` stay as typed.
- Not supported: raw HTML, reference links, footnotes, headings underlined with `===`, code marked only by indentation, column alignment and emoji names. They stay as typed, except that column alignment is ignored. Words on the opening line of fenced code are shown above the code, and a link's quoted title is shown after the link.
- `packages/shared-core/formatted-text.ts` reads the text into a typed tree, and `apps/web/src/core/FormattedText.tsx` builds elements from it. Neither makes HTML, so a typed `<tag>` always shows as text. Nesting stops at eight levels, an address may hold up to 32 brackets inside each other, and the time taken grows with the length of the text. If reading a text ever fails, it is shown as typed.
- Only `http`, `https` and `mailto` addresses without a user name or password become links. Web links open in a new tab and send no referrer. The site is shown after the link's words, unless they are the address itself. A site typed with letters of other scripts is always shown, in its `xn--` spelling. The rest of the address is in the link's tooltip. A mail link opens only its one address: anything after a `?`, such as copies or a subject, is left out. A picture becomes a link, because the page loads nothing from other sites. Two typed parts are shown nowhere, not even in the tooltip, though the stored text keeps them: the address of a picture inside a link, and what follows the `?` in a mail link with its own words.
- The rules are stricter than Markdown so that ordinary text keeps its look: a mark must stand at the edge of a word, so `snake_case`, `2*3*4`, `src/**/*.ts` and `__init__` are unchanged.
- Small places, such as card previews, the homepage, search and spoken labels, show the words without the marks (`plainText` and `plainTitle`). These are for showing only: a task change always sends the stored title back.

## Task notes

Each task and goal in the planner has a Notes button that opens one note for it, of up to 8 KB. A saved note is shown with its [formatting](#formatting) and an Edit note button; an empty or unsaved one opens in the editor. Milestones share their goal's note.

- A new task or goal can take its note along: “Add a note” in the planner's form opens the field, with the same limit and formatting. The item is saved first and the note then goes as its own record under the item's id, so an empty field makes no further request. If the note is not saved, or its answer is lost, it waits beside the form with its text until it is saved or discarded. The form is empty by then, so the item is not added twice. If the answer to the item itself is lost, the note stays in the form and follows once [the look-up](productivity.md) has found the item. The quick add on the homepage and in the find box has no note field.
- Stored in the same encrypted records as Notes (kind `task-note`, under the item's id), so they need the same key and table and switch on with them. No further migration. Until then the note area says notes aren't set up and the planner works as usual.
- A repeating task is one record that moves to its next date, so its note stays with every occurrence. Completing, reopening and editing keep the note too. Deleting the item keeps its note, still encrypted.
- "Has a note" comes from one request for the whole planner that returns ids only. The server opens nothing for it: a cleared note is recognised by the length of its ciphertext.
- A note's text is read only when it is opened. It is not on the homepage, in notifications, reviews or the planner export.
- Every save names the revision it replaces. If another device saved first, both versions are shown and the owner chooses. Clearing the text saves an empty note; there is no delete.
- Unsaved text is held in page memory. Closing the form or opening another item for editing asks before a typed note is dropped. It survives changing the filter, item or page, is shown above the list when its item is not listed, and the browser warns before the tab closes. It does not survive sign-out or session expiry. While the planner is hidden no note text is in the page.
- At most 400 notes, matching the planner's 200 tasks and 200 goals, deleted ones included.
- A release without this feature ignores these records and keeps its own Notes and Prompts working, so rolling back is safe; the notes reappear when the feature returns.

## Activation

Until the owner adds the `PCC_PRIVATE_DATA_KEY` secret and applies `migrations/optional/0011_private_records.sql`, the two pages say "Not set up yet" and nothing else changes. Follow [switching on private records](../operations/PAGES-PRODUCTION-CICD.md#switching-on-private-records-notes-prompts-wellness); each production step needs owner approval.
