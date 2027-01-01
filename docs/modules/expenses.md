# Expenses

Owner-only page at `/expenses`: what was spent, month by month, in a table that works like a spreadsheet. Signing in is enough. It uses the table of [Outings](outings.md) (0021) and the same key, so it needs no migration, secret or switch.

## The table

- The columns are date with its time, amount, where (a shop, place, app or website), category, type (need, want or saving), paid with (UPI, card, cash or bank transfer) and note. The time, where and the note are optional. Cells are edited in place, and the last row is always an empty one.
- Tab and Shift+Tab move between cells. Enter goes to the next row, Shift+Enter to the one above, and Enter in the last row starts a new one. Esc puts back what the cell held.
- The time is a time of day in India. It is never filled in, and a row without one is complete. It is shown with the date, such as "17 Jan, 3:07 pm", and edited in a field of its own in the same cell, with the shared picker (`core/TimeField.tsx`). Enter opens the choices and, after typing, closes them. Esc closes them and puts the time back. They float over the table, so that its scroll area does not cut them off.
- Within a day, rows are sorted by time. Those without a time follow in the order they were added.
- A new row starts with the date of the row entered last, or today, and with the last payment method. The type follows the category until another one is chosen.
- While a place is typed, those used in this month and the one before are suggested. A place that is known fills in the category and the payment method used there last, in a new row and only where the person has not chosen them. Where stands before the category for this reason.
- A row is saved when it is left and has an amount and a category. One that is not complete stays, says what is missing, and is asked about before signing out or closing the tab. It is kept only while the page is open, also without a connection.
- Deleting and pasting offer Undo.
- Rows can be searched, narrowed by category, type and payment, and sorted by a column. The total row follows.
- On a phone each expense takes two lines, or up to four below 375 px, and the newest 15 are shown first. On a computer it is 150. A button shows the rest.
- A page that stays open goes on to the new month when it begins, unless another month was chosen, a form is open or a row is not finished.
- "Add expense" is the quick form: an amount, where, a category and Save. The type, payment, date, time and note are one tap further.

## Pasting from Excel or Google Sheets

- Copied cells fill the columns to the right of the cell they are pasted into. A first row with the names of the columns is understood, in any order. "Place", "Shop" and "Paid to" are read as Where.
- Several rows are always added as new ones and never written over saved expenses. One row fills the row it is pasted into.
- Dates made of numbers are read with the day first. When one date in the list only works with the month first, all dates made of numbers are marked. A date without a year, an amount like `1,5`, a time that could be morning or evening, or a category that does not exist is marked in its cell with what was pasted, and the row is not saved until it is corrected.
- A time is read from the date cell (`17/01/2027 15:07`), or from a column of its own, which has the heading "Time" or stands right after the date. It needs am or pm, or the 24-hour clock: `15:07` and `09:30` are clear. `9:30` alone is marked, unless another time in the list shows the 24-hour clock. Seconds are left out. Midnight in the date cell, such as `17/01/2027 00:00`, is how Excel gives a date without a time, so it is read as no time. In a column of its own it stays 12:00 am.

## Colours

- Each category has one of twelve colours. It is stored as a name from a fixed list (`COLOURS`), never as a free value, and the page turns it into one colour for light and one for dark themes. A new category takes the first colour that no other has, and another can be chosen in "Categories and limits".
- Need, Want and Saving are indigo, ochre and green, and Want is also striped. This month is teal, and the month before is an ochre outline.
- A colour never stands without its name and figure. Bars and dots are at least 3:1 against what is behind them and text is at least 4.5:1, in all six themes. Keep this when a colour changes.
- "Over the limit" is in a red of its own (`--ex-warn`) that is not in the list, with an exclamation mark.

## Totals

- The month that is going on is compared with the same day of the month before. Other months are compared whole. Expenses entered for later days are shown apart until the day has come.
- Savings are "put aside" and not counted as spent.
- Bills paid are read from [Bills](bills.md) by the day they were marked as paid, shown on their own line and added only in "Spent, with bills". Nothing is copied. Bills keeps the last 24 payments of each bill, so this line can be incomplete for old months. It is left out when Bills can't be read.
- A new expense with the amount of a bill paid within three days is asked about first. Pasted rows too.
- Money of an outing stays in Outings.
- There are ten categories to start with. Each can be renamed, hidden and given a monthly limit, and up to 40 are possible. A limit never stops a save.

## Without a connection

