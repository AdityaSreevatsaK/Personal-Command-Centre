# Application launcher

The launcher is mounted in the authenticated workspace when its reviewed directory capability is available. The current hosted pilot has no Gateway port; it can optionally mount recorded-only intelligence, not Gateway. No real destinations or credentials are bundled.

- Browse owner-scoped categories and approved HTTPS links, ordered by configured order and opaque ID; search by category, label or host. Credentials, query strings, fragments, unsafe schemes and controls are rejected. External links open separately without referrer.
- The mounted directory uses a current authorised bounded view and retention proof. In the current shared assembly directory editing is read-only; the category/link CRUD foundation does not establish production write authority.
- A separate gateway-shortcuts capability enables persistent pin/unpin, recent-launch metadata and receipt reconciliation only with the same authenticated DB, independent current view and reviewed admission proof. Session-only shortcuts remain explicit when that capability is absent. No browser history or successful-visit tracking.
- Actual synthetic native HTTPS/Chrome acceptance passed pin/unpin/pin, held receipt reconciliation without replay, reload and logout denial (50281918710). Source promotion retained by master6f15062a. Targeted mounted CI 50471711925 also passed the unavailable-versus-empty shortcut state, disabled pin, link availability and zero unintended commands; the exact UI correction is merged. Actual independent production grants, retention, real destinations and backup/restore proof remain separate. Do not activate merely because synthetic tests passed.

The shared application supports an explicit request-scoped directory write provider on the same authenticated primary database. Without that provider, the existing directory remains read-only; an absent provider cannot confer write authority. The mounted route consumes the existing directory decoder, independently prepared original-command capture and allocation, retained directory view, and atomic guard. Exact-key reconciliation can resolve a retained attempt while ordinary writes are blocked. No separate ledger or caller-supplied identity is introduced. Actual hosted provider composition and locked end-to-end acceptance remain required.

The separately scoped ordinary primary mode uses the existing owner-wide transactional ledger with a distinct Gateway aggregate, row retention and canonical session/scope checks. Categories, links, shortcuts, and explicitly enabled imports use one atomic guarded batch with the original receipt, revision and epoch. No independent recovery proof is claimed. Imports add at most 20 records, skip exact duplicates, reject conflicts, and never overwrite. The latest unchanged import can be undone by its exact receipt; a later Gateway change conservatively disables undo. Restore or uncertain effects require quarantine and reconciliation. No private URLs or data are admitted. Existing independently authorised mode is retained. Production activation and native/browser acceptance remain separate.

Selected local export/preview has synthetic browser acceptance (50599581967): duplicate preview, invalid rejection, unchanged directory after reload, zero mutations and logout denial. Actual directory import remains gated by independent admission and recovery.

See [Application shortcuts and link-first views](gateway-shortcuts.md) for usage and limitations.


P1 news expansion occupies migration 0008; the separate Gateway 0009 candidate uses S06 aggregate discriminator and S07 disabled/drained ordinary-only preflight. Do not apply until independent native atomicity, receipt preservation and owner-local re-enable procedure are reviewed; no change to already applied migrations. No automatic import admission or replay.

### Ordinary Gateway integration acceptance
The verified workspace host supplies the current Gateway-scoped CSRF token to the existing directory transport. Mutation and original-key receipt checks still require current scope and server-side admission. The signed Pages Chromium regression exercises category and application CRUD, a deliberately lost synthetic acknowledgement (receipt lookup without replay), persistent favourites, revision pruning and bounded import/undo across reload. Import is enabled only for the synthetic test; production remains subject to the explicit policy and reviewed activation. The native D1 regression exercises the same aggregate after the atomic migration and retained-task receipt check. These are acceptance requirements, not a claim of a successful run or production activation.

### Applications library presentation
The page leads with applications: a compact header (search, category filter, view selector, Manage) above tiles grouped by category. Tile icons are the initials of each name on a colour derived from that name. Manage holds adding, editing and deleting categories and links, sorting, import/export, the privacy note and the refresh actions; a refresh button moves to the top of the page only after a failure or while the view is stale. All surfaces inherit workspace theme tokens; no external favicon or font retrieval, browser storage or new network destination. Filtering and sorting operate on the accepted in-memory directory. Shortcut refresh is coalesced by accepted directory snapshot and waits for an active shortcut operation; receipt reconciliation, aggregate revision checks and server-side admission remain mandatory. A read-only directory remains readable. Import and undo still require the explicit existing policy and confirmation. The signed browser regression must verify persisted CRUD, lost ACK recovery, pin/reload, local navigation without requests, phone-width geometry and import/undo. No migration or production activation is part of this presentation change.

### Owner-directed seed import
The optional missing-destinations preview mode uses the existing portable schema, validates the whole file first and skips exact canonical destination URLs across all accepted categories, including renamed groups. Conflicting labels require explicit resolution; no existing row is overwritten, moved, re-created or re-ordered. Only groups with new links are proposed. The existing explicit confirmation, 20-new-record cap, revision-bound import, server URL/admission checks, receipt and latest unchanged undo remain mandatory. Re-preview each bounded batch against the latest accepted directory; never auto-replay. Owner-specific seed files remain private and are not bundled, logged or fetched on navigation. Default display preserves category order and sorts applications by name; saved order and most-recent launch ordering remain available.

The owner seed preview explicitly distinguishes unavailable import, conflict and already-present no-op; only positive new-record previews expose confirmation. Review proposed links locally before submitting. The mounted synthetic regression reopens the same seed after reload and verifies that no second import action or request is generated. Initial production onboarding deliberately sets importEnabled:false. An existing reviewed activation of that specific policy is required; do not rerun the initialiser or replace credentials.

### Application icons (optional)

A link may carry one small picture; without one its tile keeps the initials. Pictures are the owner's private data. They live only in the owner's database, in `gateway_link_icon` ([optional migration 0015](../../migrations/optional/0015_gateway_link_icons.sql)), and are never fetched from another site. None belongs in source, tests or documentation.

- Accepted: PNG, ICO or WebP, identified by content. No SVG and no remote address.
- Limits: 8 KiB per stored icon, 150 stored icons, 40 per save (512 KiB request). A chosen image may be up to 256 KiB; the browser redraws it at 64 px or smaller. A bulk file may be up to 4 MiB and 300 entries.
- One link: Manage, Edit, then Icon. Choosing or removing saves at once, apart from the other fields, so add a new link before giving it an icon.
- Many links: Manage, Import icons. The file is a JSON list of exactly `url` and `icon`, where `icon` is a base64 data URL. Each `url` must equal an existing application's address; scheme and host case and an implied closing slash are normalised. The first entry for an address wins and every application with that address receives it. A preview comes first; nothing is created.

```json
[{"url":"https://example.invalid/","icon":"data:image/png;base64,<base64 bytes>"}]
```

`GET` and `PUT /api/v1/launcher/icons` are owner-only; `PUT` needs the same origin and CSRF token and takes `{"icons":[{"linkId":"...","icon":"data:..." or null}]}`. Icons do not change the directory revision, receipts or portable link export, and the last save wins. The content security policy allows `data:` images only for this. Until the table is applied the page says icons are not set up.
