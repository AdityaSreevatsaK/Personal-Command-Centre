# Application launcher

The launcher is mounted in the authenticated workspace when its reviewed directory capability is available. The current hosted pilot has no Gateway port; it can optionally mount recorded-only intelligence, not Gateway. No real destinations or credentials are bundled.

- Browse owner-scoped categories and approved HTTPS links, ordered by configured order and opaque ID; search by category, label or host. Credentials, query strings, fragments, unsafe schemes and controls are rejected. External links open separately without referrer.
- The mounted directory uses a current authorised bounded view and retention proof. In the current shared assembly directory editing is read-only; the category/link CRUD foundation does not establish production write authority.
- A separate gateway-shortcuts capability enables persistent pin/unpin, recent-launch metadata and receipt reconciliation only with the same authenticated DB, independent current view and reviewed admission proof. Session-only shortcuts remain explicit when that capability is absent. No browser history or successful-visit tracking.
- Actual synthetic native HTTPS/Chrome acceptance passed pin/unpin/pin, held receipt reconciliation without replay, reload and logout denial (50281918710). Source promotion retained by master6f15062a. Targeted mounted CI 50471711925 also passed the unavailable-versus-empty shortcut state, disabled pin, link availability and zero unintended commands; the exact UI correction is merged. Actual independent production grants, retention, real destinations and backup/restore proof remain separate. Do not activate merely because synthetic tests passed.

The shared application supports an explicit request-scoped directory write provider on the same authenticated primary database. Without that provider, the existing directory remains read-only; an absent provider cannot confer write authority. The mounted route consumes the existing directory decoder, independently prepared original-command capture and allocation, retained directory view, and atomic guard. Exact-key reconciliation can resolve a retained attempt while ordinary writes are blocked. No separate ledger or caller-supplied identity is introduced. Actual hosted provider composition and locked end-to-end acceptance remain required.

The separately scoped ordinary primary mode uses the existing owner-wide transactional ledger with a distinct Gateway aggregate, row retention and canonical session/scope checks. Categories, links, shortcuts, and explicitly enabled imports use one atomic guarded batch with the original receipt, revision and epoch. No independent recovery proof is claimed. The limits are 30 categories and 300 links that exist; deleted ones do not count. A Planner save that broke off does not hold back a save here, which [settles it first](productivity.md). Imports add at most 20 records, skip exact duplicates, reject conflicts, and never overwrite. The latest unchanged import can be undone by its exact receipt; a later Gateway change conservatively disables undo. Restore or uncertain effects require quarantine and reconciliation. No private URLs or data are admitted. Existing independently authorised mode is retained. Production activation and native/browser acceptance remain separate.

Selected local export/preview has synthetic browser acceptance (50599581967): duplicate preview, invalid rejection, unchanged directory after reload, zero mutations and logout denial. Actual directory import remains gated by independent admission and recovery.

See [Application shortcuts and link-first views](gateway-shortcuts.md) for usage and limitations.


P1 news expansion occupies migration 0008; the separate Gateway 0009 candidate uses S06 aggregate discriminator and S07 disabled/drained ordinary-only preflight. Do not apply until independent native atomicity, receipt preservation and owner-local re-enable procedure are reviewed; no change to already applied migrations. No automatic import admission or replay.

### Ordinary Gateway integration acceptance
The verified workspace host supplies the current Gateway-scoped CSRF token to the existing directory transport. Mutation and original-key receipt checks still require current scope and server-side admission. The signed Pages Chromium regression exercises category and application CRUD, a deliberately lost synthetic acknowledgement (receipt lookup without replay), persistent favourites kept through an edit and bounded import/undo across reload. Import is enabled only for the synthetic test; production remains subject to the explicit policy and reviewed activation. The native D1 regression exercises the same aggregate after the atomic migration and retained-task receipt check. These are acceptance requirements, not a claim of a successful run or production activation.

### Opening the Applications page
`GET /api/v1/launcher/getApplications` returns `{directory,shortcuts}`: the same two bodies as the directory and shortcuts reads, taken from one validated snapshot. The directory carries its scope and write admission. The server checks the session, owner, scope and generation before the query, in it, and again before release; any failure refuses the whole answer. The browser checks the session before and after the read, and uses the answer only for the first showing. Later refreshes, writes and receipt checks keep their own requests and scope checks.

Only the owner-primary mount offers this read. Any other mount, or an older server, answers 404, and only then does the browser read the scope, directory and shortcuts separately. Those routes remain for that case and for open tabs running older code. The homepage needs links only, so it keeps the directory read. Data that is optional or can fail on its own, such as application icons, belongs in a separate read that never holds back the list.

