# Outings

Owner-only page at `/outings`. Signing in is enough. Live since 30 December 2026, with 0021 applied. Without `migrations/optional/0021_page_records.sql` and `PCC_PRIVATE_DATA_KEY` the page says "Not set up yet" and nothing else changes. See [switching on outings](../operations/PAGES-PRODUCTION-CICD.md#switching-on-outings).

## Behaviour

- Everything is entered by hand. There are no photos, maps, place lookups, reminders or outside services, and nothing saved here appears on the homepage or in the planner. The homepage only has a tile that opens the page.
- An outing needs a title and a date. The date is exact, a month and year, or only a year, from 1900 to 2099. A rough date is stored and shown as rough: a month has no day, and a year has a group of its own, "Some time in 2009", after that year's months. The year view marks months only.
- An exact date can have a last day, up to 366 days in all. The rest is optional: who with, what was spent, whether you would do it again, a note, up to 30 places visited in order, and up to 20 details of your own, each a label and a value.
- What was spent is a list of up to 200 rows: date, item, quantity, amount and notes. Only the item is required. The quantity is free text, such as "2" or "1.5 kg", and the amount is the total of the line in rupees (whole paise), not a price for one. An amount that is not known yet is counted as not known, never as nothing. A row can have a date outside the outing, or none. A row with only a date is not saved.
- The form shows the rows as a table by day, with what came before the trip, after it or has no date in groups of their own. Each group has its total and "Add a row", and the whole trip has one below. A total says how many amounts are missing. Days without a row are offered as buttons, at most three: on a long trip the next ones after the last day filled in.
- Enter goes to the same column of the next row, or after the last row of a group adds one, unless that row is still empty. Tab goes to the next cell. A row whose date is changed moves to its new day when the date field is left.
- An opened outing shows the same table to read, and its total stands beside its kind and days. On a phone or in a narrow window a row is one line, and in the form the tapped one opens as a card.
- "Save and add another", or Ctrl+Enter, clears the form and keeps the date and how exact it is, so that a year can be filled in quickly.
- Dates after today are under "Coming up". They move into the year by themselves. This month or this year alone counts as past.
- The year is chosen from the years that have outings. Search covers every year, places, details, items and their notes included, and runs in the browser. The first 100 rows are drawn, and the rest on request.
- A saved change shows the green toast at the top right, with Undo in it, for ten seconds and also after leaving the page, as in [Bills](bills.md). Only the latest change can be undone: the toast goes away when another change is made, or when that outing turns out to have been changed elsewhere. Taking back a delete saves the outing again under a new id. What is being typed stays. An Undo that fails is offered again, unless the outing was changed elsewhere.
- A save that takes long, was refused or has no answer is said at the top of the page and stays until it is dealt with. On other pages it shows an amber toast with "Open Outings". "Not found" is said only from 30 seconds after the answer was given up.
- Only one form is open at a time, and leaving with unsaved typing asks first.

## Storage

One encrypted record for each outing in `page_record`, kind `outing`: see [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server). The content has a version, `v`, so that a field can be added without a migration. An older release shows an outing with a newer version as one it can't open, and leaves it alone.

- Version 1 had one cost. Version 2 has the money rows instead. The page opens version 1 with that cost as one row, "Cost", without a date, and no cost as no rows. The record itself changes only when that outing is saved.
- The Worker takes both versions, and keeps and sends each as it was saved. A page still open from before version 2 therefore works on until any outing has been saved in version 2. From then on it can't load the list until it is reloaded. It can't replace a version 2 outing, because its revision is older.
- **Way back:** a release from before version 2 lists each version 2 outing under "can't be opened", with "Nothing has been deleted", and shows all others as usual. Go forward again to get them back. Until then, don't choose "Keep what I typed" in a form that was open during the change: that replaces the newer version.

There is room for 2,000 outings. The page says when 95% is used; past the limit a new one is refused and what was typed stays. One outing can be 72 KB, less 64 bytes for the request around it. All other fields at their fullest, in the widest script, leave room for 200 rows with 70 plain letters each, or 150 rows with 40 of the widest. The form counts the bytes and refuses more, and what was typed stays.

Under `/api/v1/library/outings`, served with Notes, so an earlier page that is still open sees no new capability:

- `GET` returns up to 200 outings or 256 KB. Sealed dates cannot be sorted by the database, so the page reads all of them: the first reply names where each further part starts, and the browser reads those side by side. That is one round of requests up to 200 outings, and two for up to 2,000 of ordinary size.
- `POST` adds one. `PATCH` and `DELETE` on `/<id>` name the revision they replace, so an older copy never overwrites a newer one.
- `POST /reconcile` answers whether a write happened, by its original key. After a lost reply the page asks this and never sends the write again by itself. A failed Undo that you try again keeps its id and key, so it is applied once. A copy that the browser itself sends when a connection drops is answered as the same change.
