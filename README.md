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
