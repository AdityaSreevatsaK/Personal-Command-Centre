# Automated Taiyou Home Pages production deployment

Protected master consumes the exact protected release's immutable Verify package and same-source CodeQL success. No rebuild, credentialed PR execution, duplicate package or automatic database writes. Live read-only D1 gate checks exact history, scratch schema, current ordinary authority, no open attempts, Gateway retention and production policies. Complete bounded provider history must prove no prior attempt. Unknown outcome stops. Rollback only to the exact confirmed same-schema predecessor.

## One-time setup

After protected release and independent review, use trusted current master and exact clean protected release checkout, existing locked Wrangler 4.173.1 and Node22.24.0, authorised owner gh login, owner-only encrypted local folder outside repositories and sync, existing private canonical owner config. Close workspace tabs, keep old Worker route and flags off, no competing operation. Existing free plan only. Use two distinct account-restricted tokens: Pages Edit and D1 Read. Exact target checks are not provider project-level credential scope. Do not use a broad owner bearer or D1 write in CI. Configure GitHub environment pcc-pages-production restricted to master only, no tags or routine approval; preserve branch protection. If required scope is unavailable, stop.

Private descriptor keys: accountId, databaseId, ownerConfigFile, sourceDir, controlSha, releaseSha, stage (9 for core P2), wranglerRoot, pagesTokenFile, d1ReadTokenFile, restrictedTokensConfirmed (true only after checking actual scope). Run from trusted control: `node scripts/pcc-production-initial-setup.mjs <private-descriptor-path>`. Verify protected refs/CI/artifact, exact target/prior deployment, backup and offline checks, missing migrations, initial authority and Gateway atomic onboarding, named encrypted production policies, read-only live schema. Install four environment secrets by stdin (PCC_PAGES_ACCOUNT_ID, PCC_PAGES_D1_ID, PCC_PAGES_DEPLOY_TOKEN, PCC_D1_READ_TOKEN); enable PCC_PAGES_DEPLOY_ENABLED last and dispatch once. No manual upload or routine local push. Initial catch-up only from exact known dashboard or exact immediate predecessor, attended dispatch only for schema changes; no cross-schema rollback. Existing activated or interrupted setup requires controlled recovery, never fresh reseed. Preserve backup and marker; no blind retry. Dispatch acknowledgement is not publication: require actual PCC_PAGES_PRODUCTION_VERIFIED/ALREADY_CURRENT and owner browser acceptance.

Subsequent verified code-only releases deploy automatically. Future DDL requires reviewed owner-local migration, live compatibility and attended fresh dispatch. AI is optional, not required for core; stage10 only after exact protected P3 migration and separately reviewed activation. Never transmit private data or use paid fallback. Stop on ambiguity or drift, disable publishing and reconcile.

`PCC_OWNER_PRESENTATION` is an optional, production-only encrypted secret that the release gate accepts at stages 9 and 10; never add or remove it during a release.

`PCC_WEATHER_LOCATION` is optional in the same way. Its exact JSON keys are `mode` (`weather-location-v1`), `label` (1 to 40 characters), `latitude` and `longitude` (numbers, at most three decimals; rounded to two before use). A missing or malformed value shows the public Bengaluru city-centre forecast. The Worker sends only those rounded coordinates to Open-Meteo, whose terms allow non-commercial use with a visible credit and whose server logs may contain coordinates. Never put the real value in source, tests, documentation or previews.

`PCC_PRIVATE_DATA_KEY` is optional in the same way: exactly 64 lowercase hexadecimal characters (32 random bytes). It encrypts private records before they reach D1. Missing or malformed, only those records are unavailable; sign-in and everything else keep working. Generate it on the owner's own machine and keep a copy in the owner's password manager: if it is lost or replaced, existing private records cannot be read again. Never put it in source, tests, logs, documentation or chat. Its limits are in [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server).

## Switching on private records (Notes, Prompts, Wellness)

[0011_private_records.sql](../../migrations/optional/0011_private_records.sql) and [0012_wellness_records.sql](../../migrations/optional/0012_wellness_records.sql) only add tables. They live outside `migrations/hosted-pilot/`, so they do not change the release stage (9). The read-only gate accepts production with none, either or both, matched against `d1_migrations`, and accepts `PCC_PRIVATE_DATA_KEY` absent or present. Number 0010 stays with the optional public AI, which is not applied.

The owner runs these steps, or approves each one. Stop on any unexpected output; never retry a command whose result is unknown.

Before starting:

- The release containing these files is on protected master and verified in production. An older gate stops every release on the new tables or the new secret. A release that changes `migrations/` is published only by manual workflow dispatch and is not rolled back automatically.
- No release is running or about to start.
- A clean trusted control checkout of current master with LF files (see below), the locked Wrangler 4.173.1, and an owner-only encrypted folder outside repositories and sync.

In that folder, create `wrangler.json` with the real account and database ids, which are never committed:

