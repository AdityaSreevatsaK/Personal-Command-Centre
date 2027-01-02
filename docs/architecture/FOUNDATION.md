# Architecture and repository map

PCC is a modular monolith, not a microservice deployment. React/TypeScript/Vite render a same-origin workspace; a TypeScript Cloudflare Worker serves protected static assets and versioned APIs; D1 is structured primary storage. The reviewed synthetic hosted pilot uses an existing isolated Worker/D1 with Worker-first assets. This is not an unrestricted production service. See [current state](../PROJECT-STATE.md) for activation evidence.

## Runtime map

| Location | Responsibility |
| --- | --- |
| apps/web/src/main.tsx, modules/workspace | Stable session client; SessionGate verifies session and me, capability-driven module factories, workspace layout and preferences. |
| apps/web/src/modules | Productivity, Gateway, intelligence, health, finance and automation UI/clients; Notes is under productivity. Scope loss retires state and late results. |
| apps/api/src/hosted-pilot.ts | Actual reviewed hosted entry, exact lease/config/credentials, D1 readiness, Hugging Face OIDC verifier, assembled application. Base read-only scope; optional explicitly admitted recorded V2, no live writes. |
| apps/api/src/core/application-entry.ts, authenticated-application.ts, application.ts | Neutral sign-in shell (its design is in sign-in-page.ts), auth dispatch, independent scope resolution, explicit route/capability registry, no public private-app assets or SPA API fallback. |
| apps/api/src/core/assembled-application.ts | Explicit injected read/write/proof ports and same-primary domain composition; absence means feature unavailable. |
| apps/api/src/auth | OIDC/PKCE, RS256, session issuance/revocation, canonical scope, pilot readiness; no default identity. |
| apps/api/src/core | Shared read fences, page proofs, mutation admission, D1 batches, attempts/receipts, reconciliation, scheduling boundaries. |
| apps/api/src/modules, jobs, security | Domain logic, storage, worker execution/notifications, encryption/backup/recovery. |
| packages/shared-core | Reviewed source snapshot of shared contracts and tokens; verify checksum and upstream revision before adoption. |
| packages/testing, scripts, tests | Synthetic fixtures, native D1/loopback/Chromium journeys, strict tests, release controls. Never deploy fixture configs. |
| migrations/hosted-pilot | Numbered additive hosted schema, distinct from packages/testing/fixtures. |
| migrations/optional | Numbered additive tables the owner applies when ready; the release gate accepts production with or without them. |
| apps/email-timer | Separate small Worker with a Cron Trigger that calls the task email route on time. Not part of the site or its release package; the owner sets it up by hand ([guide](../operations/EMAIL-TIMER.md)). |
| src/access-policy.ts, apps/api/src/worker.ts | Historical policy bootstrap and fail-closed foundation entry retained for tests; not the hosted runtime. |

## Identity, data and control flow

Browser -> neutral sign-in POST -> fixed OAuth provider -> callback -> server session cookie -> independent scope/lease -> authenticated root/assets -> session and /api/v1/me -> explicitly enabled module API. Fresh scope, CSRF and current revision are checked server-side. API responses are bounded; no implicit route fallback. Native START409 may recover to fixed root only after fresh read-only canonical scope, not merely cookie presence. A session recognised by auth alone does not imply module admission.

The application uses /api/v1 paths and per-capability explicit methods. See application.ts and assembled-application.ts for the current exact registry, not historical core/routes.ts (foundation only). Domain storage uses bounded reads, current page completeness/retention and server-scoped idempotency. A single canonical ledger links source, occurrences, attempt, receipt, event/outbox and mutation epoch; dependent writes must be atomic and fail closed. Independent authority and recovery/retention evidence must not be reconstructed from a restored primary alone. Never mirror raw credentials into canonical transaction rows or introduce a second ledger.

## Storage and integrations

Hosted migrations: 0001 auth; 0002 scope/preferences; 0003 source/retention and Gateway/V2 read storage; 0004 canonical write/attempt/receipt/event/outbox and automation storage; 0005 intelligence review binding. No production grant is created by DDL. Verify actual migration history and recovery before applying to existing D1. Notes/finance/health require their own admitted storage and sensitivity gates; fixture schema is not production schema.

The main repo consumes pinned shared contracts and reviewed upstream adapter snapshots. [PCC-Shared-Core](https://github.com/AdityaSreevatsaK/PCC-Shared-Core) owns reusable schemas/tokens; [PCC-Integrations](https://github.com/AdityaSreevatsaK/PCC-Integrations) provider adapters; [PCC-Automation](https://github.com/AdityaSreevatsaK/PCC-Automation) scheduler/execution contracts; [PCC-Health-Connect](https://github.com/AdityaSreevatsaK/PCC-Health-Connect) Kotlin Android consent/device sync. Keep independent apps authoritative; no shared runtime SSO or provider credentials in browser. Verify source pins and actual current companion repos before extending. Native sync, real backup custody, live scheduler and external AI are not enabled by the current hosted entry.

Design uses capability-driven navigation, shared tokens, bounded homepage projections and explicit stale/unavailable states. Do not block initial view on per-item external requests. Rich personalisation and accessibility/performance targets remain acceptance work.