### Saving on the Applications page
A save takes three steps in a row: the session and scope checks together, the write, then both checks again together. The checks after the write are new requests sent after its answer, so they are evidence from after the write. "Saved." appears only when the reply and those checks agree, and the page can be used again at that moment.

While a save runs, the button that was pressed says "Saving…" (Save, Delete, the star, Clear recent launches, import and undo), and a status message says the same to screen readers. A second press is ignored until the save ends. A save whose answer is lost is never sent again by the page. The page looks it up instead, as described next.

### When an answer is lost
A connection can drop, the database can be away for a moment, or a computing limit can end a request. The page then does not know whether the save was stored. It keeps the save buttons locked, says "Checking whether your change was saved…" and asks for the receipt of that one save: after 0.5, 2, 6, 16 and 30 seconds, and twice more in the next 14 seconds. Coming back to the tab, or online, asks at once, but not within 3 seconds of the last check: then it asks when those have passed.

- **A receipt exists:** the change is saved, and "Saved." appears as usual.
- **The server has no record of it:** this counts as "Your change was not saved. Try again." only from 30 seconds after the answer was lost, and only when a fresh read then shows that nothing else is being saved. By then the save can no longer arrive: see [how late a save can be stored](#how-late-a-save-can-be-stored). What was typed is kept, and so is a file chosen for an import, unless the applications have changed meanwhile.
- **The server refused the request itself (400 or 413):** the page says at once that the change was not saved, without looking it up.
- **Another tab already did the same:** if a star is already as the person wanted it, the page says so and does not suggest trying again, since that would undo it.
- **No check is answered:** the page shows "We could not find out whether your last change was saved." with one button, "Check again". It also asks again by itself when the tab is shown or the connection returns.

After "Check again", and after a save that failed, the focus moves to the message, unless the person has moved it meanwhile. The place for the message is always on the page, empty until there is one, so that screen readers announce it.

Before 27 December 2026 "no record" was never taken as an answer. A save that had not reached the database left the page read-only until it was reloaded.

While changes are locked, the page shows one message with at most one button, and the shortcuts' own message is left out. A refresh that fails leaves the applications, and what is typed in the editor, on the page and says that they were not refreshed. Once changes are possible again, a message about the last change no longer hides the shortcuts' message or "Refresh directory". The message stays at the top of the screen while the page is scrolled, so it is also seen by someone editing further down. One that neither ends by itself nor offers a button has "Close". If another save is just finishing when the page is read, the list is read again after 1.5, 6.5 and 21.5 seconds before anything is said.

#### How late a save can be stored
"Not saved" must stay true, so every save has an end after which it is stored no more:

- `core/application.ts` measures its first check of the session. If that took over 10 seconds, or the database gave no answer, a request other than GET is not begun: the answer is 503 with `X-PCC-Reason: NOT_STARTED`, and no handler has run. This covers every write that passes through it: applications, stars, icons and imports, theme and density, Planner, Library, task notes, Bills, hidden festivals, Wellness and the news refresh, and their receipt checks. The pages look such a save up like any other without a result: a request can arrive twice, and this answer speaks for one of the two only.
- From that check, the guard inside the storing statement allows 15 seconds for applications, stars, imports, theme and density, tasks and goals, and 8 seconds for Library, task notes, Bills and hidden festivals. So nothing is stored later than 25 seconds after the request arrived, and no page gives up a save without an answer as "not saved" before 30 seconds. Until then Bills may say that a change is not saved yet, after reading what is stored.
- Hidden festivals and task notes do not wait for that end. They never call a save without an answer "not saved", only that it may not be saved. That stays so when the same change is tried again and that try is not sent or is refused, until a newer stored version settles the first one.
- A theme or density request is ended after 15 seconds. The page then looks up what is stored, and unlocks the setting with the result. If the look-ups hang too, it says after about two and a half minutes that it could not find out.
- Wellness has no such limit after the first check and does not need one: its check closes the key of the save first, so that it cannot be stored afterwards.
- The Planner page and the box that adds a task call a save "not saved" only after these 30 seconds: see [the Planner](productivity.md#integration-boundary). A change to a task on the homepage is never called that, also when a later try of it is not sent or is refused.
- Not covered: signing in and out, and the scheduled news refresh. They are handled before this code and show no such message.

One case is accepted. If Cloudflare itself holds a request back for more than about 30 seconds before the server code starts, the page has already said "not saved" and the save is still stored. The server cannot see that delay. Only a record on the server that cancels the key of a save could close this. An edit, a star, an import or a theme that the person has meanwhile saved again is still refused, because it names an older version; a category or link added a second time would exist twice. A task or goal added again unchanged would not, because it keeps its key.

A refused save brings the newer list with it. If the item had changed or gone, the message says so, and the newer version is not overwritten.

Opening a link only records a recent launch, so it never locks the page and never shows a message. If the record is lost it is dropped. A save made in the meantime waits for it, because the server takes one change at a time. A star or launch refused only because another change came first is sent once more, as a new save on the newer version, and a star only if it still looks the way it did when it was pressed.

The page sends `X-PCC-Include: shortcuts` with a directory write or receipt check. The reply then has a `shortcuts` part taken from the same validated snapshot as its directory, so nothing is read again. If a late answer carries older shortcuts than the page shows, such as a receipt check overtaken by a newer star, the page ignores that part and reads them again. Without the header the reply keeps its earlier form, which open tabs with older code require. An older server ignores the header; the page then reads the shortcuts separately. That read keeps the stars locked, but not editing. A shortcut write still locks both.

An edit gives a link its next revision. Its favourite moves to that revision in the same write, so the star stays. A recent launch records the link as it was opened, so an edit still removes it from Recently launched.

On the owner-primary mount the server uses these D1 round trips. A session check reads the session and the owner scope in one trip, and one check runs before the handler starts:

| Request | Session checks | Queries | Total |
|---|---|---|---|
| Save, star, import or undo | 3 | 2 | 5 |
| `getApplications`, directory or shortcuts read | 2 | 1 | 3 |
| Link icons read | 2 | 1 | 3 |
| Link icons added | 3 | 3 | 6 |
| `/launcher/scope` | 1 | 1 | 2 |

- A write is checked after its body has arrived and its snapshot is read, inside its transaction by the `CHECK` guards, and once more before release. The transaction ends by reading back the snapshot and receipt it stored. If its answer is lost, one separate read settles the outcome; the write is never repeated.
- A read is not checked again before its first statement, because that statement proves the session, owner scope and expiry itself. It is checked once more before release.
- Link icons ask whether their optional table exists only after a read or save has failed, so without that table a read takes 4.
- `/launcher/scope` returns a fixed value, so one statement proves that the session, owner scope, write authority and directory record are current. It does not validate the directory's contents; every directory read still does.

For the whole action in the browser, these are the D1 trips that must finish one after another. Trips made at the same time count as one. "Before" is `master` at `16009ce`.

| Action | Before | Now | All trips, before and now |
|---|---|---|---|
| Applications: add, edit or star, until "Saved." | 59 | 9 | 59, 11 |
| Applications: shortcuts read again after an add or edit | 41 | 0 | 41, 0 |
| Preferences save | 11 | 6 | 11, 6 |
| Homepage, from app start until every card has answered | 28 | 14 | 72, 38 |

They were counted locally on 26 December 2026, before the opening check of a read was dropped, with the browser's own clients, the real handlers and synthetic data in SQLite. They are not live timings, and live speed has not been measured. The homepage count follows the page's own order of requests without drawing it. It assumes saved headlines that are not due for a refresh, and no Bills or icon tables. It leaves out the page itself (5 trips before, 3 now) and each protected file (4 before, 2 now). [Planner saves](productivity.md) have their own count.

### The app's own pages
The page starts with "Pages in this app": every page the menu offers this person, with the same icons, and Weather, in the menu's alphabetical order. The Overview and Applications itself are left out. The workspace layout supplies the list from the pages it has admitted, so a new page appears by itself and one that is switched off does not. These links open in the same tab. They need no request and stand outside the directory, so they also show while it is loading and when it cannot be read.

The outside applications follow under "Other applications". The search box there also finds the app's own pages, by the same words as "Find anything", and lists them first. A chosen view or category narrows the page to applications, so own pages are then not searched.

### Applications library presentation
Below the own pages, a compact header (search, category filter, view selector, Manage) stands above tiles grouped by category. Tile icons are the initials of each name on a colour derived from that name. Manage holds adding, editing and deleting categories and links, sorting, import/export, the privacy note and the refresh actions; a button to try again stands at the top of the page only after a failure. All surfaces inherit workspace theme tokens; no external favicon or font retrieval, browser storage or new network destination. Filtering and sorting operate on the accepted in-memory directory. Shortcut refresh is coalesced by accepted directory snapshot and waits for an active shortcut operation; receipt reconciliation, aggregate revision checks and server-side admission remain mandatory. A read-only directory remains readable. Import and undo still require the explicit existing policy and confirmation. A confirmed import, undo or icon import closes its panel and leaves a short message above Manage, with an Undo beside it after a link import; any other outcome leaves the panel open. The signed browser regression must verify persisted CRUD, lost ACK recovery, pin/reload, local navigation without requests, phone-width geometry and import/undo. No migration or production activation is part of this presentation change.

Each category is one panel. `tile-groups.ts` packs the panels into rows and keeps the order it is given: a row fills the page from edge to edge, its panels have the same number of tile rows and so end level, and a panel is as wide as its links and heading need. A last row with fewer tiles stands in the middle of its panel. Nothing is measured in the browser: the function makes one plan for each width step, in rem, and the container queries in `gateway.css` pick the plan, so the steps in both files must stay equal (a test checks this). On a wide page a few search results keep a normal size instead of stretching. Manage uses the same function with room for its buttons, and the app's own pages use it as one panel.

### Owner-directed seed import
The optional missing-destinations preview mode uses the existing portable schema, validates the whole file first and skips exact canonical destination URLs across all accepted categories, including renamed groups. Conflicting labels require explicit resolution; no existing row is overwritten, moved, re-created or re-ordered. Only groups with new links are proposed. The existing explicit confirmation, 20-new-record cap, revision-bound import, server URL/admission checks, receipt and latest unchanged undo remain mandatory. Re-preview each bounded batch against the latest accepted directory; never auto-replay. Owner-specific seed files remain private and are not bundled, logged or fetched on navigation. By default the category panels, the category filter and the applications in each category are in order of name (`core/by-name.ts`). "Saved order" in Manage puts all three back in the stored order until the page is left; nothing stored changes. Recently launched stays in order of time, and import and export keep the stored order.

The owner seed preview explicitly distinguishes unavailable import, conflict and already-present no-op; only positive new-record previews expose confirmation. Review proposed links locally before submitting. The mounted synthetic regression reopens the same seed after reload and verifies that no second import action or request is generated. Initial production onboarding deliberately sets importEnabled:false. An existing reviewed activation of that specific policy is required; do not rerun the initialiser or replace credentials.

### Rolling back to `431542c`
Release `431542c` still counts deleted entries and cannot settle a save that broke off. No data is lost by going back, but check these first:

1. **Applications:** at most 60 categories and 600 links ever made, deleted ones included. Above either number the old release answers 503 for all of Applications until a newer release is live again. Count the `tx_retention` rows before deciding:

   ```sql
   SELECT kind,COUNT(*) AS ever FROM (SELECT CASE WHEN json_valid(source_key) THEN json_extract(source_key,'$[1]') END AS kind FROM tx_retention) WHERE kind IN('gateway-category','gateway-link','task','goal') GROUP BY kind;
   ```
2. **No attempt open:** the old release would refuse every save again. Make one ordinary Planner save just before going back; it settles an attempt that broke off.
3. **Adding tasks or goals:** once 200 or more of a kind were ever made, the old release refuses to add that kind (409). Reading, editing and deleting still work.
4. **Restoring a task:** the old release does not check the limit there. With 200 tasks it restores a 201st, and then daily priorities and reminders answer 503 on both releases until one task is deleted.

### Application icons (optional)

A link may carry one small picture; without one its tile keeps the initials. The picture sits on a white tile of the same size as the initials. Pictures are the owner's private data. They live only in the owner's database, in `gateway_link_icon` ([optional migration 0015](../../migrations/optional/0015_gateway_link_icons.sql)), and are never fetched from another site. None belongs in source, tests or documentation.

- Accepted: PNG, ICO or WebP, identified by content. No SVG and no remote address.
- Limits: 8 KiB per stored icon, 150 stored icons, 40 per save (512 KiB request). A chosen image may be up to 256 KiB; the browser redraws it at 64 px or smaller. A bulk file may be up to 4 MiB and 300 entries.
- One link: Manage, Edit, then Icon. Choosing or removing saves at once, apart from the other fields, so add a new link before giving it an icon.
- Many links: Manage, Import icons. The file is a JSON list of exactly `url` and `icon`, where `icon` is a base64 data URL. Each `url` must equal an existing application's address; scheme and host case and an implied closing slash are normalised. The first entry for an address wins and every application with that address receives it. A preview comes first; nothing is created.

```json
[{"url":"https://example.invalid/","icon":"data:image/png;base64,<base64 bytes>"}]
```

The homepage's "Your apps" tiles and the Applications page share one icon store per signed-in session. It is kept in memory only and cleared when the session ends. It reads once the list is on screen (on the homepage, also after the planner summary and news), with a session check before and after, and reuses the answer for five minutes. The answer names its scope; icons for any scope other than the list's own are dropped and the initials stay. A missing table, a failed read or a broken image also leaves the initials. Saving an icon updates both pages at once.

`GET` and `PUT /api/v1/launcher/icons` are owner-only; `GET` returns `{"scope":{...},"available":true,"icons":[{"linkId":"...","icon":"data:..."}]}`; `PUT` needs the same origin and CSRF token and takes `{"icons":[{"linkId":"...","icon":"data:..." or null}]}`. Icons do not change the directory revision, receipts or portable link export, and the last save wins. The content security policy allows `data:` images only for this. Until the table is applied the page says icons are not set up.
