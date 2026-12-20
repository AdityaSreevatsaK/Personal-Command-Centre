# Development, CI and deployment

Start with [AGENTS](../../AGENTS.md) and the dated [project state](../PROJECT-STATE.md). Always verify exact refs, working tree where available, relevant PR/CI and actual provider evidence.

## Dependencies and local checks

The inspected package.json pins Node 22.24.0, React/React DOM 19.3.1, TypeScript 5.8.3, Vite 8.4.2 and Wrangler 4.173.1. It includes reviewed Undici overrides; re-evaluate their provenance/advisories on dependency change, never silently relax them. Current lock and reviewed-lock.sha256 are authoritative; versions here are explanatory.

```sh
sha256sum -c reviewed-lock.sha256
node scripts/validate-lock.mjs
npm ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org/ --fetch-retries=1 --fetch-timeout=30000
npm run check:snapshot
npm run check:local
npm run check:web
npm run build:web
npm run test:worker
```

check:local compiles tsconfig.local.json and runs tests/*.test.cjs. check:web typechecks React; build:web outputs dist/web. test:worker runs synthetic-runtime.mjs, isolated loopback Worker/D1. Other tests/*.test.mjs and scripts/assembled-* journeys have specific harness prerequisites; inspect them and existing workflow commands rather than assuming npm scripts cover everything. Use locked local tools and synthetic fixtures only. On Windows use Git Bash for SHA checks or equivalent verified hashes; use existing PowerShell/Wrangler tooling only for explicitly authorised owner operations. Never install or deploy with secrets in CI build context.

## Current GitHub Actions

Default master has five definitions after PR29: foundation-lock (reviewed manual lock discovery), foundation-runtime (manual locked runtime/admitted tests), pcc-verify-release (PRs to master/release and release push, strict lock/snapshot/typecheck/build and target-specific checks), pcc-release-codeql (required scan), pcc-auto-deploy (reviewed disabled release and read-only operations). Required contexts: PCC protected verification; CodeQL JavaScript and TypeScript. Verify actual rules on relevant branch. Use affected checks and required CI, avoid repeated successful tests. Preserve test implementations and audit evidence when retiring obsolete workflow definitions. Registered historical entries can remain visible; no bulk history deletion. Sibling repositories own their own native/feed checks.

See [Actions storage and housekeeping](ACTIONS-HOUSEKEEPING.md) for retention, cache, concurrency and deletion rules. Both manual foundation workflows coalesce queued duplicate checks by immutable commit without cancelling running evidence; required Verify/CodeQL and credentialed release concurrency remain unchanged.

## Hosted release

Protected master is integration source; release-pilot-verified is the separately reviewed deployment branch. The policy at config/pcc-disabled-release-policy.json, scripts/pcc-release-source.mjs, pcc-release-package.mjs, pcc-release-preflight.mjs, pcc-release-publish.mjs and pcc-release-target.mjs enforce pinned source/tree/parent/path and immutable package validation. Never publish arbitrary master or fixture Worker. Preserve exact source/control pins, required Verify/CodeQL, approved lock and target-specific evidence; update through ordinary protected control then release promotion. Freeze relevant refs while credentialed publication is in flight.

pcc-auto-deploy has read-only-scoped-preflight, read-only-release-reconciliation and publish-reviewed-disabled-release operations. For the existing owner-supervised disabled publication use protected master, both PCC_AUTOMATED_DISABLED_RELEASES and PCC_DISABLED_TARGETS_CONFIRMED false/unset, no competing job, one fresh first-attempt dispatch by the authorised owner. Automatic publication requires both variables true under reviewed policy; keep paused during attended pilot operations. Build/validate are credential-free; scoped deployment environment is pcc-disabled-release. Require actual gate/build/validate/deploy and PCC_DISABLED_DEPLOYMENT_VERIFIED from provider postflight, not merely overall green/skipped jobs. Do not retry ambiguous publication or broaden permissions. A second distinct dispatch is not a durable single-use interlock.

Configuration template: wrangler.hosted-pilot.template.jsonc (Worker-first ASSETS and DB, workers_dev and preview_urls false, no routes; replace only approved isolated DB placeholders in private local config). Required runtime binding names are PCC_PILOT_CONFIG and PCC_AUTH_KEY_HEX. For new leases omit clientId: the exact canonical HTTPS origin supplies the public CIMD client ID at /.well-known/oauth-cimd and the fixed /api/v1/auth/callback redirect. No confidential client secret is needed or sent in this mode. Existing opaque manually registered client IDs remain explicitly confidential and require PCC_OIDC_CLIENT_SECRET; do not fall back to them automatically. Optional diagnostic binding is not normal operation. Never publish values, private config, subject, URLs identifying owner resources, generated SQL or credentials. Never deploy wrangler.fixture.jsonc or wrangler.assembled-fixture.jsonc.

## Migration and attended verification

Inspect numbered migrations and actual target/migration state; verify recovery and exact additive schema before applying only approved pending SQL. No blind rerun, seed, schema downgrade or production data. Remote 0003–0005 application is not established by source or a Worker deployment.

Existing isolated synthetic authentication procedure: confirm route/preview off, automation paused/no in-flight, guarded disabled authority and drained prior requests. Reuse approved local identity/client/origin and pinned scripts/pilot-seed.mjs with private subject and generated SQL (rearm-verify-disabled). Prepare a short canonical base read-only lease omitting clientId for CIMD (field order mode, origin, ownerId, subject, recipient, authorityEpoch, recoveryEpoch, configRevision, issuedAtMs, expiresAtMs; optional publicV2 last). Validate exact bytes via scripts/pilot-config-preflight.mjs, update only its existing secret while disabled; verify active version, same code/bindings/target settings. Guarded rearm-enable and verify-enabled before temporary canonical route only. One attended private browser login; verify protected dashboard, scoped session/me, and logout; on any result turn route off, rearm-disable/verify-disabled, revoke and drain, verify again as needed. Do not initialise owner, replay an OAuth callback or rearm-prepare on an already prepared DB. No real data or optional recorded inventory required for base login. Secrets and exact local paths stay in private owner custody. See [acceptance](ACCEPTANCE.md) and [security](../security/BOUNDARIES.md).

## Public OAuth registration (CIMD)

Hugging Face supports Client ID Metadata Documents and public PKCE clients. The hosted Worker emits only fixed non-sensitive registration JSON on the exact same-origin GET /.well-known/oauth-cimd during a valid attended lease, with the callback URI derived from the same canonical origin used for authorization and token exchange. No cookies, owner identifiers, D1 contents or assets are exposed by this route. Keep the existing disabled-route/teardown policy; the metadata is not an always-on public exception. The login still requests only openid, uses the existing single-use state, S256 PKCE, nonce, RS256 issuer/audience/subject verification, server session and independent scope/revocation. No repository scopes. Before a new attended attempt, verify exact metadata reachability and callback equality while temporarily enabled and the remaining lease is valid. Never substitute a different app's client ID or redirect. The old provider-side manual registration is not verified by this source change. See [HF OAuth documentation](https://huggingface.co/docs/hub/en/oauth). The provider-side authorization and real owner dashboard require attended verification; synthetic CI alone is not proof.