```json
{"name":"pcc-hosted-synthetic-pilot","compatibility_date":"2025-12-01","account_id":"<account id>","d1_databases":[{"binding":"DB","database_name":"pcc-hosted-synthetic-pilot-db","database_id":"<database id>","migrations_dir":"migrations","migrations_table":"d1_migrations"}]}
```

Then, in PowerShell from the control checkout:

```powershell
$private = '<owner-only folder>'
$wrangler = '<wrangler root>\node_modules\wrangler\bin\wrangler.js'
$config = "$private\wrangler.json"

# 1. Stage only the two optional files and check their pins. Expect PINS_OK.
New-Item -ItemType Directory "$private\migrations"
Copy-Item migrations\optional\*.sql "$private\migrations\"
node --input-type=module -e "const g=await import('./scripts/pcc-production-schema-gate.mjs');g.pinnedOptionalFiles(process.argv[1]);console.log('PINS_OK')" "$private\migrations"

# 2. Back up (the database may not answer while it exports), then load the copy offline.
# Expect: ok 0, then the applied names, 0001 to 0009 only.
node $wrangler d1 export DB --remote --config $config --output "$private\before-private-records.sql"
node --input-type=module -e "import {DatabaseSync} from 'node:sqlite';import fs from 'node:fs';const d=new DatabaseSync(':memory:',{enableForeignKeyConstraints:false});d.exec(fs.readFileSync(process.argv[1],'utf8'));console.log(d.prepare('PRAGMA integrity_check').get().integrity_check,d.prepare('PRAGMA foreign_key_check').all().length,d.prepare('SELECT name FROM d1_migrations ORDER BY id').all().map(x=>x.name).join())" "$private\before-private-records.sql"

# 3. Expect exactly 0011 and 0012 as pending, then apply.
node $wrangler d1 migrations list DB --remote --config $config
node $wrangler d1 migrations apply DB --remote --config $config

# 4. Expect 0001 to 0009, 0011, 0012, then four table names.
node $wrangler d1 execute DB --remote --config $config --command "SELECT name FROM d1_migrations ORDER BY id"
node $wrangler d1 execute DB --remote --config $config --command "SELECT name FROM sqlite_schema WHERE type='table' AND name IN('private_record','wellness_profile','wellness_record','wellness_receipt') ORDER BY name"
```

