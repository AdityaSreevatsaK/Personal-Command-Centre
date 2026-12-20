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
