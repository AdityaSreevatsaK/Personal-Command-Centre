# Engineering conventions and compatible API evolution

Applies to all PCC modules and contributors. Adopt in new and materially changed code; do not rename working code solely for cosmetic consistency or block a verified release.

## Naming and organisation

- Descriptive lowerCamelCase for variables, functions, controller operations, service methods and API operation IDs: `getExecutiveSummary`, `getPreferences`, `getTasks`, `addUserNotes`, `expectedRevision`, `sessionExpiresAtMs`. Use explicit units and booleans such as `isCurrent`, `hasWriteAdmission`. Avoid arbitrary one-letter names and ambiguous abbreviations; conventional index variables and standard protocol terms are exceptions.
- PascalCase for types, classes and React components; uppercase snake case for fixed protocol constants. Keep existing file naming convention within each domain. Prefer small, typed, pure helpers to unnecessary classes. Do not create a generic framework when existing domain code suffices.
- Organise by domain: controller (transport/validation), service (business rules/admission), repository (bounded persistence), contracts (runtime validation and types), and UI/client (presentation). Shared security, response and pagination primitives belong in existing shared/core layers. Do not copy validators, independent authority checks or equivalent query code into parallel implementations.
- Explicit immutable request/response types; decode unknown at trust boundaries; discriminated success/error unions, shared HTTP status mapping, bounded input and output, explicit cursor/revision semantics. No new unchecked casts or silent failure fallback. Preserve domain-specific privacy and consent boundaries.
- Reuse the canonical Novel Library theme tokens, components and loading patterns. Stable React keys, memoised factories, lazy route mounts, accessible controls, no useEffect network loop.

## API contract registry and compatibility plan

One typed route registry should describe method, path, operationId, domain, required capability, mutation/read intent, request and response codecs, pagination, revision and idempotency requirements. Derive client helpers and controller dispatch from the same reviewed contract where possible. Do not rely on names for authorisation: each request still traverses current server-side origin, authentication, scope, domain, expiry/revocation and mutation guards.

First compatible operation registry (see `packages/shared-core/controller-routes.ts`; source only until reviewed promotion):

| Existing contract | Operation ID | Proposed compatible alias |
| --- | --- | --- |
| GET /api/v1/preferences | getPreferences | GET /api/v1/preferences/getPreferences |
| PATCH /api/v1/preferences | updatePreferences | PATCH /api/v1/preferences/updatePreferences |
| GET /api/v1/tasks?limit=25 | getTasks | GET /api/v1/productivity/getTasks?limit=25 |
| POST /api/v1/tasks | addTask | POST /api/v1/productivity/addTask |
| GET /api/v1/goals?limit=25 | getGoals | GET /api/v1/productivity/getGoals?limit=25 |
| GET /api/v1/intelligence/v2 | getNews | GET /api/v1/intelligence/getNews |
| GET /api/v1/intelligence/image/:key | getNewsImage | GET /api/v1/intelligence/getNewsImage/:key |
| POST /api/v1/intelligence/v2 | refreshNews | POST /api/v1/intelligence/refreshNews |
| GET /api/v1/intelligence/calendar | getFestivals | GET /api/v1/intelligence/getFestivals |
| GET /api/v1/launcher/directory | getApplicationDirectory | GET /api/v1/launcher/getApplicationDirectory |
| None; combined read for the Applications page | getApplications | GET /api/v1/launcher/getApplications |
| GET /api/v1/notifications | getNotifications | GET /api/v1/automation/getNotifications |

`getExecutiveSummary` and `addUserNotes` are naming examples, not new mounted or admitted capabilities. Do not conflate public briefing with private summary, or enable notes without its separate authority. OAuth/CIMD and provider callback paths remain unchanged.

1. Inventory actual dispatch, methods, validators, clients, tests, external consumers and release pins. Assign stable operation IDs to existing routes first. Explicitly classify unsupported/unmounted routes.
2. Add exact method/path aliases only after review; map to one canonical controller and identical validation/authority, body, query, response, no-store and error semantics. No redirects, dual requests, broadened wildcard admission or mutation via GET. Reject path ambiguity and forbidden methods. Keep legacy endpoints working.
3. Migrate callers one domain at a time; parity-test old/new routes, including unauthenticated, wrong origin/CSRF, revocation, expiration, profile/domain denial, stale revision, cursor, and uncertain mutation response. No automatic replay.
4. Remove obsolete code only after dependency search, protected tests, consumer migration, rollback review and independent clearance. Remove dead branches rather than active security controls. No big-bang rename. Release and DB schema changes separately reviewed.

## Request efficiency and acceptance

Initial signed Overview: at most eight Fetch/XHR including session checks; no hidden domain fetches. No unnecessary idle polling; local navigation/filter/same-base palette selection must not fetch. Real persistence may make one deliberate command plus required verification. Reuse in-flight equivalent reads only within the same session generation, exact capability/profile/revision and operation boundary. Never reuse pre-operation authority as a post-operation witness. Clear or abort on logout, scope changes, revocation and expiry; no persistent private browser response cache or shared CDN cache. No automatic retry of uncertain mutation.

Keep independent server-side guards even if browser verification is reduced. A new combined session/scope endpoint or read witness requires a separate security review proving same credential, capability set, current scope, freshness and denial semantics. No browser-side cache may grant authority. Inspect nested gateway scope checks, concurrent verification and visited-but-hidden components before consolidating. Keep explicit refresh and correct stale/partial states.

Measure cold/warm initial load with cache enabled/disabled, route-specific first entry, return, local filter, explicit refresh and idle window. Record only fixed route buckets, method, status, aggregate closed error enum, count and durations; no query values, record IDs, headers, cookies, credentials, body, raw HAR or health data. Report browser timings separately from D1 calls and synthetic separately from live. Use p50/p95 only with a meaningful sample and publish sample size. Compare equivalent conditions, not unlike live and local fixtures. Require live signed preference and task read/persistence acceptance without suppressing errors. Clock diagnostics use sanitised aggregate booleans and preserve exact authority/expiry/revocation; do not relax guards based on a hypothetical clock skew.

## Review and publication

Each specialist follows these conventions. S01 integrates; S02 independently reviews security and exact candidate; S07 validates persistence and provider contracts. Mandatory CI and protected promotion apply. Keep the current green remediation release separate from naming, scheduling, wellness, AI and larger refactors. Zero incremental cost, no repeated initialisation.
