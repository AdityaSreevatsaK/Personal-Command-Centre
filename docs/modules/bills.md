# Bills and renewals

Owner-only page at `/bills`. Signing in is enough. Live since 24 December 2026 (release PR232); `0016_bill_records.sql` was applied the same day with the owner's approval. The owner has not yet confirmed using it.

## Behaviour

- Everything is entered by hand. There is no bank connection, and the app never pays or cancels anything with a provider.
- A bill has a name, a category, a payment label (UPI autopay, card, bank or cash), a next date and an amount in rupees, stored as whole paise. A varying bill has no amount: it is estimated from its last three payments, and "Paid" asks what was paid.
- Card and account numbers have no place here. A name, category or note holding nine digits together, or groups of four or more digits making twelve, is refused by the page and by the server.
- A value that looks like a slip is questioned before it is saved, in the browser only: "Save anyway" saves it, "Change it" returns to the field. Only a new or changed value is questioned, and any edit withdraws the question. "Save anyway" does nothing for the first 0.6 seconds, because the page can scroll it under a finger that taps Save twice. The rule is `billSlips` in `bills-model.ts`:
  - an amount more than 5 times the highest, or under a fifth of the lowest, of the bill's kept payments and saved amount. With nothing to compare, or after a change of cycle, only above ₹5,00,000;
  - a next date more than a year ago, or more than a year ahead and over a month beyond one cycle;
  - a gap of more than 400 days, 104 weeks, 60 months or 10 years.
- Dates come from `nextDate` in `packages/shared-core/recurrence.ts`, counted from the first date, so a month end or 29 February returns. "Always the last day of the month" is for a bill that starts in a short month.
- Paying or skipping moves on by exactly one date, even when late. Starting a paused bill again moves to its next date from today.
- While a change is being saved, and for 0.6 seconds after the list changes, the buttons that save wait. A second press on Paid therefore never records a second payment, or one for the bill that moved into its place.
- A save without an answer is looked for, not sent again. "Not saved" is said only from 30 seconds after the answer was given up.
- A saved change shows the green toast at the top right, with Undo in it. It stays for ten seconds, longer while the pointer or the focus is on it, also after leaving the page. F8 moves the focus to Undo.
- Undo saves the earlier document again as a new revision. Only the latest change can be undone: the toast goes away when another change is made, or when the bills turn out to have been changed elsewhere. An Undo that fails is offered again, unless the bills were changed elsewhere.
- A save that takes long, was refused or has no answer is said at the top of the page, not in green, and stays until it is dealt with. On other pages a refused or unanswered save shows an amber toast with "Open Bills", which stays too.
- The page totals the next 30 days, a usual month and a usual year. Paused and cancelled bills are left out.
- Every three months the page offers an autopay check-up, a list to compare with the UPI app and card statement. It is shown on this page only.

## Storage

All bills are one encrypted document in `bill_record`, kind `bill`, id `bills`. The table also holds the list of [festivals hidden from the homepage](feature-tranche.md#festivals-page), id `hidden-festivals`; neither touches the other. See [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server). Every write names the revision it replaces, so a second tab never overwrites the first. The last 24 payments of each bill are kept. The document is limited to 72 KB, about 55 bills with full histories; the page says when it is nearly full, and refuses to save past the limit.

`GET /api/v1/library/bills` returns the document; `POST` creates it and `PATCH` replaces it. These need the same origin, the CSRF token and an idempotency key. The route is served with Notes, so an earlier page that is still open sees no new capability.

## Homepage line

`GET /api/v1/library/bills/summary` returns three counts and nothing else: bills due within seven days, bills past their date, and renewals to decide on. It is read after the planner summary. The homepage shows nothing when the read fails, when nothing is due, or before activation. No name or amount reaches the homepage.

## Older finance code

`modules/finance` is separate, unused and off. If it is ever switched on, its page stays out of the menu while Bills is there.

## Activation

Done in production on 24 December 2026. Without `migrations/optional/0016_bill_records.sql` and `PCC_PRIVATE_DATA_KEY`, the page says "Not set up yet" and the homepage shows nothing. For another site, follow [switching on bills](../operations/PAGES-PRODUCTION-CICD.md#switching-on-bills); each production step needs owner approval.
