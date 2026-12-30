# Outings

Owner-only page at `/outings`. Signing in is enough. Live since 30 December 2026, with 0021 applied. Without `migrations/optional/0021_page_records.sql` and `PCC_PRIVATE_DATA_KEY` the page says "Not set up yet" and nothing else changes. See [switching on outings](../operations/PAGES-PRODUCTION-CICD.md#switching-on-outings).

## Behaviour

- Everything is entered by hand. There are no photos, maps, place lookups, reminders or outside services, and nothing saved here appears on the homepage or in the planner. The homepage only has a tile that opens the page.
- An outing needs a title and a date. The date is exact, a month and year, or only a year, from 1900 to 2099. A rough date is stored and shown as rough: a month has no day, and a year has a group of its own, "Some time in 2009", after that year's months. The year view marks months only.
- An exact date can have a last day, up to 366 days in all. The rest is optional: who with, what was spent, whether you would do it again, a note, up to 30 places visited in order, and up to 20 details of your own, each a label and a value.
- What was spent is a list of up to 200 rows: date, item, quantity, unit, amount and notes. Only the item is required. The quantity is a number above zero with up to four decimals. The unit is short text: common ones such as kg, litre and night are offered, and any other can be typed, also without a quantity. The amount is the total of the line in rupees (whole paise), not a price for one, and is never multiplied by the quantity. An amount that is not known yet is counted as not known, never as nothing. A row can have a date outside the outing, or none. A row with only a date is not saved.
- The form shows the rows as a table by day, with what came before the trip, after it or has no date in groups of their own. Each group has its total and "Add a row", and the whole trip has one below. A total says how many amounts are missing. Days without a row are offered as buttons, at most three: on a long trip the next ones after the last day filled in.
- Enter goes to the same column of the next row, or after the last row of a group adds one, unless that row is still empty. Tab goes to the next cell. A row whose date is changed moves to its new day when the date field is left.
- Buttons move a row up or down among the rows of the same date, and that order is saved. The first and last have the matching button switched off. Rows of different dates stay in the order of their dates.
- An opened outing shows the same table to read, and its total stands beside its kind and days. On a phone or in a narrow window a row is one line, and in the form the tapped one opens as a card.
- "Save and add another", or Ctrl+Enter, clears the form and keeps the date and how exact it is, so that a year can be filled in quickly.
- Dates after today are under "Coming up". They move into the year by themselves. This month or this year alone counts as past.
- The year is chosen from the years that have outings. Search covers every year, places, details, items and their notes included, and runs in the browser. The first 100 rows are drawn, and the rest on request.
- A saved change shows the green toast at the top right, with Undo in it, for ten seconds and also after leaving the page, as in [Bills](bills.md). Only the latest change can be undone: the toast goes away when another change is made, or when that outing turns out to have been changed elsewhere. Taking back a delete saves the outing again under a new id. What is being typed stays. An Undo that fails is offered again, unless the outing was changed elsewhere.
- A save that takes long, was refused or has no answer is said at the top of the page and stays until it is dealt with. On other pages it shows an amber toast with "Open Outings". "Not found" is said only from 30 seconds after the answer was given up.
- Only one form is open at a time, and leaving with unsaved typing asks first.

## Without a connection

The page can be read from a copy on the device, and outings can be added, edited and deleted. The changes wait on the device and are sent later. See [who can read it and when it is cleared](../security/BOUNDARIES.md).

- Opening Outings with a connection saves the copy, and so does every change that the server has confirmed. The server's answer always replaces it. A device on which Outings has not been opened since the last sign-out has none, and the copy is as old as the last visit to this page on that device.
- Opened without a connection, the app offers "Open your outings", and `/outings` shows them at once. The page says "Offline" and, for example, "Saved copy from 30 Dec, 18:40". Search, years, the money table and everything else to read work as usual. The other pages say that they need a connection.
- In an app that is already open, an Outings page that was loaded stays. One that was not loaded yet shows the copy until the connection is back. What is being typed over the copy is never dropped: the page changes over, or loads again, once it is saved or cancelled.
- Where nothing is kept on the device (another person's computer that is only remembered, or the switch of the offline app is off), add, edit and delete are off without a connection, and the page says why.
- The parts are `outings-copy.ts` (the rules), `copy-store.ts` (the browser database), `outings-keeper.ts` (when to save and clear) and `SavedOutings.tsx` in `apps/web/src/offline/`.
- The database `taiyou-device`, version 2, has a store `state` with one record (whose copy, the session, the times), a store `outings` with `id`, `revision` and the content as it was saved, and since version 2 a store `waiting` for changes that are not sent yet. Going from version 1 to 2 only adds that store. A tab of the earlier release lets go of the database when it is asked. This release also opens a later version.
- A record that is damaged or of a later version is counted as one that can't be opened, and the others are shown. A copy above 20 MB is not saved, and the one before it stays with its date. If the browser refuses, loses or clears its storage, there is no copy and everything else works.

### Changes that wait to be sent

- An outing with a waiting change is marked "Waiting to send". The panel "Waiting on this device" counts the changes and lists the deletes, each with "Bring back". They survive a reload. When the first one waits, the page asks the browser for storage that it does not clear by itself (`navigator.storage.persist()`), which the browser may refuse.
- There is one waiting change for each outing: a second one replaces the first, and an outing that was added and deleted again before it was sent leaves nothing. A change typed over another one that was replaced meanwhile, as in a second tab, is refused, and what was typed stays.
- They go out by themselves, one after the other, once the app is open with a connection and a session, on any page. After a failure they are tried again after 5, 15 and then every 60 seconds, and when the page is shown again. An online save that finds no server, gets no usable answer or meets the end of the session waits in the same way.
- **Nothing is entered twice.** A change keeps its id and key, so the server answers a second copy as the same change, also when two tabs send it. When a waiting change is edited after it was sent without an answer, `/reconcile` is asked first what became of the earlier one. Until that is known, at most 30 seconds, the new one is not sent.
- **Nothing is overwritten.** A change names the revision it replaces. If the outing was changed or deleted elsewhere, the server refuses it, the saved version stays in the list, and the panel shows where both differ. The person chooses "Use my change" or "Use the saved version", which is possible once the saved version has been read again. A choice names that revision, so one more change elsewhere asks again. A delete of an outing that is gone already is simply done.
- A change that the server does not accept, or for which there is no room, is marked "Not sent" and stays, with "Send again" and "Drop my change".
- If the sign-in has ended, the changes stay. The page that was opened without a connection says "Sign in to send the changes that wait on this device" and does not go to the sign-in page by itself. Signing out with waiting changes asks first, then removes them with the copy.
- When they are hidden and when they are removed: [security boundaries](../security/BOUNDARIES.md).
- The parts are `outings-waiting.ts` (what a waiting change is, and what each event makes of it) and `outings-sender.ts` in `apps/web/src/offline/`, and `OutingsWaiting.tsx` beside the page.
- **Way back:** a release from 30 December 2026, which has version 1, opens version 2 and leaves the waiting changes alone, but does not show or send them, and its sign-out removes them without asking. An earlier release, and the switch, remove the whole database. Before either, open the app once on each device with a connection until nothing waits.

## Storage

One encrypted record for each outing in `page_record`, kind `outing`: see [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server). The content has a version, `v`, so that a field can be added without a migration. An older release shows an outing with a newer version as one it can't open, and leaves it alone.

- Version 1 had one cost. Version 2 had money rows instead, with a quantity of any text. Version 3 has the quantity as a number and a unit beside it.
- The page opens version 1 with its cost as one row, "Cost", without a date, and no cost as no rows. From version 2, "4" becomes the number 4, and "1.5 kg" or "1.5kg" becomes 1.5 and "kg". Any other text, such as "a few" or "2 x 3", goes in front of the notes of that row. Notes can have 125 letters, not 100 as in version 2, so the longest of both fit.
- The record itself changes only when that outing is saved, and Undo puts back what was saved before, in its own version. A version 2 outing close to the size limit can be slightly larger in version 3. It opens and can be deleted, but saving an edit is refused, as for any outing that is too large, until something is shortened.
- The Worker takes all three versions, and keeps and sends each as it was saved. A page still open from an earlier release therefore works on until any outing has been saved in a later version than it knows. From then on it can't load the list until it is reloaded. It can't replace such an outing, because its revision is older.
- **Way back:** a release from before version 3 lists each version 3 outing under "can't be opened", with "Nothing has been deleted", and shows all others as usual. Go forward again to get them back. Until then, don't choose "Keep what I typed" in a form that was open during the change: that replaces the newer version.

There is room for 2,000 outings. The page says when 95% is used; past the limit a new one is refused and what was typed stays. One outing can be 72 KB, less 64 bytes for the request around it. All other fields at their fullest, in the widest script, leave room for 200 rows with a quantity, a unit and 55 plain letters each, or 150 rows with 35 of the widest. The form counts the bytes and refuses more, and what was typed stays.

Under `/api/v1/library/outings`, served with Notes, so an earlier page that is still open sees no new capability:

- `GET` returns up to 200 outings or 256 KB. Sealed dates cannot be sorted by the database, so the page reads all of them: the first reply names where each further part starts, and the browser reads those side by side. That is one round of requests up to 200 outings, and two for up to 2,000 of ordinary size.
- `POST` adds one. `PATCH` and `DELETE` on `/<id>` name the revision they replace, so an older copy never overwrites a newer one.
- `POST /reconcile` answers whether a write happened, by its original key. After a lost reply the page asks this. Only a change that waits on the device is sent again by itself, with its own id and key. A failed Undo that you try again keeps its id and key, so it is applied once. A copy that the browser itself sends when a connection drops is answered as the same change.
