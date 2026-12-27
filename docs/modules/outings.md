# Outings

Owner-only page at `/outings`. Signing in is enough. Built, not switched on: without `migrations/optional/0021_page_records.sql` and `PCC_PRIVATE_DATA_KEY` the page says "Not set up yet" and nothing else changes. See [switching on outings](../operations/PAGES-PRODUCTION-CICD.md#switching-on-outings).

## Behaviour

- Everything is entered by hand. There are no photos, maps, place lookups, reminders or outside services, and nothing appears on the homepage or in the planner.
- An outing needs a title and a date. The date is exact, a month and year, or only a year, from 1900 to 2099. A rough date is stored and shown as rough: a month has no day, and a year has a group of its own, "Some time in 2009", after that year's months. The year view marks months only.
- An exact date can have a last day, up to 366 days in all. The rest is optional: who with, cost in rupees (whole paise), whether you would do it again, a note, up to 30 places visited in order, and up to 20 details of your own, each a label and a value.
- "Save and add another", or Ctrl+Enter, clears the form and keeps the date and how exact it is, so that a year can be filled in quickly.
- Dates after today are under "Coming up". They move into the year by themselves. This month or this year alone counts as past.
- The year is chosen from the years that have outings. Search covers every year, places and details included, and runs in the browser. The first 100 rows are drawn, and the rest on request.
- Undo takes back the latest change until the page is reloaded. Taking back a delete saves the outing again under a new id. An Undo that fails is offered again, unless the outing was changed elsewhere.
- Only one form is open at a time, and leaving with unsaved typing asks first.

## Storage

One encrypted record for each outing in `page_record`, kind `outing`: see [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server). The content has a version, `v`, so that a field can be added without a migration. An older release shows an outing with a newer version as one it can't open, and leaves it alone.

There is room for 2,000 outings. The page says when 95% is used; past the limit a new one is refused and what was typed stays. The largest outing the form allows always fits.

Under `/api/v1/library/outings`, served with Notes, so an earlier page that is still open sees no new capability:

- `GET` returns up to 200 outings or 256 KB. Sealed dates cannot be sorted by the database, so the page reads all of them: the first reply names where each further part starts, and the browser reads those side by side. That is one round of requests up to 200 outings, and two for up to 2,000 of ordinary size.
- `POST` adds one. `PATCH` and `DELETE` on `/<id>` name the revision they replace, so an older copy never overwrites a newer one.
- `POST /reconcile` answers whether a write happened, by its original key. After a lost reply the page asks this and never sends the write again by itself. A failed Undo that you try again keeps its id and key, so it is applied once. A copy that the browser itself sends when a connection drops is answered as the same change.
