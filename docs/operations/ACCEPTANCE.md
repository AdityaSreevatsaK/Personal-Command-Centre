# Acceptance gates

Use [project state](../PROJECT-STATE.md) and [development instructions](DEVELOPMENT.md). Report observed evidence with exact refs/run IDs; never infer real user outcome from synthetic tests or CI.

| Gate | Evidence required |
| --- | --- |
| Source | Current code, route/port/config/migration changes reviewed; exact dependency and upstream pins, non-sensitive diff, relevant tests and protected CI. |
| Local integration | Locked typecheck/build, affected unit/native D1/HTTP and browser journeys as applicable; verify denial, scope loss, reload and recovery. Local SQLite, Miniflare/D1, Chromium and real hosted provider are distinct. |
| Reviewed release | Protected source/control promotion, exact parent/tree/path/lock/pins and release push Verify/CodeQL; immutable package and credentialed target pre/postflight. Check actual deploy job, not overall green if skipped. |
| Authenticated workspace | Actual approved isolated login, non-owner/anonymous asset/API denial as applicable, scoped session and me, dashboard and logout/revocation, route off and drain. Callback/START alone insufficient. |
| Persistent records | Independently current grant/retention/read completeness/allocation/receipt, actual mounted same D1 CRUD and readback after reload, lost response recovery with original key, revocation and concurrency/failure behaviour. |
| Migration | Exact target and recovery proof, bounded non-sensitive preview, duplicate/conflict handling, explicit commit and durable receipt, rollback only unchanged imported records; no automatic replay or real data before acceptance. |
| Live intelligence/jobs | Source rights, verified current issuer and held command, durable receipt/outbox/readback, quota and retry/uncertainty handling; actual external effect not inferred from a recorded fixture. |
| Sensitive/production | Consent/profile isolation, step-up, field encryption and key custody, deletion/restore/revocation, independent backup/recovery, real provider and quota/cost proof. No production record admission until all applicable gates. |
| UX/performance | Responsive, keyboard/focus/contrast, reduced motion and supported browsers; measure bounded cold/warm payload/latency under stated conditions. No unsupported SLA claim. |

Fixture smoke uses a per-run loopback port, non-secret run-bound marker before synthetic bearer, private disposable D1 and before/after readbacks. This is provenance, not real login. Keep evidence, avoid redundant successful reruns and stop on unexpected provider/authority state. Verify account-level free-tier capacity and no paid fallback before any provisioning or integration.
