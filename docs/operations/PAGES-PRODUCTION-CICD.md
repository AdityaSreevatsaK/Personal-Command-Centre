# Automated Taiyou Home Pages production deployment

Protected master consumes the exact protected release's immutable Verify package and same-source CodeQL success. No rebuild, credentialed PR execution, duplicate package or automatic database writes. Live read-only D1 gate checks exact history, scratch schema, current ordinary authority, no open attempts, Gateway retention and production policies. Complete bounded provider history must prove no prior attempt. Unknown outcome stops. Rollback only to the exact confirmed same-schema predecessor.

## One-time setup

After protected release and independent review, use trusted current master and exact clean protected release checkout, existing locked Wrangler 4.173.1 and Node22.24.0, authorised owner gh login, owner-only encrypted local folder outside repositories and sync, existing private canonical owner config. Close workspace tabs, keep old Worker route and flags off, no competing operation. Existing free plan only. Use two distinct account-restricted tokens: Pages Edit and D1 Read. Exact target checks are not provider project-level credential scope. Do not use a broad owner bearer or D1 write in CI. Configure GitHub environment pcc-pages-production restricted to master only, no tags or routine approval; preserve branch protection. If required scope is unavailable, stop.

Private descriptor keys: accountId, databaseId, ownerConfigFile, sourceDir, controlSha, releaseSha, stage (9 for core P2), wranglerRoot, pagesTokenFile, d1ReadTokenFile, restrictedTokensConfirmed (true only after checking actual scope). Run from trusted control: `node scripts/pcc-production-initial-setup.mjs <private-descriptor-path>`. Verify protected refs/CI/artifact, exact target/prior deployment, backup and offline checks, missing migrations, initial authority and Gateway atomic onboarding, named encrypted production policies, read-only live schema. Install four environment secrets by stdin (PCC_PAGES_ACCOUNT_ID, PCC_PAGES_D1_ID, PCC_PAGES_DEPLOY_TOKEN, PCC_D1_READ_TOKEN); enable PCC_PAGES_DEPLOY_ENABLED last and dispatch once. No manual upload or routine local push. Initial catch-up only from exact known dashboard or exact immediate predecessor, attended dispatch only for schema changes; no cross-schema rollback. Existing activated or interrupted setup requires controlled recovery, never fresh reseed. Preserve backup and marker; no blind retry. Dispatch acknowledgement is not publication: require actual PCC_PAGES_PRODUCTION_VERIFIED/ALREADY_CURRENT and owner browser acceptance.

Subsequent verified code-only releases deploy automatically. Future DDL requires reviewed owner-local migration, live compatibility and attended fresh dispatch. AI is optional, not required for core; stage10 only after exact protected P3 migration and separately reviewed activation. Never transmit private data or use paid fallback. Stop on ambiguity or drift, disable publishing and reconcile.

The publisher uploads only when `releaseParent` is the live commit, and a release merge always has the current release tip as its first parent. So deploy each merged release before preparing the next one. If Verify fails on a merged release tip, re-run that Verify run before master changes any pinned file, because the push run and the publisher compare the release with current master. A tip that cannot pass Verify blocks later releases until a reviewed control change.

Package bounds: `scripts/pcc-pages-package.mjs` accepts at most 96 site files, 8 MiB and a 16384-byte manifest; the download step accepts those plus the manifest (97 entries, 9 MiB). Raise them together. If deployment stops before upload for a control-only reason, merge the correction to master and dispatch `PCC Pages production deployment` on master once; re-running the failed run is refused. The Verify artifact is kept for one day.

`PCC_OWNER_PRESENTATION` is an optional, production-only encrypted secret that the release gate accepts at stages 9 and 10; never add or remove it during a release.

`PCC_WEATHER_LOCATION` is optional in the same way. Its exact JSON keys are `mode` (`weather-location-v1`), `label` (1 to 40 characters), `latitude` and `longitude` (numbers, at most three decimals; rounded to two before use). A missing or malformed value shows the public Bengaluru city-centre forecast. The Worker sends only those rounded coordinates to Open-Meteo, whose terms allow non-commercial use with a visible credit and whose server logs may contain coordinates. Never put the real value in source, tests, documentation or previews.

