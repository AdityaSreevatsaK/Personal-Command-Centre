# Productivity module

Task and goal domain, bounded agenda/workload, milestone editing, explicit assembled read/write and original-receipt recovery routes, and session-bound React panels are implemented in source. Synthetic native/HTTP/browser paths are distinct from actual hosted access. Current hosted base pilot has no task/goal read/write port. See [current state](../PROJECT-STATE.md).

## Integration boundary

- Core owns verified principal, /api/v1/tasks and /api/v1/goals list/detail/mutations and /api/v1/productivity/write-status and /reconcile. The assembled feature must be explicitly enabled and use the same authenticated primary. No identity from request JSON. Scope loss retires drafts and late results; server enforces every mutation.
- GET uses bounded pagination, current independent completeness/retention and scoped cursor. POST/PATCH/DELETE require exact same-origin CSRF, scoped original idempotency key and strong If-Match for existing item mutation. The immutable decoded command and digest bind independent admission; preserve original receipt before revision checks, no new allocation or replay for an unknown result.
- Reserve/commit atomically with current authority/retention, source revision, occurrence, receipt/event/outbox and epoch guards. Canonical-only DDL requires NULL credential mirrors. Do not use fixture authority or a second ledger. Recovery lookup uses the original operation/key and current scoped CSRF, independently retained proof and terminal receipt; ordinary writable status does not confer recovery or import authority. Atomically fence revocation at terminal transition.
- Ordinary source correction cancels obsolete pending work or invalidates/revalidates a claim; explicit reissue creates a new immutable generation only after settlement/reconciliation. A claimed occurrence conflicts; accepted/uncertain history remains. Due date clearance does not mutate stored scheduled instant. Structural eligibility differs from dispatch-time eligibility. No automatic resend, email or live scheduler enabled.
- Goals use bounded milestones (50) and equal-count methodology; no milestones means percentage unavailable. Workload due windows describe current state, not historical performance. Broader reporting, recurrence and recovery UI are separate increments.

## Migration and acceptance

Bounded non-sensitive preview/export, per-row stable attempts, explicit import/rollback, separate false-default recovery readiness; original-key browser recovery merged PR30. Do not enable import merely because normal CRUD is writable. Real independent authority/allocation/retention/receipt and mounted D1/browser recovery after reload remain outstanding. Rollback only unchanged imported records. Use relevant tests/productivity-*.test.cjs and assembled Worker/browser fixtures, not repeated prior tests. See [fixture boundary](../operations/productivity-storage-fixture.md) and [acceptance](../operations/ACCEPTANCE.md).

The saved pre-dispatch attempt-reference file can also be checked after reload through the existing scoped original-receipt endpoint. The bounded file is parsed locally and only original operation/key lookups are submitted, newest creates first; optional rollback lookups use the target ID returned by a verified create receipt. A missing receipt remains unresolved, including keys that may never have been submitted. Returned receipts describe historical committed outcomes, not current record state, independent recovery completeness or permission to replay/rollback/import. If a create receipt is unavailable, use the original confirmed record ID in the individual rollback lookup. No file-derived mutation, automatic unlock, new grant or browser storage is added. Keep the separate migration recovery gate closed until its actual authority and mounted acceptance requirements are satisfied.

## Ordinary-record follow-up

The approved ordinary-primary mode uses the existing canonical D1 ledger, not an independent backup witness. Goal milestones can be added, renamed, checked and removed with the current goal revision and original mutation receipt. Removing a milestone changes progress but does not remove the goal or other milestones. The ordinary interface does not offer unsupported scheduler-arm operations; due dates appear in the admitted in-app Notifications view where enabled, not background delivery. The optional UTC date/time picker saves canonical UTC. Unchanged edits are rejected locally. Ordinary changes capture original keys, validate exact receipts and retain unknown references for read-only reconciliation; refresh rechecks admission, never automatically replays writes. Original PATCH/DELETE receipts can also be checked manually after reload using the saved original ID and expected receipt revision. Save the displayed reference privately if the result is uncertain; it is not persisted in browser storage.

