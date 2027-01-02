# Expenses

Owner-only page at `/expenses`: what was spent, month by month, in a table that works like a spreadsheet. Signing in is enough. It uses the table of [Outings](outings.md) (0021) and the same key, so it needs no migration, secret or switch.

## The table

- The columns are date with its time, amount, what (what it was for, such as Metro), quantity, where (a shop, place, app or website), category, type (need, want or saving), paid with, paid by and note. What, quantity, where, the time and the note are optional. Paid by appears once there is a second person. The last row is always an empty one.
- **Days.** In an order by date, oldest or newest first, the rows of a day stand under a row of their own, such as "2 Jan · 2 expenses · ₹500". It is a button that closes and opens the day. All days are open when the page or another month opens, and what was closed is not kept. Rows below a day show only their time; the date is still there for a screen reader and when rows are copied. The number and the sum follow the search and the filters, and savings are named apart. Any other order is one flat list with the date and time on each row.
- **A closed day hides nothing that needs the person.** A row that is in use or not finished stays in sight below it. A day opens by itself when a row is added to it, pasted into it, moved to it or brought back with Undo, and when a row in it is finished with Enter or Done. Saving in another day leaves it closed. New rows that are not saved yet, and "Add a row", stand after the last day and in no day, and show their date.
- **Editing.** Only the Edit button at the end of a row opens it. A click on the row does nothing, so its text can be read and selected. While it is open, its cells are fields, and Done and Delete take the place of Edit. Leaving the row saves it too. "Add a row" opens the empty one.
- **Quantity** is a number with an optional unit, such as `2` or `1.5 kg`, in one field. The amount stays the total that was paid, and nothing is worked out from the two. Once a number is typed, units are offered, those used last first. Any other unit of up to 20 letters can be typed. A number such as `1E+05`, as Excel can write it, is refused.
- **Widths follow the content** (`expenses-widths.ts`). Date, amount, category, type, paid with and paid by take what they need. What, where and the note share the rest by what they hold, so an empty note takes little. Text goes on in the next line and is never cut off. The date takes less below a day, where only the time is shown. All columns and their headings are centred. The rows of the days, the number of expenses beside the total and what is missing in a row start on the left, and so does the text beside the amount on a phone. Only saved rows count, so widths change when a row is saved, when one is opened or closed, or when the month changes, and never while typing. In an open row the date and its time stand below each other. A narrow cell gets a wider field while it is edited.
- Tab and Shift+Tab move between the cells of an open row. Enter saves and closes it, with the focus on Edit. In the last row Enter, and Tab after Delete, go on to a new one. Esc puts back what the cell held.
- The time is a time of day in India. It is never filled in, and a row without one is complete. It is shown alone below its day, or with the date, such as "17 Jan, 3:07 pm", and edited in a field of its own in the same cell, with the shared picker (`core/TimeField.tsx`). Enter opens the choices and, after typing, closes them. Esc closes them and puts the time back. They float over the table, so that its scroll area does not cut them off.
- Within a day, rows are sorted by time. Those without a time follow in the order they were added.
- A new row starts with the date of the row entered last, or today. The type follows the category until another one is chosen.
- **What and where have a list** (`ExpenseSuggest.tsx`), in the table and in the form. It opens with a click, an arrow key or typing, holds the entries of your list and then those used in this month and the one before, and typing narrows it. With nothing to offer it says so. "Keep in my list" is its last entry. The arrow keys move in it, Enter takes an entry and Esc closes it. The focus stays in the field. The list of the browser was not enough: it stays closed without a word when it has no entry that fits.
- **Who wins when a field fills itself in:** what the person chose, then the fixed default of "Your lists", then what was used at that place or for that What last time, and then what was used last. What and where stay empty unless a default was chosen; the category is also taken from a place or a What that is known. A What that the person gave and that belongs to exactly one category, in the list and in recent expenses, brings that category along, also over the default one. A category that the person chose is never changed. The table follows the same rule. The form says "as last time" only when that is where the choice came from.
- A row is saved when it is left and has an amount and a category. One that is not complete stays, says what is missing, and is asked about before signing out or closing the tab. It is kept only while the page is open, also without a connection.
- Deleting and pasting offer Undo.
- Rows can be searched, narrowed by category, type, payment and person, and sorted by a column. The total row follows. The search finds the name of a person, but not "Me", because that would find nearly everything; the filter for who paid does.
- On a phone the amount and the date stand on the left, and beside them what and where, then the rest, and the note. Who paid is shown only when it is not "Me". The newest 15 are shown first. On a computer it is 150. A day is never cut, and the list goes on to a row that is in use, unfinished or just changed. A button shows the rest.
- A page that stays open goes on to the new month when it begins, unless another month was chosen, a form is open or a row is not finished.
- "Add expense" opens a form that starts with what it was. See [The form](#the-form).

## The form

- It is read as What, quantity, category, Where, amount, when, paid with, paid by and note. On a wide screen it has two halves: what it was, and when and how it was paid. On a narrow one they follow each other. Only a category and an amount are needed. The form opens on What, and after an error the first wrong field in that order gets the focus.
- Until the person chooses a category, the chips below What come from the list and recent expenses of every category. They stay in place when a tap fills the category in. An entry that the owner hid is not offered because it was used.
- The day is picked in a small calendar that is always there (`ExpenseCalendar.tsx`), with Today and Yesterday as shortcuts. Every day from 2000 to 2099 can be chosen, also one that is still to come. The arrow keys move between the days, and Page Up and Page Down between the months.
- The spend type is a small choice beside the category that sets it.
- The line beside Save says the whole expense in words, and what is still missing. It is no live region. A screen reader reads it as the description of Save.
- On a phone Save stays above the bar at the bottom, and on a low computer screen at the bottom of the window. Chips are 36 px high with a mouse and 44 px on any device with a touch screen.

## Your lists

"Your lists" holds the categories with their limits, What for each category, Where, Paid with and Paid by. Entries can be added, renamed, put in order and hidden, and never deleted.

- An expense names its method and its person by id, so a new name also changes earlier expenses. What and where are text: the list only offers them, and renaming an entry changes no expense.
- Each list says what a new expense starts with: one entry, or "As last time". Until the owner chooses, that is "As last time" for Paid with, "Me" for Paid by and nothing for the others. What has a start for each category.
- "Me" can't be hidden, and one payment method always stays.
- Transport offers a few entries to add with one tap. Places used twice or more, and every What that was used, are offered too.
- **Adding while entering.** "Add new" in Paid with and Paid by adds the name at once and selects it, in the form and in a cell of the table. A new What or Where is simply used, and "Keep in my list" adds it. In the form the last action wins: a tap on an entry drops a name that is still typed for the same field, and until then no entry is marked. In the table a name is taken when its cell is left, but not when another window or tab takes the focus.
- A name typed in the add field of "Your lists" goes into the list where it was typed when another list, another category or an error elsewhere is shown. One that can't be added stays in its field and says why.
- An expense never waits for its name. The name is kept on the device, also without a connection, and goes into the lists by itself. If the device can’t keep it, closing the tab asks first until the server has it. Until then another device shows "A person who is missing" or "A method that is missing", and keeps the id.
- A new entry gets its id from a hash of its name, so the same entry made on a phone and on a laptop is one entry. If a name is lost before it is saved, for example on a remembered computer that is closed, adding it again brings it back for its expenses. If the same entry was renamed elsewhere meanwhile, the expense follows the new name.
- Two devices can change the lists. Only what was changed here is put over what is saved, and no entry of either is dropped. The same thing changed in two ways is asked about.
- Changing the lists themselves needs a connection.

## Pasting from Excel or Google Sheets

- Copied cells fill the columns to the right of the cell they are pasted into. A first row with the names of the columns is understood, in any order. "Place", "Shop" and "Paid to" are read as Where. "Item", "Description", "Particulars" and "For" are read as What. "Qty" is read as Quantity, and a column "Unit" beside it is joined to it, unless the quantity has a unit already. No heading has moved from one column to another.
- Once the first row is known to be headings, no cell is placed by its position. Two known headings without a date, time or amount beside them are enough, or one that stands over a fitting value. Text under a heading that is not known ("Remarks"), or under a second one for What or Where ("Item" and "Description"), goes to the note if the sheet has no note column. Several such texts are joined with a comma. Anything else without a place, such as "Balance", is named, and nothing is pasted. A column without any values is left out.
- Without headings the order is the one of the table, so What stands before Where. The quantity takes part only when every row with something in its place holds a number, alone or with a usual unit, or when the paste starts there. So lists from before there was a quantity still fit, and a shop such as "7 Eleven" is not taken for one.
- Payment methods are known by their names and by usual spellings, such as GPay for UPI or Sodexo for Pluxee. "Card" is the credit card, and a debit card is not guessed. A method or person that is not in the lists is marked, and a button adds it, for every pasted row that has it. Rows that do not say how they were paid take what a new row starts with, and the message after pasting says so, such as "Paid with: UPI for 12 rows". It names the person too when that is not "Me", and the headings that went to the note.
- Several rows are always added as new ones and never written over saved expenses. One row fills the row it is pasted into.
- Dates made of numbers are read with the day first. When one date in the list only works with the month first, all dates made of numbers are marked. A date without a year, an amount like `1,5`, a time that could be morning or evening, or a category that does not exist is marked in its cell with what was pasted, and the row is not saved until it is corrected.
- A time is read from the date cell (`17/01/2027 15:07`), or from a column of its own, which has the heading "Time" or stands right after the date. It needs am or pm, or the 24-hour clock: `15:07` and `09:30` are clear. `9:30` alone is marked, unless another time in the list shows the 24-hour clock. Seconds are left out. Midnight in the date cell, such as `17/01/2027 00:00`, is how Excel gives a date without a time, so it is read as no time. In a column of its own it stays 12:00 am.

## Colours

- Each category has one of twelve colours. It is stored as a name from a fixed list (`COLOURS`), never as a free value, and the page turns it into one colour for light and one for dark themes. A new category takes the first colour that no other has, and another can be chosen in "Your lists".
- Need, Want and Saving are indigo, ochre and green, and Want is also striped. This month is teal, and the month before is an ochre outline.
- A colour never stands without its name and figure. Bars and dots are at least 3:1 against what is behind them and text is at least 4.5:1, in all six themes. Keep this when a colour changes.
- "Over the limit" is in a red of its own (`--ex-warn`) that is not in the list, with an exclamation mark.

## Totals

- The month that is going on is compared with the same day of the month before. Other months are compared whole. Expenses entered for later days are shown apart until the day has come.
- Everything counts, whoever paid: in the total, the comparison, the types, the categories and the limits. When somebody other than "Me" paid something, a line below the total says who paid what.
- Savings are "put aside" and not counted as spent.
- Bills paid are read from [Bills](bills.md) by the day they were marked as paid, shown on their own line and added only in "Spent, with bills". Nothing is copied. Bills keeps the last 24 payments of each bill, so this line can be incomplete for old months. It is left out when Bills can't be read.
- A new expense with the amount of a bill paid within three days is asked about first. Pasted rows too.
- Money of an outing stays in Outings.
- There are ten categories to start with. Each can be renamed, hidden and given a monthly limit, and up to 40 are possible. A limit never stops a save.

## Without a connection

Expenses can be read from a copy on the device, and added, edited and deleted. The changes wait on the device and are sent later. Whose they are, who can read them and when they are cleared is the same as for [Outings](outings.md#without-a-connection): see [security boundaries](../security/BOUNDARIES.md). There is no PIN, by the owner's decision.

- **What is kept:** this month, the month before and your lists, each as the server last had it, and the changes that wait. Places are suggested from those two months. Opening Expenses with a connection saves the copy, and so does every confirmed save. Older months go from the copy with the next one. A page that has not read one of these leaves what is kept of it.
- Opened without a connection, the app offers "Open your expenses". Changing your lists, limits and bills needs a connection. A new way to pay or a new person can be added to an expense all the same.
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
- **Way back:** see [going back to an earlier release](#going-back-to-an-earlier-release).

## Storage and saving

- One sealed record for each month and one for your lists, of kind `expense` in `page_record`. The id of a month is its number, such as `20270100-0000-4000-8000-000000000000`, so two devices can't start it twice. **The database therefore shows which months hold expenses.** See [security boundaries](../security/BOUNDARIES.md).
- A month is emptied and never deleted, because the id of a deleted record can't be used again. The route refuses DELETE.
- A month holds 72 KB of JSON: about 1,000 expenses with a time, a place and a short note, 340 when place and note have all 80 letters, or about 135 when they do so in an Indian script. Sealed, a full month is 98,264 characters. The database takes 100,000, and the backup copies each record as it is, so neither needed a new limit. With a What of 80 letters too, a full month holds fewer. The lists hold up to 40 categories, 20 methods, 20 people, 60 places and 120 entries of What, and stay under the same 72 KB when all are full. The page warns at 90 percent and refuses more with what was typed still there.
- Every change is an operation on one expense: what it was and what it is now. Changes made within 0.8 seconds go out as one save, and saves go one after another. Each names the revision that it replaces.
- After a save from another device, or a lost answer, the month is read again and the operations are applied again. One that is already there does nothing. If the same expense was changed elsewhere, both versions are shown and the person chooses.
- A move to another month is added there first and then taken out of the old one. If the second step never happens, the page shows both dates, and both versions when they differ, asks which is right, and counts it once.
- An expense that was changed here and is gone from its month is looked for in the months next to it and in the current one. If it is not there, the question says that it was deleted or moved further away, because keeping it could then put it in two months.
- Undo of an added expense also takes back what the same person changed in it since. A change from another device is asked about.
- A month that can't be opened is skipped and named, and the other months are still saved.
- Text that looks like a card or account number is refused, in a What, a unit, a place, a note or a name in the lists.
- **Three shapes.** A month is saved as `v: 1`, as before, unless an expense in it has a What, was paid by somebody else or uses a method other than the first four. Then it is `v: 2`. With a quantity in it, it is `v: 3`. It goes back to the earlier shape when none is left. Only the expenses that need them have the two or four extra fields, so a month that is nearly full does not grow. The lists are `v: 2` once one of them or a default differs from the start. An earlier record reads as no What, no quantity, and paid by "Me". The stored method `card` is now called "Credit card".
- The server can't see the lists when it checks a month. It checks only the form of an id, and the page keeps and names one that it does not know.

### Going back to an earlier release

**From a release with quantities (`40bbe6e5` or later) to `9694f58b` or `c3f3cfb5`**, which have the same Expenses code, the same holds for `v: 3` as below for `v: 2`. Checked with the code of `c3f3cfb5`: it shows a month with a quantity as one that can't be opened, adds nothing to it and drops nothing from it, also over an open page. That is the whole month, not only the expense. A change that waits with a quantity is marked, so it is neither sent without it nor removed at the sign-out there. Months without a quantity and the lists go on working.

Checked with the code of `80730101` over the same database and the same device:

- **Nothing is lost or overwritten.** The earlier release shows a `v: 2` month as one that can't be opened, and the lists as locked with the first categories. It changes neither. Months in `v: 1` go on working, also for adding. After going forward again all of it is there.
- **An open page of the earlier release** over the new site can't read a `v: 2` record and says that it couldn't load. What is changed there waits on the device and goes out after the page is reloaded.
- **Waiting changes.** One that needs the second shape, and any later change of the same expense, is stored as `v: 2` with a mark on the profile. So an earlier release neither sends it cut short nor shows it, and its sign-out does not remove it. It goes out with the new release after the next sign-in of the same person. Names that wait are marked in the same way.
- A page of the new release that stays open over the earlier site is refused, says so, and keeps its changes on the device. Without a device store, on a remembered computer, they stay only in the open page.
- Before going back, open the app once on each device with a connection until nothing waits. Otherwise what waits stays there, unencrypted and not shown, until the new release is back.
- A release that knows only Outings leaves the waiting expenses alone, but does not show or send them. Its sign-out removes the ones in the first shape without asking.

## Not built

Changing the lists without a connection, repeating expenses, export to a file, a year view, search across months, and Outings money beside the total.

## Code

`packages/shared-core/expenses.ts` (content and limits), `apps/api/src/modules/library/expenses-route.ts`, and `apps/web/src/modules/expenses/`: `expenses-model.ts` (rules and totals), `expenses-paste.ts`, `expenses-widths.ts`, `expenses-client.ts` (reading and saving), `ExpenseTable.tsx`, `ExpenseForm.tsx`, `ExpenseSuggest.tsx`, `ExpenseCalendar.tsx`, `ExpenseSettings.tsx`, `ExpenseMark.tsx` and `ExpensesPage.tsx`. In `apps/web/src/offline/`: `expenses-waiting.ts` (what waits, and what each event makes of it), `expenses-queue.ts` (the list in memory and on the device), `expenses-copy.ts`, `expenses-keeper.ts` and `SavedExpenses.tsx`. Tests are in `tests/expenses.test.cjs` and `tests/offline-app.test.cjs`. The page is part of the main script, so the web package has no extra file.