5. Run the release gate against production, using the restricted Pages and D1 Read tokens. Set `CLOUDFLARE_ACCOUNT_ID`, `PCC_EXISTING_D1_ID`, `PCC_PAGES_TOKEN` and `PCC_D1_READ_TOKEN` in that shell only, run `node scripts/pcc-production-schema-gate.mjs migrations\hosted-pilot 9`, expect `PCC_PRODUCTION_SCHEMA_COMPATIBLE`, then close the shell. If it is denied, the next release will be denied too: resolve that first.
6. Generate the key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`, save it in the password manager, then set `CLOUDFLARE_ACCOUNT_ID` and enter it at the prompt of `node $wrangler pages secret put PCC_PRIVATE_DATA_KEY --project-name taiyou-home` (production only, never preview).
7. A Pages secret takes effect only with a new deployment. Let the next protected release publish it. Then, signed in, add a sample note and a sample Wellness entry, reload, and delete both.

Keep the backup in the encrypted folder until both pages are confirmed, then delete it according to the owner's retention choice.

### Rolling back

- To switch the features off, run `node $wrangler pages secret delete PCC_PRIVATE_DATA_KEY --project-name taiyou-home`; it applies from the next deployment. Keep the tables and the key: the stored records stay sealed and can be read again with the same key.
- If `apply` fails, run the two step 4 queries. The gate accepts a file that is recorded and whose tables exist, and denies a table without its history row or the reverse. Do not rerun until the cause is known.
- Removing the tables destroys data and needs separate approval. Only while all four are empty: drop `wellness_record`, `wellness_receipt`, `wellness_profile` and `private_record` in that order, then delete the 0011 and 0012 rows from `d1_migrations`.
- Restoring the backup, or D1 Time Travel, also discards every later write to tasks, goals and links. Treat it as a last resort with separate approval.
- Do not revert the gate change while the tables exist, or every release will be denied.

### Retained callback diagnostic and Windows checkout
The exact historical blank `pcc_callback_diagnostic` table (arm source a02e88bc / 5d32cc7a; cleanup b50a9b5b) may remain. The read-only gate compares its entire historical CREATE TABLE including singleton and enum constraints, and requires count zero. No other unexpected object is admitted. Preserve presence through offline backup and every migration; do not drop, recreate, clean or read stage rows. No diagnostic opt-in binding in Pages. If malformed or nonempty, stop for controlled reconciliation, not deletion.
On Windows, both dedicated trusted control and release checkouts must have byte-exact LF files. Configure per checkout `git config --local core.autocrlf false` and `git config --local core.eol lf` BEFORE checkout/update. Verify tracked files clean first; if existing CRLF, rematerialise tracked files from exact protected HEAD only in the clean dedicated checkout, never private owner files. `git ls-files --eol` should show `w/lf` for pinned text; no rewriting or normalising bytes to bypass hashes. Retain existing locked Wrangler checkout and private descriptor/token/config files. Recheck source and migration pins. Setup reports fixed phase, code, remote write possibility and marker status only; never raw provider errors, paths or records. A read-only preflight stop before STARTED can continue after reviewed correction and actual state verification, not after unknown mutation. Do not delete STARTED or overwrite any prior backup.

After the exact protected control-only correction, reuse the already prepared release checkout, descriptor, account/DB, tokens and Wrangler installation. Change only the existing private descriptor's controlSha to the newly protected master; releaseSha and stage 9 unchanged. The unchanged release artefact must still be available. Run the original one command only after verifying unchanged production state and no prior setup directory/STARTED marker. A marker or uncertain effect requires controlled reconciliation, never deleting the marker or repeating setup. No intermediate upload or additional credential.

## Provider contract audit and bounded preflight inventories (21 December 2026)
Cloudflare Pages deployment listing uses per_page=25 (official https://developers.cloudflare.com/pages/configuration/api/ specifies 1–25; HTTP 400/8000024 otherwise). Scan the unfiltered inventory to avoid total_count filter ambiguity, at most 100 deployments/four pages; require exact page/count/per_page/total_count/total_pages, stable totals, unique IDs and complete results, with a second full scan for multipage history. Require the exact production predecessor ID and hash; deny any matching source attempt regardless of outcome, including preview and matching abbreviated hash. Valid 7–64 hexadecimal provenance is normalised to lowercase; unknown or malformed provenance, bound excess, duplicate, changing or incomplete page metadata denies. Never request an out-of-range page, truncate or treat a partial list as complete. The provider has no transactional history snapshot; owner exclusivity and exact latest/canonical rechecks still required. Cloudflare may expire old deployments; do not infer deleted historical records.
Cloudflare contracts cross-checked: GET Pages project and deployment metadata, PATCH named secret_text production env_vars (other settings retained, readback required), GET D1 UUID/name, POST D1 /query single sql and batch array of sql (https://developers.cloudflare.com/api/d1/methods/query/), Pages rollback POST by exact UUID, Wrangler locked auth token JSON, D1 export/migrations apply --remote and Pages deploy --no-bundle --commit-hash. These are documented shapes, not a claim of live verification. Existing fail-closed write acknowledgement, backup, policy, auth, migration, rollback and token safeguards unchanged. GitHub repository/environment variable list limit 30, secret list 100; bounded complete unique inventories up to 100; artifact list explicit max100 and exact count. GitHub run list per_page50 is within 100. Environment and branch policy reads already passed owner preflight. References: https://docs.github.com/en/rest/actions/variables, https://docs.github.com/en/rest/actions/secrets, https://developers.cloudflare.com/api/pages/methods/edit/, https://developers.cloudflare.com/workers/wrangler/commands/d1/, https://developers.cloudflare.com/workers/wrangler/commands/pages/.
Cloudflare HTTP status and known 8000024 mapped to closed codes; fixed transport/timeout/invalid-envelope/API-denied codes, no raw body, URL, provider error message, token, path, SQL or stack. Mutations never retried; remoteWritePossible remains set before every write. Owner reported retained-empty check passed, DEPLOYMENT_PREFLIGHT stop before STARTED and no remote write attempted. Reuse original continuation only after corrected protected master SHA and unexpired artifact are verified; no repeated owner preparation, release update, credential change or database modification.

S07 provider contract audit additionally requires a harmless existing-owner-bearer two-SELECT D1 REST batch probe before STARTED. It proves the actual batch response envelope, not mutation semantics; exact pinned five-statement Gateway transaction and postflight remain required. GitHub secret stdin uses exact value bytes without an appended newline. No new credential, live mutation, or repeated owner preparation. Existing named individual policy PATCH remains unchanged; no unreviewed combined mutation.

## PR68 incident-specific forward recovery (not authorised yet)
The failed deployment's first exception was discarded. Never infer the root cause from rollback alone. Existing same-status/body probes now classify the first failing stage without logging raw provider responses or credentials. The recovery field is deliberately absent from the active policy. A future protected control change requires independent S02 clearance, actual S07 read-only provider reconciliation, proof of the failed assertion and a corrected new release tree; pin exact restored and failed commit hashes, hashed deployment identities, latest role, complete stable history digest, evidence and clearance commit. No repeated upload of the failed SHA, generic predecessor exception, schema change, or unknown-cause authorisation. The new protected release must descend from the failed Git parent while retaining the restored schema; normal immutable artifact, complete history, provider checks and code-only rollback remain mandatory. No active configuration or production operation in this review.
