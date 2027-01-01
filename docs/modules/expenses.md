# Expenses

Owner-only page at `/expenses`: what was spent, month by month, in a table that works like a spreadsheet. Signing in is enough. It uses the table of [Outings](outings.md) (0021) and the same key, so it needs no migration, secret or switch.

## The table

- The columns are date with its time, amount, where (a shop, place, app or website), category, type (need, want or saving), paid with (UPI, card, cash or bank transfer) and note. The time, where and the note are optional. Cells are edited in place, and the last row is always an empty one.
- Tab and Shift+Tab move between cells. Enter goes to the next row, Shift+Enter to the one above, and Enter in the last row starts a new one. Esc puts back what the cell held.
- The time is a time of day in India. It is never filled in, and a row without one is complete. It is shown with the date, such as "17 Jan, 3:07 pm", and edited in a field of its own in the same cell, with the shared picker (`core/TimeField.tsx`). Enter opens the choices and, after typing, closes them. Esc closes them and puts the time back. They float over the table, so that its scroll area does not cut them off.
- Within a day, rows are sorted by time. Those without a time follow in the order they were added.
- A new row starts with the date of the row entered last, or today, and with the last payment method. The type follows the category until another one is chosen.
- While a place is typed, those used in this month and the one before are suggested. A place that is known fills in the category and the payment method used there last, in a new row and only where the person has not chosen them. Where stands before the category for this reason.
- A row is saved when it is left and has an amount and a category. One that is not complete stays, says what is missing, and is asked about before signing out or closing the tab. It is kept only while the page is open.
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

Adding without a connection (the operations could wait on the device), repeating expenses, export to a file, a year view, search across months, and Outings money beside the total.

## Code

`packages/shared-core/expenses.ts` (content and limits), `apps/api/src/modules/library/expenses-route.ts`, and `apps/web/src/modules/expenses/`: `expenses-model.ts` (rules and totals), `expenses-paste.ts`, `expenses-client.ts` (reading and saving), `ExpenseTable.tsx`, `ExpenseForm.tsx`, `ExpenseSettings.tsx`, `ExpenseMark.tsx` and `ExpensesPage.tsx`. Tests are in `tests/expenses.test.cjs`. The page is part of the main script, so the web package has no extra file.
