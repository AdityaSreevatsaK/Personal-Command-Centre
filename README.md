# Personal Command Centre

A modular web application foundation with server-enforced access controls and independent domain ownership. This initial candidate contains documentation and an isolated access-policy model, not a running application.

Proposed stack: React, TypeScript, Vite, Cloudflare Workers and D1. No resources are provisioned, no production identity is configured and no deployment workflow is included. The policy model accepts already-verified server context; it is not a session verifier or a production request handler.

## Local prototype checks

With Node.js 22 and TypeScript 5.8.3 installed locally:

```sh
tsc -p tsconfig.json
node --test tests/*.test.cjs
```

See [architecture](docs/architecture/FOUNDATION.md), [security](docs/security/BOUNDARIES.md) and [verification](docs/operations/ACCEPTANCE.md). Domain contracts, provider configuration, dependency locks and deployment remain gated.

## Synthetic foundation candidate

The candidate adds a React shell and a same-origin Worker handler with a deliberately locked default verifier. Only the isolated loopback fixture entry can inject a generated synthetic principal. No production identity, provider, deployment config or live data. The fixture D1 schema is not a production migration. The owner-only home is bounded and marks unavailable modules explicitly; preferences use strong revisions and an atomic single-row revision/epoch update. No live domain routes or scheduler are enabled.

Direct dependency versions are proposed in `package.json`. No transitive lock is claimed until dependency resolution succeeds. Manual-only `foundation-lock.yml` produces a public synthetic lock artefact without lifecycle scripts; review registry origin, integrity, advisories, licences and lifecycle before a separately approved lock/digest commit. `foundation-runtime.yml` refuses an absent lock/digest and runs npm ci without scripts, strict checks, web build and local synthetic Worker/D1 smoke. Do not trigger either workflow without exact review and authorisation; no deployment or private data in CI. Browser accessibility, hosted authentication, scheduler/recovery and actual account quota acceptance remain outstanding. Never deploy the fixture config.

Dependency-free local API/unit check: `tsc -p tsconfig.local.json && node --test tests/*.test.cjs`. Node SQLite checks are not D1 runtime evidence.
