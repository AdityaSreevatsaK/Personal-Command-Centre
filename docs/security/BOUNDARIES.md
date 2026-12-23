# Security boundaries

PCC source is public; access, actual configuration and records must be private. See [current state](../PROJECT-STATE.md) for what is actually enabled. A synthetic read-only hosted deployment is not production readiness.

- All protected routes and static assets traverse fail-closed Worker checks. Only fixed neutral sign-in and reviewed callback surface may be anonymous; no SPA API fallback, public private-app assets, alternate origin or preview bypass.
- Hosted OIDC verifies RS256 signature, issuer/audience/subject, state/nonce, PKCE and time; owner subject is preverified, never first-login assignment. HttpOnly Secure same-site session cookies, server revocation, exact origin/CSRF and bounded requests. Scope is separately resolved against configured authority, current epochs/expiry and D1. Cookie recognition alone is insufficient.
- Browser session status and me establish current capability; late results/drafts are discarded on scope change, expired access or logout. Server still checks every request. Native START409 recovery is same-origin read-only current scope only, not a credential or mutation bypass.
- Bind reads/writes to current independent scope, retention/recovery, completeness and revision. Use canonical original command idempotency, same-primary atomic guards and minimal receipts. Do not infer independent grants from DB mirrors or user input, persist raw credential mirrors, create duplicate ledgers or replay uncertain operations. Reconciliation is distinct from new write permission.
- Sensitive records (health, finance, notes, documents) require profile consent/field policy, encryption, protected key custody, step-up where applicable, deletion/restore/revocation and independent authority. Crypto/backup components and synthetic tests do not prove real key custody or whole-system recovery. No real personal records before acceptance. External AI only public information under separately reviewed integration; no private metadata.
- Keep CSP, private no-store, safe errors and restrictive asset routing. Public diagnostics must not reveal stage, identity, cookies, CSRF, tokens, raw provider response, secret values or private configuration. Use bounded private evidence only. Do not log raw receipts or personal record data.
- The default foundation Worker verifier denies all; synthetic fixtures are loopback-only with generated credentials. Never deploy fixtures. Actual hosted pilot has a short independent configured lease and canonical auth/scope; it is not a production recovery witness or real domain grant.
- No paid resources, new permissions, persistent exposure, provider activation or destructive operations without applicable review/approval. Maintain route/preview off outside approved attended pilot; verify safe teardown separately from code deployment.

See [development and deployment](../operations/DEVELOPMENT.md), [acceptance gates](../operations/ACCEPTANCE.md) and exact source in apps/api/src/auth, core and security. Do not weaken checks to make a UI or test pass.

## Private records encrypted by the server

Owner decision, 23 December 2026: signing in is enough to read private records. There is no recovery code, passkey or second step. This replaces the earlier browser-held key design for these records.

- `apps/api/src/core/private-records.ts` encrypts each record in the Worker before D1 stores it: AES-256-GCM, a fresh random 96-bit nonce per write, and a separate key per record kind derived with HKDF-SHA-256 from the Worker secret `PCC_PRIVATE_DATA_KEY`. Owner, kind, id and revision are authenticated, so a stored value cannot be moved to another record or an older revision of it replayed under a newer number.
- It protects a leaked database or database backup, which holds ciphertext only. Record ids, kinds, revisions, timestamps and approximate sizes stay readable.
- It does not protect content from whoever controls the Cloudflare account or the deployed application, or from anyone using a signed-in session. This is not end-to-end encryption and must not be described as such.
- Wellness (`core/wellness-records.ts`) also leaves readable the profile position (1 or 2), whether a record is a day, ailment or medicine, and which calendar months have daily records. A Pacer CSV is read only in the browser; the confirmed day, steps and weight values are all that is sent. The server, not the browser, holds the key.
- It cannot detect the whole database being restored to an older consistent copy.
- Losing the key loses the records. The stored format carries a key version so that rotation can be added; rotation is not implemented.

## Proposed ordinary-record primary-authoritative mode (decision required)

A separately reviewed optional owner policy may enable only non-sensitive tasks and goals on the existing canonical D1 ledger. This is an explicit alternative to independently witnessed domain inventory and receipts, not an implementation of that stronger guarantee. Identity, current scope, same-statement SQL fences, original-key receipts, revision checks, bounded retention and no replay remain mandatory. Primary-only recovery cannot detect a rollback to an internally consistent older snapshot; restore, corruption, authority changes or ambiguous no-effect attempts must suspend this mode until independent owner reconciliation. No automatic grant bootstrap, purge, sensitive records, Notes, finance, health, live intelligence or scheduler admission. Absent policy, the working authentication and current capabilities are unchanged. Activation needs explicit architecture approval and reviewed domain migration/onboarding on the existing database; this candidate is not deployed or an approval.
