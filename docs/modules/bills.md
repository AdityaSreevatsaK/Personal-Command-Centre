# Bills and renewals

Owner-only page at `/bills`. Signing in is enough. Source candidate: not deployed or activated.

## Behaviour

- Everything is entered by hand. There is no bank connection, and the app never pays or cancels anything with a provider.
- A bill has a name, a category, a payment label (UPI autopay, card, bank or cash), a next date and an amount in rupees, stored as whole paise. A varying bill has no amount: it is estimated from its last three payments, and "Paid" asks what was paid.
- Card and account numbers have no place here. A name, category or note holding nine digits together, or groups of four or more digits making twelve, is refused by the page and by the server.
- Dates come from `nextDate` in `packages/shared-core/recurrence.ts`, counted from the first date, so a month end or 29 February returns. "Always the last day of the month" is for a bill that starts in a short month.
- Paying or skipping moves on by exactly one date, even when late. Starting a paused bill again moves to its next date from today.
- Undo saves the earlier document again as a new revision. Only the latest change can be undone, until the page is reloaded.
- The page totals the next 30 days, a usual month and a usual year. Paused and cancelled bills are left out.
- Every three months the page offers an autopay check-up, a list to compare with the UPI app and card statement. It is shown on this page only.

## Storage

All bills are one encrypted document in `bill_record`, kind `bill`: see [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server). Every write names the revision it replaces, so a second tab never overwrites the first. The last 24 payments of each bill are kept. The document is limited to 72 KB, about 55 bills with full histories; the page says when it is nearly full, and refuses to save past the limit.

`GET /api/v1/library/bills` returns the document; `POST` creates it and `PATCH` replaces it. These need the same origin, the CSRF token and an idempotency key. The route is served with Notes, so an earlier page that is still open sees no new capability.

## Homepage line

`GET /api/v1/library/bills/summary` returns three counts and nothing else: bills due within seven days, bills past their date, and renewals to decide on. It is read after the planner summary. The homepage shows nothing when the read fails, when nothing is due, or before activation. No name or amount reaches the homepage.

## Older finance code

`modules/finance` is separate, unused and off. If it is ever switched on, its page stays out of the menu while Bills is there.

## Activation

Until the owner applies `migrations/optional/0016_bill_records.sql` and `PCC_PRIVATE_DATA_KEY` is set, the page says "Not set up yet" and the homepage shows nothing. Follow [switching on bills](../operations/PAGES-PRODUCTION-CICD.md#switching-on-bills); each production step needs owner approval.