Expenses can be read from a copy on the device, and added, edited and deleted. The changes wait on the device and are sent later. Whose they are, who can read them and when they are cleared is the same as for [Outings](outings.md#without-a-connection): see [security boundaries](../security/BOUNDARIES.md). There is no PIN, by the owner's decision.

- **What is kept:** this month, the month before and the categories, each as the server last had it, and the changes that wait. Places are suggested from those two months. Opening Expenses with a connection saves the copy, and so does every confirmed save. Older months go from the copy with the next one. A page that has not read one of these leaves what is kept of it.
- Opened without a connection, the app offers "Open your expenses". Categories, limits and bills need a connection.
- Where nothing is kept on the device (another person's computer that is only remembered, or the switch of the offline app is off), Expenses needs a connection. A change that could not be sent then stays only in the open page, which says so.
- A month that is not in the copy, such as a new one that begins at midnight, can be added to. The page says that it is not on this device and shows only what was added here, without totals. What is there already is joined when the connection is back.
- A row with a waiting change has a clock. A notice counts them and lists the deletes, each with "Bring back". An expense that was added and deleted again before it was sent leaves nothing.
- With a device that keeps things, every change goes to the device first, also with a connection, so closing the page in the moment before the save loses nothing. The changes go out from any page, once there is a connection and a session: after 3, 10, 30 and then every 60 seconds, and when the page is shown again.
- **Merged into the current month.** The device queues single edits, one per expense, and never a whole month. To send them, the app fetches the server's latest month, applies the queued edits and stores the result, naming the revision it fetched as the one to replace.
- **Nothing is entered twice.** Before a try goes out, its key and the revision it replaces are noted on the device. The server takes only one save over each revision. So if the month still has that revision, the try has not arrived and sending again is safe. One further, the expense is there or the try can't arrive any more. Further still, an expense that is missing may have arrived and been deleted elsewhere, and the person is asked. An expense that is added, sent without an answer and deleted again is fenced off by saving the month once more.
- **Nothing is overwritten.** If the same expense was changed elsewhere, both versions are shown as above. The question comes again after a reload until it is answered.
- Two tabs work on one list. Each step is made on the list as it is on the device at that moment. Before a question, the month is read again, so that what the other tab has just saved is not taken for a change elsewhere.
- If the device can't keep a change because it is full or its storage is off, the page says so, keeps the change in memory, asks before closing and tries again.
- If the sign-in ends, the changes stay and go out after the next one by the same person. Signing out asks first, then removes them with the copy.
- **No new version of the database.** `taiyou-device` stays at version 2. The copy is one more record in its store `state`, and the changes lie in `waiting`, marked with `kind: 'expense'`. So nothing is moved at an update and waiting changes to Outings are not touched, also while a tab of the release before is open.
- **After a restore of the database to an earlier state**, reload every open page and, once nothing waits, sign out on each device: a page and the copy keep the higher revision that they know.
- **Way back:** a release that knows only Outings leaves the waiting expenses alone, but does not show or send them, and its sign-out removes them without asking. Before going back, open the app once on each device with a connection until nothing waits.

## Storage and saving


- One sealed record for each month and one for the categories, of kind `expense` in `page_record`. The id of a month is its number, such as `20270100-0000-4000-8000-000000000000`, so two devices can't start it twice. **The database therefore shows which months hold expenses.** See [security boundaries](../security/BOUNDARIES.md).
- A month is emptied and never deleted, because the id of a deleted record can't be used again. The route refuses DELETE.
- A month holds 72 KB of JSON: about 1,000 expenses with a time, a place and a short note, 340 when place and note have all 80 letters, or about 135 when they do so in an Indian script. Sealed, a full month is 98,264 characters. The database takes 100,000, and the backup copies each record as it is, so neither needed a new limit. The categories take 9 KB at most. The page warns at 90 percent and refuses more with what was typed still there.
- Every change is an operation on one expense: what it was and what it is now. Changes made within 0.8 seconds go out as one save, and saves go one after another. Each names the revision that it replaces.
- After a save from another device, or a lost answer, the month is read again and the operations are applied again. One that is already there does nothing. If the same expense was changed elsewhere, both versions are shown and the person chooses.
- A move to another month is added there first and then taken out of the old one. If the second step never happens, the page shows both dates, and both versions when they differ, asks which is right, and counts it once.
- An expense that was changed here and is gone from its month is looked for in the months next to it and in the current one. If it is not there, the question says that it was deleted or moved further away, because keeping it could then put it in two months.
- Undo of an added expense also takes back what the same person changed in it since. A change from another device is asked about.
- A month that can't be opened is skipped and named, and the other months are still saved.
- Text that looks like a card or account number is refused, in a place, a note or a category's name.
- Records saved by a newer version of the app can’t be opened by an older one, which says so and does not change them.

## Not built

Changing categories and limits without a connection, repeating expenses, export to a file, a year view, search across months, and Outings money beside the total.

## Code

`packages/shared-core/expenses.ts` (content and limits), `apps/api/src/modules/library/expenses-route.ts`, and `apps/web/src/modules/expenses/`: `expenses-model.ts` (rules and totals), `expenses-paste.ts`, `expenses-client.ts` (reading and saving), `ExpenseTable.tsx`, `ExpenseForm.tsx`, `ExpenseSettings.tsx`, `ExpenseMark.tsx` and `ExpensesPage.tsx`. In `apps/web/src/offline/`: `expenses-waiting.ts` (what waits, and what each event makes of it), `expenses-queue.ts` (the list in memory and on the device), `expenses-copy.ts`, `expenses-keeper.ts` and `SavedExpenses.tsx`. Tests are in `tests/expenses.test.cjs` and `tests/offline-app.test.cjs`. The page is part of the main script, so the web package has no extra file.