`PCC_GOOGLE_CALENDAR_ICS_URL` is optional in the same way. Its value is one Google Calendar "Secret address in iCal format": `https://calendar.google.com/calendar/ical/<calendar>/private-<key>/basic.ics`, exactly, with nothing added. Anyone who holds it can read the whole calendar, so never put it in source, tests, logs, documentation or chat. See [Google Calendar](#google-calendar-read-only) for the order of steps and the limits.

`PCC_PRIVATE_DATA_KEY` is optional in the same way: exactly 64 lowercase hexadecimal characters (32 random bytes). It encrypts private records before they reach D1. Missing or malformed, only those records are unavailable; sign-in and everything else keep working. Generate it on the owner's own machine and keep a copy in the owner's password manager: if it is lost or replaced, existing private records cannot be read again. Never put it in source, tests, logs, documentation or chat. Its limits are in [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server).

## Google Calendar (read only)

The Worker fetches the secret address only for the signed-in owner, follows no redirect and keeps the result for at most two minutes in memory. Nothing is stored in D1 and nothing is written to Google. Only each event's title, times and location reach the page. The next 31 IST days are listed, at most 200 events.

Steps, in this order:

1. Release the code and confirm that release is verified in production. An older gate denies every release once the secret exists. Until the secret is saved, the homepage shows nothing new and the Calendar page (`/calendar`) says Google Calendar is not connected.
2. In Google Calendar on a computer: Settings, choose the calendar, Integrate calendar, then copy "Secret address in iCal format". Work or school accounts may not offer it.
3. On the owner's machine, set `CLOUDFLARE_ACCOUNT_ID`, run `node $wrangler pages secret put PCC_GOOGLE_CALENDAR_ICS_URL --project-name taiyou-home` and paste the address at the prompt (production only, never preview). Never pass it as a command argument.
4. A Pages secret takes effect only with a new deployment. Let the next protected release publish it; do not retry or upload a deployment by hand, which the publisher would not recognise.
5. Signed in, open the Calendar page and compare it with Google Calendar.

To switch it off, delete the secret; that applies from the next deployment. If the address may have been seen by someone else, use Reset next to it in Google Calendar, then save the new one.

Limits:

- One calendar. Google decides how soon its iCal feed reflects a change; this app adds at most two minutes.
- Repeats are read for daily, weekly, monthly and yearly rules with `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY`, `BYMONTHDAY`, `BYMONTH`, `WKST`, excluded dates and changed or cancelled single occurrences.
- Repeat work is bounded because anyone can send an invitation. A `COUNT` above 5,000 is not read, one series is walked for at most 1,500 periods, and all series share 6,000. Cheaper series are read first. A series over a limit is left out and counted as not shown. This limits CPU use but does not guarantee the Workers free plan CPU limit.
- Not read: `BYSETPOS`, `BYYEARDAY`, `BYWEEKNO`, hourly or shorter rules, `RDATE`, "this and following" overrides, a yearly `BYDAY` or `BYMONTHDAY` without `BYMONTH`, and time zone names that are not IANA names. The page says that some events can't be shown.
- A feed over 2 MiB or 5,000 events is refused as unavailable. Parsing a feed of about 1,000 events took about 9 ms on a desktop; a much larger calendar may exceed the Worker CPU limit and show as unavailable.
- A 503 carries `X-PCC-Reason`: `CALENDAR_SETTING` (the value is not an accepted address), `CALENDAR_FETCH` (Google did not return the file) or `CALENDAR_CONTENT` (too large or not a complete calendar).

## Switching on application icons

[0015_gateway_link_icons.sql](../../migrations/optional/0015_gateway_link_icons.sql) only adds one table, needs no secret and does not change the release stage. The owner runs or approves this. The release that adds this file changes `migrations/`, so its automatic run stops before upload: let that run finish, then dispatch `PCC Pages production deployment` on master once. First confirm the release containing the file is verified in production, because an older gate stops every release on the new table. Then back up D1, stage and apply only that file with the steps for [private records](#switching-on-private-records-notes-prompts-wellness) in a new folder, and run the release gate. No new deployment is needed: reload the Applications page.

Rolling back the application code is safe: older code ignores the table and shows initials. Keep the gate on a control revision that lists 0015 while the table exists.

## Switching on bills

[0016_bill_records.sql](../../migrations/optional/0016_bill_records.sql) adds one table and does not change the release stage. It uses the existing `PCC_PRIVATE_DATA_KEY`; without that key bills stay "Not set up yet". The owner runs or approves each step, in this order:

1. Release the code. It is safe before the table exists: the page says "Not set up yet" and the homepage shows nothing. The release changes `migrations/`, so its automatic run stops before upload: let that run finish, then dispatch `PCC Pages production deployment` on master once.
2. Confirm that the release is verified in production and that protected master, which runs the gate, lists 0016.
3. Back up D1, then stage and apply only this file with the steps for [private records](#switching-on-private-records-notes-prompts-wellness) in a new folder. Expect only 0016 as pending, then 0016 in `d1_migrations` and the `bill_record` table.
4. Run the release gate and expect `PCC_PRODUCTION_SCHEMA_COMPATIBLE`.
5. Reload the Bills page. No new deployment is needed. Add a sample bill, mark it paid, undo, then delete it.

Once the table exists, a gate that does not list 0016 stops every release with a history error, so never revert that pin. Rolling back the application code is safe: older code does not know the table or the kind, so bills disappear from view, stay sealed and return with the newer code. Removing the table destroys the bills and needs separate approval.

## Planner encryption and task email: one activation order

Both are off after the release, and **each can be activated without the other**: only encryption is steps 1 to 4, only the email is steps 1 and 5 to 7. The linked sections hold the exact commands. Every approval is for that step alone.

| Step | What happens | Needs the owner's approval |
| --- | --- | --- |
| 1 | Release the code once for both. Confirm in production that nothing changed, and that protected master, which runs the gate, lists 0019, 0020 and the four email secret names | The merge and the manual deployment run |
| 2 | Confirm that 0011, the optional table for notes, is live. If not, back up D1 and apply it first ([private records](#switching-on-private-records-notes-prompts-wellness)). Keep at least one note, then [prove the saved key](#proving-the-saved-key) offline. If the ids differ, stop here; the email can still go ahead while nothing is sealed | Any remote read to check for 0011; if it is missing, the remote backup and applying it. Only the owner enters the key |
| 3 | Back up D1, apply only 0019 and run the gate ([steps 4 to 6](#encrypting-planner-text-not-activated)), then the dry run and a sample task. Without 0011 and a note, new saves would be sealed, but the dry run would say `"keyProven":false` and the conversion would answer 409 | The remote backup and applying 0019 |
| 4 | Convert the earlier items until `"done":true` ([step 7](#encrypting-planner-text-not-activated)), then decide how long to keep the plain-text backup | The conversion |
| 5 | Back up D1 again, apply only 0020 in a new folder and run the gate ([step 3](#activation)) | The remote backup and applying 0020 |
| 6 | Create the Gmail account and app password, enter the four Pages secrets, let the next protected release publish them, and save the Actions secret ([steps 4 to 8](#activation)) | The account, the secrets and that release |
| 7 | Set `PCC_TASK_EMAIL_ENABLED`, run the workflow once and check the inbox ([step 9](#activation)) | The variable and the first real email |

Encryption comes first so that the first real email already proves that sealed tasks can be read, but the order can be reversed. The email itself is always plain text. Once tasks are sealed, it needs the same `PCC_PRIVATE_DATA_KEY`. It opens only the open High priority tasks that are overdue or due by tomorrow, and sends nothing if the key is missing or wrong while any task is sealed.

## Encrypting planner text (not activated)

[0019_task_sealing.sql](../../migrations/optional/0019_task_sealing.sql) adds one empty table that acts as a switch. While it exists, every saved task or goal keeps its title, category, milestones and repeat pattern only as ciphertext, sealed with the existing `PCC_PRIVATE_DATA_KEY`. Items saved earlier stay readable until they are next changed or converted. The release stage does not change. The owner runs or approves each step, in this order:

1. Switch on [private records](#switching-on-private-records-notes-prompts-wellness) first and keep at least one note. The conversion below refuses to start unless the key opens a note.
2. Release the code. Without the table nothing changes. The release changes `migrations/`, so its automatic run stops before upload: let that run finish, then dispatch `PCC Pages production deployment` on master once. Confirm that it is verified in production and that protected master, which runs the gate, lists 0019.
3. [Prove the saved key](#proving-the-saved-key). After the conversion everything depends on it, and Cloudflare never shows it again. If the ids differ, stop here.
4. Back up D1, then stage and apply only this file with the steps for private records in a new folder. Expect only 0019 as pending, then 0019 in `d1_migrations` and the `task_sealing` table. Run the release gate and expect `PCC_PRODUCTION_SCHEMA_COMPATIBLE`. Keep this backup, which holds the plain text, in the encrypted folder until step 7 is done and the saved key matches.
5. Before any other change in the planner, sign in and run the command below in the browser's developer console, exactly as it stands. It writes nothing. Expect `"switch":"on"`, `"keyProven":true`, the `keyId` from step 3, and 0 `problems` in every part. `"keyProven":false` means that no note proves the key. Status 503 means a missing or wrong key, or an expired session: correct that first, because until then either no task can be saved or new text is sealed with a key that does not fit the notes.
6. Add a sample task, edit it, reload and delete it.
7. Convert the items saved earlier: run the same command with `true` in place of `false` in its last line. Nothing else starts it. It converts, then checks everything again.

```js
await (async convert=>{
 const {csrf}=(await (await fetch('/api/v1/me')).json()).data,result={done:true},problemItems=[];
 for(const write of convert?[true,false]:[false])for(const part of ['items','digests',...(write?[]:['check'])]){
  let ready=0,problems=0,after=0;
  while(after!==null){
   const reply=await fetch(`/api/v1/productivity/sealing?part=${part}&after=${after}`,write?{method:'POST',headers:{'X-CSRF-Token':csrf}}:{}),{data}=await reply.json();
   if(!reply.ok)return `stopped at ${part} ${after}, status ${reply.status}: nothing is lost`;
   ready+=data.ready;problems+=data.problems;after=data.next;
   if(!write){Object.assign(result,{switch:data.switch,keyId:data.keyId,keyProven:data.keyProven});problemItems.push(...data.problemItems);}
  }
  if(!write){result[part]={ready,problems,next:after};if(ready||problems)result.done=false;}
 }
 return JSON.stringify({...result,problemItems});
})(false)
```

**Done** means `"done":true`: `"ready":0`, `"problems":0` and `"next":null` for both `items` and `digests`. Anything else is unfinished. The last part, `check`, opens every sealed item and must show 0 `problems` too. A single page of the route also has `done`, but only for the rows from its `after` on.

It converts 15 items, then the fingerprints of 40 earlier saves, in each request. Every request is one transaction that changes all of its rows or none, is refused while a save is unsettled, and replaces an item only if it is exactly as it was read, so no edit is lost. Stopping is safe: both forms work together, and running it again goes on with what is left. Status 409 means that no note proves the key.

`problemItems` names what was left as it was, by kind and id:

- In `items`, an item that could not be converted exactly.
- In `digests`, an earlier save whose receipt is missing. It keeps its old fingerprint, because the two can only be replaced together. An add then has no id.
- In `check`, a sealed item that cannot be opened. The planner's list then answers 503, and so do the homepage priorities when they would show it. Do not delete it. Keep the newer release live and decide with the owner whether to restore that row from the backup. If the command stops with 503 before it gets that far, open `/api/v1/productivity/sealing?part=check` in the signed-in browser: it also names items sealed with another key.

Opening a sealed item takes the Worker about 0.04 ms. The homepage and reminders therefore open only the items they show and the open goals due within the week or overdue; the rest are checked and counted by their readable fields. The planner's own list opens one page of 25.

A saved change used to keep a SHA-256 fingerprint of what was typed, which would let someone who holds the database test guesses at a title. With the switch on, a mark that depends on the key is stored instead, and the `digests` part replaces the earlier ones.

What stays readable: due date, priority, status, ids, revisions, times, and how long the text roughly is. Backups and D1 Time Travel from before the conversion still hold the plain text until they are deleted or expire.

### Proving the saved key

This compares a short id of the key in use with the id of the saved copy. The id is a keyed mark, so it does not reveal the key. The key itself never goes on a command line, into a file or over the network.

1. In the signed-in browser, open `/api/v1/productivity/sealing?part=items` and note `keyId`. This works before 0019 is applied.
2. On the owner's machine, open PowerShell in the clean control checkout of protected master and run `node scripts/pcc-private-key-id.mjs` with nothing after it. Use the Node version in `package.json`; it may print warnings first.
3. At the prompt, paste the copy from the password manager and press Enter. Nothing appears while it is entered. The script calculates offline with the app's own code, stores nothing and prints only the id. Windows clipboard history can keep a pasted key and sync it to other devices, so switch both off first, or type the key.
4. Compare all 32 characters. **If they are equal**, the saved copy is the key in use. **If they differ, stop:** do not apply 0019 or convert anything. Look for the right copy in the password manager and try again. Without it, notes and bills already depend on a key that nobody holds, so tell the owner before anything else changes.

Once something is sealed, `keyId` is also the `sealedBy` value of every sealed row; if one differs, the address answers 503. To see that in D1 itself, with approval for the remote read, run `SELECT DISTINCT json_extract(payload,'$.sealedBy') FROM tx_source WHERE kind IN('task','goal')`. Null stands for plain items.

### Going back to a release without this code

Older code cannot read a sealed item. It answers 503 for any list that holds one, for the homepage priorities and for reminders, and refuses to change or delete it, so it neither shows ciphertext as a title nor overwrites it. It still saves new items, as plain text. Nothing is lost, and the newer release shows everything again. One sealed item left over is enough to make the older release refuse the whole list, so open all of them first, while the newer release is still live:

1. Open `/api/v1/productivity/write-status` in the signed-in browser and require `"writable":true`. If it stays `false`, a save may be unsettled, and then nothing can be opened again. **If a save cannot be settled, the newer release must stay live.**
2. With approval, run `DELETE FROM d1_migrations WHERE name='0019_task_sealing.sql'` and `DROP TABLE task_sealing` together. From then on new items are plain, and an item that is still sealed stays sealed when it is edited.
3. Run the same console command with `true`. It now opens the items again. Require `"switch":"off"` and `"done":true`, with `"ready":0` **and** `"problems":0` in `items` and in `check`. If anything is left, do not roll back.
4. Roll back the code. Keep the gate's pin for 0019, which accepts its absence.

Never remove or replace `PCC_PRIVATE_DATA_KEY` while sealed items exist: the planner then shows as unavailable and refuses every save, and without the key their text cannot be recovered.

## Switching on private records (Notes, Prompts, Wellness)

[0011_private_records.sql](../../migrations/optional/0011_private_records.sql) and [0012_wellness_records.sql](../../migrations/optional/0012_wellness_records.sql) only add tables. They live outside `migrations/hosted-pilot/`, as does the [news schedule table](#four-hour-news-schedule-not-activated) (0013), so none of them changes the release stage (9). The read-only gate accepts production with any of the optional files applied or none, matched against `d1_migrations`, and accepts `PCC_PRIVATE_DATA_KEY` absent or present. Number 0010 stays with the optional public AI, which is not applied.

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

# 1. Check the pins of this checkout's optional files (expect PINS_OK), then stage
# only the two private record files. Never copy the whole folder: apply runs every file in it.
node --input-type=module -e "const g=await import('./scripts/pcc-production-schema-gate.mjs');g.pinnedOptionalFiles();console.log('PINS_OK')"
New-Item -ItemType Directory "$private\migrations"
Copy-Item migrations\optional\0011_private_records.sql,migrations\optional\0012_wellness_records.sql "$private\migrations\"

# 2. Back up (the database may not answer while it exports), then load the copy offline.
# Expect: ok 0, then the applied names: 0001 to 0009, and 0013 if the news schedule is already on.
node $wrangler d1 export DB --remote --config $config --output "$private\before-private-records.sql"
node --input-type=module -e "import {DatabaseSync} from 'node:sqlite';import fs from 'node:fs';const d=new DatabaseSync(':memory:',{enableForeignKeyConstraints:false});d.exec(fs.readFileSync(process.argv[1],'utf8'));console.log(d.prepare('PRAGMA integrity_check').get().integrity_check,d.prepare('PRAGMA foreign_key_check').all().length,d.prepare('SELECT name FROM d1_migrations ORDER BY id').all().map(x=>x.name).join())" "$private\before-private-records.sql"

# 3. Expect exactly 0011 and 0012 as pending, then apply.
node $wrangler d1 migrations list DB --remote --config $config
node $wrangler d1 migrations apply DB --remote --config $config

# 4. Expect 0001 to 0009, 0011, 0012 (and 0013 if already applied), then four table names.
node $wrangler d1 execute DB --remote --config $config --command "SELECT name FROM d1_migrations ORDER BY id"
node $wrangler d1 execute DB --remote --config $config --command "SELECT name FROM sqlite_schema WHERE type='table' AND name IN('private_record','wellness_profile','wellness_record','wellness_receipt') ORDER BY name"
```

5. Run the release gate against production, using the restricted Pages and D1 Read tokens. Set `CLOUDFLARE_ACCOUNT_ID`, `PCC_EXISTING_D1_ID`, `PCC_PAGES_TOKEN` and `PCC_D1_READ_TOKEN` in that shell only, run `node scripts/pcc-production-schema-gate.mjs migrations\hosted-pilot 9`, expect `PCC_PRODUCTION_SCHEMA_COMPATIBLE`, then close the shell. If it is denied, the next release will be denied too: resolve that first.
6. Generate the key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`, save it in the password manager, then set `CLOUDFLARE_ACCOUNT_ID` and enter it at the prompt of `node $wrangler pages secret put PCC_PRIVATE_DATA_KEY --project-name taiyou-home` (production only, never preview).
7. A Pages secret takes effect only with a new deployment. Let the next protected release publish it. Then, signed in, add a sample note and a sample Wellness entry, reload, and delete both.

Keep the backup in the encrypted folder until both pages are confirmed, then delete it according to the owner's retention choice.

### Rolling back

- To switch the features off, run `node $wrangler pages secret delete PCC_PRIVATE_DATA_KEY --project-name taiyou-home`; it applies from the next deployment. Keep the tables and the key: the stored records stay sealed and can be read again with the same key. **Do not delete it once planner items are sealed**, until [they have been opened again](#going-back-to-a-release-without-this-code): any list with a sealed item would answer 503 and every save would be refused. Entering the same key again and redeploying recovers it.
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

## Four-hour news schedule (not activated)

[pcc-public-news-schedule.yml](../../.github/workflows/pcc-public-news-schedule.yml) calls `POST /api/v1/scheduler/news` at minute 17 of every fourth hour (UTC). Without the flag the job is skipped, and without the token or the table the route answers 404. Signed-in refreshes keep the six-hour table until both exist; from then on they share the four-hour table with the schedule, so a feed is never fetched twice for one period. A claimed feed that fails waits for its next period. Because GitHub starts scheduled runs late by varying amounts, the scheduled run may claim a feed up to 30 minutes early.

Activate in this order. Each production step needs the owner's approval.

1. Release the code. Nothing changes.
2. Confirm that release is on protected master and verified in production. Its gate pins [0013_news_schedule_cache.sql](../../migrations/optional/0013_news_schedule_cache.sql) as optional, at the same release stage (9). An older gate stops every release once the table exists.
3. Back up D1, then apply only that file, using the steps for [private records](#switching-on-private-records-notes-prompts-wellness) with a new folder: check the pins, copy only `0013_news_schedule_cache.sql` into its `migrations`, export and check the backup, expect only 0013 as pending, apply, then expect 0013 in `d1_migrations` and the `pcc_public_news_cache_4h` table. Run the release gate as in step 5 there.
4. Generate a token of 64 lowercase hexadecimal characters (32 random bytes) on the owner's machine. Save it as the Pages production secret `PCC_NEWS_SCHEDULER_TOKEN` and deploy, so that it takes effect. `PCC_PUBLIC_NEWS_POLICY` must be valid; it expires after at most 90 days, and the schedule stops with it.
5. Save the same token as the repository Actions secret `PCC_NEWS_SCHEDULER_TOKEN`.
6. Set the repository variable `PCC_NEWS_SCHEDULE_ENABLED` to `true`, run the workflow once by hand and expect `PCC_NEWS_SCHEDULE claimed=... published=...`, then check the News page.

To stop, set the variable to anything else. Removing the Pages secret and redeploying returns reads to the six-hour table; leave the new table in place. To change the token, replace both secrets and redeploy.

Cost: six runs a day, about 186 a month, each billed as one minute if billing applied. Standard runners are free for this public repository, and skipped runs use nothing. GitHub can disable schedules in a public repository after 60 days without repository activity. A run fails when every due feed fails, so that GitHub notifies the owner.

## Task email (not activated)

[pcc-task-email-schedule.yml](../../.github/workflows/pcc-task-email-schedule.yml) calls `POST /api/v1/scheduler/task-digest` from 07:00 and from 18:00 IST. The email lists open High priority tasks (not goals) that are overdue or due today or tomorrow in India time, soonest first, at most 50. Nothing is sent when there are none.

**What leaves the app:** the title and due date of each listed task, from the sending Gmail account through Google's mail servers to the address in `PCC_TASK_EMAIL_RECIPIENT`. Google can read them, and they stay in both mailboxes until deleted there. Encryption of tasks in D1 does not cover the email. Notes, categories, goals and all other records are never included, and the subject is always "High priority tasks".

The request cannot choose the recipient, the sender or the content. The Worker speaks SMTP over TLS to `smtp.gmail.com:465` with a Google app password, through Workers TCP sockets and without a new dependency.

The route answers 404 until all four Pages secrets below and `PCC_OWNER_PRIMARY_TASKS_POLICY` are valid. Without the table it sends nothing. Each slot is claimed in `pcc_task_email_slot` before sending, so a repeated or simultaneous call sends nothing. A send that certainly failed releases the claim, so the next attempt can send, unless the database also fails: then the slot stays claimed, nothing is sent twice, and the next slot covers what is still due. The same happens if the database stores a claim but its reply is lost: that attempt fails without sending, the spare attempts answer 204, and that slot's email is not sent. A send with an unknown outcome keeps the claim: an email can be missed, but is not sent twice.

### Timing

GitHub's schedule is not punctual enough for exactly 07:00 and 18:00. It can start late and drop runs. In this repository, between 23 and 26 December 2026, the four-hour news schedule started 9 of 16 runs, and 7 of those 9 were about two to four hours late. Expect the email up to about four hours late, and sometimes not at all.

- The workflow tries three times for each slot, at 07:02, 07:47 and 09:17 and at 18:02, 18:47 and 20:17 IST. The first attempt that arrives sends; the others do nothing.
- A late attempt still counts: until 17:59 for the morning email and until 23:59 for the evening one. It lists what is due at that moment. Between 00:00 and 06:59 nothing is sent.
- If no attempt arrives in time, that email is skipped. The next one covers every task that is still open and due.
- If nothing was due at the first attempt, a later attempt in the same slot sends a task added since.

For punctual emails, another scheduler can call the same route, for example a small separate Cloudflare Worker with a Cron Trigger (Pages has none). That is a new resource, so it needs the owner's approval; the app would not change.

### Activation

In this order. The owner runs or approves each production step.

1. Release the code. It changes `migrations/`, so its automatic run stops before upload: let that run finish, then dispatch `PCC Pages production deployment` on master once. Nothing changes in the app.
2. Confirm that the release is verified in production and that protected master, which runs the gate, lists 0020 and the four secret names. An older gate stops every release once the table or a secret exists.
3. Back up D1, then stage and apply only [0020_task_email_slot.sql](../../migrations/optional/0020_task_email_slot.sql) with the steps for [private records](#switching-on-private-records-notes-prompts-wellness) in a new folder. Expect only 0020 as pending, then 0020 in `d1_migrations` and the `pcc_task_email_slot` table. Run the release gate and expect `PCC_PRODUCTION_SCHEMA_COMPATIBLE`.
4. Create a Gmail account used only for this app, turn on 2-Step Verification, then create an app password (Google Account, Security, App passwords). Keep both in the password manager.
5. On the owner's machine, make a token of 64 lowercase hexadecimal characters: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
6. With `node $wrangler pages secret put <name> --project-name taiyou-home` (production only, never preview), enter each value at the prompt: `PCC_TASK_EMAIL_SENDER` (the new Gmail address), `PCC_TASK_EMAIL_APP_PASSWORD`, `PCC_TASK_EMAIL_RECIPIENT` (the owner's address) and `PCC_TASK_EMAIL_SCHEDULER_TOKEN`.
7. A Pages secret takes effect only with a new deployment. Let the next protected release publish it.
8. Save the same token as the repository Actions secret `PCC_TASK_EMAIL_SCHEDULER_TOKEN`.
9. Set the repository variable `PCC_TASK_EMAIL_ENABLED` to `true`. With a High priority task due today, run the workflow by hand between 07:00 and 23:59 IST, expect `PCC_TASK_EMAIL_OK` and check the inbox and its spam folder. `PCC_TASK_EMAIL_OK` alone does not prove a send: nothing due and an already sent slot give the same answer. This run uses up the current slot.

To stop, set the variable to anything else. To remove access as well, delete the app password in the Google account. To change the token, replace both secrets and redeploy. Keep the gate on a revision that lists 0020 while the table exists.

A failed run prints `PCC_TASK_EMAIL_HTTP_<status>`, and GitHub notifies the owner. The log is public, so it shows only the status: an `EMAIL_*` code would reveal that a High priority task was due. Running it again is always safe.

To see the code privately, call the route from PowerShell on the owner's machine and paste the token at the prompt. The token then stays off the command line and out of the shell history. This is a real attempt: it sends the email if one is due and not yet sent.

```powershell
'data = ""', ('header = "Authorization: Bearer ' + [Net.NetworkCredential]::new('', (Read-Host 'Token' -AsSecureString)).Password + '"') | curl.exe -q --config - --proto '=https' --max-time 45 --silent --show-error --include https://taiyou-home.pages.dev/api/v1/scheduler/task-digest
```

The codes below come with status 503.

| Status or code | Meaning |
| --- | --- |
| `000` | No answer from the site |
| `404`, no code | The route refused the call. Check that all four Pages secrets and `PCC_OWNER_PRIMARY_TASKS_POLICY` are set and valid, that the Pages and Actions tokens match, and that a deployment followed the last change. Valid but unusual addresses, such as one with an apostrophe, are also refused |
| `EMAIL_CONNECT` | No connection or greeting from Gmail |
| `EMAIL_AUTH` | Address or app password refused |
| `EMAIL_REJECTED` | Gmail refused the sender, recipient or message |
| `EMAIL_UNCONFIRMED` | Sent without a clear answer; not repeated |
| `DATA_UNAVAILABLE` | D1 could not be read or written, for example 0020 is missing, or a task is sealed and `PCC_PRIVATE_DATA_KEY` is missing, wrong or cannot open it |

Not verified until the first real run: outbound port 465 from this Pages project, and Gmail accepting the app password from Cloudflare addresses (Google may block the sign-in or raise a security alert). Cost: six short runs a day, free on standard runners for this public repository. GitHub can disable schedules after 60 days without repository activity.