The optional separately reviewed `migrationRecovery:true` in the existing ordinary policy advertises `migrationRecoveryReady` only when current ordinary admission is clear. This is a batch UI control, not a new security principal or a claim of independently retained completeness. Every batch row rechecks that control before the existing guarded CRUD route. Absent/removed policy disables import/rollback; preview/export and original receipt lookup remain available when authorised. Existing caps, unchanged-record rollback, pre-import export/reference, no automatic retry and accepted restore/quarantine boundary remain. Do not provision this optional field until actual locked mounted import/rollback tests and recovery review pass. No new secret, schema, service or sensitive record scope.

## Consolidated daily overview and native navigation

Today's priorities combines the verified overdue/due-today counts and existing bounded ordered list (at most five shown, exact omitted count), from a single scoped overview response. Upcoming deadlines and dated milestone previews remain separate. Loading, unavailable, expired IST day and verified empty states remain distinct; only the consolidated card offers explicit retry. No duplicate Planner/reminder CTA or daily focus card; Planner remains a shortcut, Notifications remains the header bell. Theme palette, density, owner greeting and 12-hour IST display are unchanged.

Internal destinations are root-relative fragment links: /#/overview, /#/news, /#/festivals, /#/planner, /#/wellness, /#/applications, /#/finance and /#/notifications; /#/notes and /#/prompts are recognised only if their verified modules are admitted. The exact allowlist selects already verified pages only. No task IDs, owner IDs, secrets, arbitrary paths or redirects enter routing. Same-document native history, reload and signed new tabs use the existing root document and independent session verification. Unknown/denied fragments replace to Overview without a domain fetch. The skip link focuses main without changing the page route. Ordinary visited planner state is retained for pending receipt recovery, while Notes/Prompts and existing active-only modules retire on navigation; before enabling task-linked encrypted notes, the planner's sensitive editor must also retire independently when hidden without dropping ordinary pending receipt state. Anonymous links show the existing fixed sign-in shell and callback returns to root; no untrusted return-to parameter or new login state, re-open the bookmark after sign-in if necessary. Authentication/step-up, server path allowlists, same-origin credentials, external link safety and session invalidation remain unchanged. No server rewrite or dependency.

## Homepage banner and briefing

- The banner sky follows Bengaluru sunrise and sunset. `sky-model.ts` calculates it in the browser; it does not read the device location or call a service. The moon shows an approximate phase.
- Each phase is one opaque WebP photo with its own sky in `apps/web/public/assets/`: `pcc-scene-{dawn,day,dusk}.webp` (2600 × 1180) and `pcc-scene-night.webp` (3200 × 1100), with `pcc-scene-night-phone.webp` (1080 × 1500) at 900 px and below. Only the current phase loads, plus `pcc-moon.webp` at night, where the moon moves and passes behind the peak. Drawn hills are the fallback.
- To replace a photo keep its name and size, strip all metadata, then update its blob hash in `scripts/pcc-pages-package.mjs`, `scripts/pcc-release-package.mjs` and `scripts/pcc-release-source.mjs`.

| Asset | Source | Edits | Licence |
| --- | --- | --- | --- |
| Dawn | Photo of sunrise above the clouds at Haleakala | Mirrored, cropped, sky extended, toned | Unconfirmed: the original names no creator or licence |
| Day | Photo of the Dolomites; the original names OLDSKOOL as creator and rights holder | Mirrored, cropped, toned | Unconfirmed: the original states no licence |
| Dusk | The same Dolomites photo | As day, with the sky and light recoloured | Unconfirmed, as day |
| Night, night-phone | Photo of Silverthorne credited to Nathan Anderson | Cropped, toned | Recorded earlier as CC0; not verifiable from the original file |
| Moon | Credited to NASA's Scientific Visualization Studio | Cropped to the disc | Recorded earlier as NASA imagery; not verifiable from the original file |

Confirm every unconfirmed licence before release.

- **Living sky** or **Calm** is chosen in Appearance and stored on the device only.
- One cached news read supplies both the news and festival cards. Opening the homepage acquires news only when nothing is saved, once per session. Older coverage is labelled with the time it was last updated.
- The news card shows at most five stories, each above the importance threshold and no more than two days old, with the publisher’s picture when there is one. A quiet day shows fewer or none; nothing is added as filler.
- The weather card reads `/api/v1/weather` on its own. Its failure stays inside the card.
- The next festival uses reviewed observances and leaves out leave-only rows.
