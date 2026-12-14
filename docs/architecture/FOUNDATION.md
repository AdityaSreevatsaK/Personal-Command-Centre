# Foundation proposal

Use one modular same-origin web application. A Worker mediates access to API routes and static assets; D1 is the proposed structured store. Keep external providers behind server-side adapters, and shared contracts independent of deployment. No additional service is required by this initial candidate.

Proposed source layout: `apps/web/src/shell`, `apps/web/src/design-system`, `apps/web/src/modules`, `apps/api/src/auth`, `apps/api/src/core`, `apps/api/src/modules`, `apps/api/src/jobs`, `apps/api/src/integrations`, and `migrations`. The current `src` directory is a disposable prototype; it is not the runtime application. Allocate migration identifiers centrally before any SQL changes. Apply additive schema changes and test forward compatibility and rollback/recovery before production use.

Use `/api/v1` for versioned same-origin contracts, a bounded batched home projection, explicit freshness, safe errors, revision-aware writes and server-scoped idempotency. Keep domain business logic out of the platform shell. Shared contract adoption requires a pinned revision and consumer compatibility tests. Maintain a central route registry with explicit policies and reject unregistered routes. Use semantic design tokens, accessible navigation and no external artwork or font request during initial render.
