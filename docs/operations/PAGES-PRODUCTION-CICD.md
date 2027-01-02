# Automated Taiyou Home Pages production deployment

Protected master consumes the exact protected release's immutable Verify package and same-source CodeQL success. No rebuild, credentialed PR execution, duplicate package or automatic database writes. Live read-only D1 gate checks exact history, scratch schema, current ordinary authority, no open attempts, Gateway retention and production policies. Complete bounded provider history must prove no prior attempt. Unknown outcome stops. Rollback only to the exact confirmed same-schema predecessor.

## One-time setup

After protected release and independent review, use trusted current master and exact clean protected release checkout, existing locked Wrangler 4.173.1 and Node22.24.0, authorised owner gh login, owner-only encrypted local folder outside repositories and sync, existing private canonical owner config. Close workspace tabs, keep old Worker route and flags off, no competing operation. Existing free plan only. Use two distinct account-restricted tokens: Pages Edit and D1 Read. Exact target checks are not provider project-level credential scope. Do not use a broad owner bearer or D1 write in CI. Configure GitHub environment pcc-pages-production restricted to master only, no tags or routine approval; preserve branch protection. If required scope is unavailable, stop.

Private descriptor keys: accountId, databaseId, ownerConfigFile, sourceDir, controlSha, releaseSha, stage (9 for core P2), wranglerRoot, pagesTokenFile, d1ReadTokenFile, restrictedTokensConfirmed (true only after checking actual scope). Run from trusted control: `node scripts/pcc-production-initial-setup.mjs <private-descriptor-path>`. Verify protected refs/CI/artifact, exact target/prior deployment, backup and offline checks, missing migrations, initial authority and Gateway atomic onboarding, named encrypted production policies, read-only live schema. Install four environment secrets by stdin (PCC_PAGES_ACCOUNT_ID, PCC_PAGES_D1_ID, PCC_PAGES_DEPLOY_TOKEN, PCC_D1_READ_TOKEN); enable PCC_PAGES_DEPLOY_ENABLED last and dispatch once. No manual upload or routine local push. Initial catch-up only from exact known dashboard or exact immediate predecessor, attended dispatch only for schema changes; no cross-schema rollback. Existing activated or interrupted setup requires controlled recovery, never fresh reseed. Preserve backup and marker; no blind retry. Dispatch acknowledgement is not publication: require actual PCC_PAGES_PRODUCTION_VERIFIED/ALREADY_CURRENT and owner browser acceptance.

Subsequent verified code-only releases deploy automatically. Future DDL requires reviewed owner-local migration, live compatibility and attended fresh dispatch. AI is optional, not required for core; stage10 only after exact protected P3 migration and separately reviewed activation. Never transmit private data or use paid fallback. Stop on ambiguity or drift, disable publishing and reconcile.

The publisher uploads only when `releaseParent` is the live commit, and a release merge always has the current release tip as its first parent. So deploy each merged release before preparing the next one. If Verify fails on a merged release tip, re-run that Verify run before master changes any pinned file, because the push run and the publisher compare the release with current master. A tip that cannot pass Verify blocks later releases until a reviewed control change.

`PCC_DOMAIN_DENIED` can mean that a planner save broke off: the gate requires that no attempt is open, although the pages look normal. Once the release that [settles such saves](../modules/productivity.md) is live, make one ordinary planner save, then run the release again. Before rolling back past that release, check [these conditions](../modules/gateway.md#rolling-back-to-431542c).

Repository name: verification, deployment and the news schedule run only in a repository with one of the exact names in `repositories` (`scripts/pcc-pages-production.mjs`), which each workflow condition repeats. Another name is skipped or refused, so release a name here before renaming the repository, and rename only while no run is active. A skipped required check counts as passed.

Package bounds: `scripts/pcc-pages-package.mjs` accepts at most 96 site files, 8 MiB and a 16384-byte manifest; the download step accepts those plus the manifest (97 entries, 9 MiB). Raise them together. If deployment stops before upload for a control-only reason, merge the correction to master and dispatch `PCC Pages production deployment` on master once; re-running the failed run is refused. The Verify artifact is kept for one day.

`PCC_OWNER_PRESENTATION` is an optional, production-only encrypted secret that the release gate accepts at stages 9 and 10; never add or remove it during a release.

`PCC_WEATHER_LOCATION` is optional in the same way. Its exact JSON keys are `mode` (`weather-location-v1`), `label` (1 to 40 characters), `latitude` and `longitude` (numbers, at most three decimals; rounded to two before use). A missing or malformed value shows the public Bengaluru city-centre forecast. The Worker sends only those rounded coordinates to Open-Meteo, whose terms allow non-commercial use with a visible credit and whose server logs may contain coordinates. Never put the real value in source, tests, documentation or previews.

`PCC_GOOGLE_CALENDAR_ICS_URL` is optional in the same way. Its value is one Google Calendar "Secret address in iCal format": `https://calendar.google.com/calendar/ical/<calendar>/private-<key>/basic.ics`, exactly, with nothing added. Anyone who holds it can read the whole calendar, so never put it in source, tests, logs, documentation or chat. See [Google Calendar](#google-calendar-read-only) for the order of steps and the limits.

`PCC_PRIVATE_DATA_KEY` is optional in the same way: exactly 64 lowercase hexadecimal characters (32 random bytes). It encrypts private records before they reach D1. Missing or malformed, only those records are unavailable; sign-in and everything else keep working. Generate it on the owner's own machine and keep a copy in the owner's password manager: if it is lost or replaced, existing private records cannot be read again. Never put it in source, tests, logs, documentation or chat. Its limits are in [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server).

The four `PCC_BACKUP_*` secrets are optional in the same way. See [encrypted daily backup](ENCRYPTED-BACKUP.md).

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
- The feed always holds the whole calendar. An event whose written dates show that it cannot touch the listed days is passed over without being read further; repeating events, changed single dates and anything unusual are still read. A repeating event of which each occurrence lasts longer than about a year may be left out and counted as not shown.
- A feed over 8 MiB, or with more than 5,000 events that could touch the listed days, is refused as unavailable, and so is an incomplete file. An invented feed of 10,000 events (6.5 MiB) took at best about 55 ms on a busy desktop. The Worker's own time and its CPU limit were not measured, so a very large calendar may still show as unavailable.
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

## Switching on a second computer

**State on 1 January 2027:** the code is live (release `1500f1ad`, run [53158655872](https://github.com/AdityaSreevatsaK/Taiyou-Home/actions/runs/53158655872)) and 0017 is applied. Step 5 has not been tried on a real second computer.

[0017_remembered_browsers.sql](../../migrations/optional/0017_remembered_browsers.sql) adds one table, needs no new secret and does not change the release stage. It lets the owner give one trusted person's computer access to the whole app with a one-time link; see [a second trusted computer](../security/BOUNDARIES.md#a-second-trusted-computer). The owner runs or approves each step, in this order:

1. Release the code. It is safe before the table exists: Settings shows nothing new, `/join` sets nothing up, and the owner's sign-in never reads the table. The release changes `migrations/`, so its automatic run stops before upload: let that run finish, then dispatch `PCC Pages production deployment` on master once.
2. Confirm that the release is verified in production and that protected master, which runs the gate, lists 0017.
3. Back up D1, then stage and apply only this file with the steps for [private records](#switching-on-private-records-notes-prompts-wellness) in a new folder. Expect only 0017 as pending, then 0017 in `d1_migrations` and the `auth_remembered_browser` table.
4. Run the release gate and expect `PCC_PRODUCTION_SCHEMA_COMPATIBLE`.
5. Sign out, sign in again and open Settings: "Second computer" is there. No new deployment is needed. Make a link, open it in a private window, press "Set up this computer", then cancel the access in Settings and check that the private window can no longer save.

Once the table exists, a gate that does not list 0017 stops every release with a history error, so never revert that pin.

Rolling back the application code needs one step first: **cancel every computer in Settings**, before the older release goes live. Older code ignores the table, but it would keep honouring that computer's open sessions for up to eight hours, could not cancel them, and would count them towards the owner's five. If Settings cannot be used, raising the authority epoch ends every session and every remembered computer; the owner then signs in again. That changes production configuration and data and needs separate approval. Keep the table and its gate entry. Removing the table needs separate approval, and **every computer must be cancelled in Settings first**: without the table no computer can renew its access, but a session that is already open continues for up to eight hours and Settings can no longer cancel it.

Two operations need a step of their own while the table exists:

- **After Time Travel**, treat every remembered computer as live again: the older copy can hold access that was cancelled since, and secrets that were replaced since. Before anyone else uses the app, cancel every computer in Settings and make new links, or raise the authority epoch as above. The app's own [encrypted backup](ENCRYPTED-BACKUP.md) keeps the table but none of its rows, so after that kind of restore every second computer needs a new link.
- **Changing `PCC_AUTH_KEY_HEX`** ends every session but not the remembered computers, which then sign in again by themselves; only their names can no longer be read. If the key was changed because it may have leaked, also cancel every computer or raise the authority epoch.

If the release gate refuses because of an open attempt after a cancelled or expired session, make one ordinary planner save: that [settles it](../modules/productivity.md).

## Switching on outings

[0021_page_records.sql](../../migrations/optional/0021_page_records.sql) adds one table, `page_record`, and does not change the release stage. It uses the existing `PCC_PRIVATE_DATA_KEY`. Number 0014 belongs to a change that is not merged. The gate accepts gaps, and it accepts the optional files in any order. The owner runs or approves each step, in this order:

1. Release the code. It is safe before the table exists: Outings says "Not set up yet" and everything else works. The release changes `migrations/`, so its automatic run stops before upload: let that run finish, then dispatch `PCC Pages production deployment` on master once.
2. Confirm that the release is verified in production and that protected master, which runs the gate, lists 0021. An older gate stops every release once the table exists.
3. Back up D1, then stage and apply only this file with the steps for [private records](#switching-on-private-records-notes-prompts-wellness) in a new folder. Expect only 0021 as pending, then 0021 in `d1_migrations` and the `page_record` table.
4. Run the release gate and expect `PCC_PRODUCTION_SCHEMA_COMPATIBLE`.
5. Reload the Outings page. No new deployment is needed. Add a sample outing, edit it, delete it, undo in the green message, then delete it again.

Never revert the pin of 0021 while the table exists. Rolling back the application code is safe: older code does not know the table or the kind, so outings disappear from view, stay sealed and return with the newer code. Removing the table destroys them and needs separate approval.

A later small page can keep its records in the same table under a new kind, without a migration. It needs its own kind in `core/private-records.ts` and its own limits.

## Switching on Workouts

[0018_wellness_workouts.sql](../../migrations/optional/0018_wellness_workouts.sql) adds three tables and an index, and does not change the release stage. It needs the Wellness tables (0012) and uses the existing `PCC_PRIVATE_DATA_KEY`. The code stores up to 400 KB of JSON in a record (546,179 characters when sealed), so that the largest plan or workout that the rules allow fits. The record for "Ready for a bit more?" also holds the plan from before and may have 480 KB. The table allows 1,900,000 characters, because raising its limit later would mean rebuilding it; D1 allows 2,000,000 bytes in a row. The owner runs or approves each step, in this order:

1. Release the code. It is safe before the table exists: Workouts says that it is not set up yet, and the rest of Wellness is unaffected. The release changes `migrations/`, so its automatic run stops before upload: let that run finish, then dispatch `PCC Pages production deployment` on master once.
2. Confirm that the release is verified in production and that protected master, which runs the gate, lists 0018. An older gate stops every release once the table exists.
3. Back up D1, then stage and apply only this file with the steps for [private records](#switching-on-private-records-notes-prompts-wellness) in a new folder. Expect only 0018 as pending, then 0018 in `d1_migrations`, the `wellness_workout`, `wellness_workout_waiting` and `wellness_workout_waiting_picture` tables and the `wellness_workout_month` index.
4. Run the release gate and expect `PCC_PRODUCTION_SCHEMA_COMPATIBLE`.
5. Reload Wellness. No new deployment is needed. Workouts starts without exercises, unless [a plan was left](#leaving-a-plan-for-a-profile) first: under Plan, make or import some, then add a sample workout, reload, and delete it.
6. Before any real plan, import an **invented** one of about the same size on the Plan tab, reload, and see it there. A plan file may hold up to 120 KB, and a large one can need more CPU time than the 10 ms that the free Workers plan allows, which only production can show. If the import or the page then says unavailable, use a smaller file. An import stores everything or nothing. Delete the invented exercises afterwards; the invented plan stays until the next import, which asks before it takes its place.

Never revert the pin while the table exists. Rolling back the application code is safe: older code does not know the table or its kinds, so workouts disappear from view, stay sealed and return with the newer code. Removing the tables destroys the workouts and needs separate approval; drop them before `wellness_profile`, which they refer to.

### Leaving a plan for a profile

An operator can put a plan into the database so that it is there when the owner first opens Workouts, without importing anything. Only the Worker holds the key, so it cannot be sealed from outside: the file waits in `wellness_workout_waiting`, and Workouts takes it in.

**The waiting copy is not encrypted.** Anyone who can read the private database can read it until the owner opens Workouts, or the card on Wellness, for that profile. It is then stored sealed and the waiting row is deleted, in one transaction. D1's own history (Time Travel) still holds the old row for its retention time, 7 or 30 days depending on the Cloudflare plan, and so does every export made while it waited. The command below also uploads the SQL file to Cloudflare. The plan is part of the SQL text itself, so Cloudflare's own query records (D1 query insights and logs) may keep it for some time as well, and deleting the row does not remove it there.

**The encrypted alternative is to import the file on the Plan tab.** It goes to the Worker over the owner's session and is sealed before it is stored, so no readable copy reaches the database, its history or its query records. Prefer it whenever the owner can do it.

Each step that contacts Cloudflare needs the owner's approval. Do this after 0018 is applied and the release that knows it is live. First go through steps 2 to 5 with an **invented** plan of about the same size as the real one, in a profile without a plan, and leave the real one only if that plan appears. Then delete the invented exercises; the page asks before the real plan takes the place of the invented one. The Worker does more in one request here than in any other, so this is where the CPU limit would show. Keep the plan file and the SQL in the owner-only folder, never in a repository: the script refuses to write into any Git checkout. `$private`, `$wrangler` and `$config` are those of the [steps for private records](#switching-on-private-records-notes-prompts-wellness).

1. Find the ids. This query only reads and shows no name. `position` is the order of the names in the profile switch on Wellness, and the counts help to tell two profiles apart. Save it as `$private\ids.sql` without the comment and run `node $wrangler d1 execute DB --remote --config $config --command (Get-Content -Raw "$private\ids.sql")`:

```sql
-- waiting plan: whose
SELECT p.owner,p.id AS profile,p.slot AS position,
 (SELECT COUNT(*) FROM wellness_record r WHERE r.owner=p.owner AND r.profile=p.id AND r.kind='health-day') AS months_of_records,
 (SELECT COUNT(*) FROM wellness_workout w WHERE w.owner=p.owner AND w.profile=p.id AND w.kind='workout-plan') AS has_plan
FROM wellness_profile p ORDER BY p.owner,p.slot;
```

2. Write the SQL, in a checkout of the released code with its packages installed. The script checks the file with the app's own decoder, connects to nothing, prints counts and sizes only, and never replaces a file. A long plan becomes several statements, because D1 refuses one above 100 KB.

```powershell
npx tsc -p tsconfig.local.json
node scripts/pcc-waiting-plan.mjs "$private\plan.json" <owner id> <profile id> "$private\waiting-plan.sql"
```

3. Put it into the database, once. Do not repeat it when the result is unknown: do step 4 first.

```powershell
node $wrangler d1 execute DB --remote --config $config --file "$private\waiting-plan.sql"
```

4. Check that all of it arrived, in the same way as step 1. Expect one row with `complete` 1. Fewer bytes than expected means that a part is missing: the app then acts as if nothing waited, and running step 3 again puts it right.

```sql
-- waiting plan: arrived
SELECT owner,profile,bytes AS expected,length(CAST(file AS BLOB)) AS arrived,length(CAST(file AS BLOB))=bytes AS complete FROM wellness_workout_waiting;
```

5. Open Workouts for that profile and see the plan. The query of step 4 then gives no row. If the row is still there after Workouts was opened, the plan was not taken in and stays readable: after approval, delete it as described below, and import the file on the Plan tab instead. Delete `waiting-plan.sql`, `ids.sql` and, if it is no longer needed, the plan file.

When the profile already has a plan, nothing is replaced: the page says that another plan is waiting, and the owner uses it or keeps the one there, which removes the waiting one. A file that does not fit stays, and the page names the place only ("Workout 3, line 2"); correct it and repeat steps 2 to 4, which replace the waiting file. When the page says that the plan could not be stored just now, "Try again" sends it once more, and the server stores it only once. To take a waiting plan back, run `DELETE FROM wellness_workout_waiting;` after approval.

### Leaving spare exercises for a profile

"Ready for a bit more?" offers new exercises only from a list that the profile has. An operator leaves that list like a plan, in the same table and with the same steps 1 to 5 above, with this file in place of `plan.json`. The warning about the readable copy holds here too, and there is no import for it on the page. It needs no migration.

```json
{"spares":[{"exercise":{"name":"Sample"},"group":"strength","part":"legs","quieterOf":null}],
 "grows":[{"exercise":"Sample march","addS":10,"everyWeeks":2,"capS":90}]}
```

- `exercise` has exactly the fields of an exercise in a plan file; the example shows only its name. `group` is `strength`, `hold`, `cardio`, `balance` or `mobility`. `part` is `legs`, `hips`, `chest`, `back`, `shoulders`, `arms`, `core` or `whole`. `quieterOf` is null, or the name of the exercise with jumps that this one can stand in for.
- `grows` makes a warm-up line in seconds longer by itself, from the day the file is taken in. The exercise must be in the profile or in the same file.
- Both lists must be there, and one of them may be empty. The file may have 120 KB.

The script tells the kinds of files apart by itself and prints the numbers of `spares` and `grows`. Workouts takes the file in when it or the card on Wellness is opened, also when there is a plan, and the row is gone afterwards. Names that the profile has already are kept as they are and only tagged. A second file adds to the lists; for the same exercise its tags and numbers count, but a warm-up line keeps its first day. A file that does not fit stays, and the page names the place only ("spare 2, exercise"). One profile can have one waiting file: a plan, spare exercises, a workout for every day, new names and changes to exercises go one after the other. Pictures for spare exercises are left as below, before or after.

**Going back to a release without this.** The plan, exercises and workouts stay readable and can be changed there, and the extra record is left alone. A step that was used stays in the plan, without "Undo". A file that still waits is shown there as a plan that is wrong, so remove it before a rollback, after approval. If the plan is changed on the older release, "Go back" is no longer offered after the next update. A page that was open during the update may need one reload.

### Leaving a workout for every day

A workout that is done every day beside the planned one can be marked on the Plan tab. An operator can also add one, with its exercises, without touching the plan that is there: in the same table and with the same steps 1 to 5 above, with this file in place of `plan.json`. The warning about the readable copy holds here too, and there is no import for it on the page. It needs no migration.

```json
{"exercises":[{"name":"Sample reach","muscles":"","equipment":"","unit":"reps","side":"","load":"body",
  "target":{"sets":1,"low":30,"high":30,"loadG":null},"pace":null,"restS":null,
  "video":"","level":"easy","how":"","safety":"","progression":""}],
 "daily":{"workout":{"name":"Evening stretches","steady":true,"circuits":[],
   "lines":[{"exercise":"Sample reach","target":{"sets":1,"low":30,"high":30,"loadG":null},
     "section":"main","note":"","circuit":null}]},"minutes":15}}
```

- `exercises` and `workout` have exactly the fields that they have in a plan file. Every exercise that a line names must be in the file, and the workout needs at least one line. The file may have 120 KB.
- `minutes` is the usual length, from 1 to 1440, or null. "Done" saves it, and the calories are not counted for longer than it. Without it a rep counts as 4 seconds, which is far too much for many quick reps.
- `"steady":true` keeps a build-up by week away from this workout. Without it the build-up of the plan changes its sets too.

The script prints the numbers of `exercises`, `workouts` and `lines`. Workouts takes the file in when it or the card on Wellness is opened: all of it or nothing, and the row is gone afterwards. It keeps every workout, the week, the build-up and all exercises of the profile. An exercise of the same name is used as it is; when it is counted in another way than in the file, the file does not fit. A workout of the same name also stays as it is and only gets the mark, so the same file twice adds nothing. Only one workout has the mark: an earlier one loses it and stays in the plan. A file that does not fit stays, and the page names the place only ("workout 1, line 2"). Pictures for the new exercises are left as below, before or after. Adding the workout changes the plan, so "Undo" and "Go back" of a harder plan are no longer offered then. A whole new plan replaces this workout like every other; leave the file again after it.

**Going back to a release without this.** The older release does not read the mark and leaves it alone. The workout stays in the plan as an ordinary one that no day plans; it can be started with "Another workout", and what was saved stays readable. While that release runs, a day on which only this workout was done looks done there, and it counts for "Ready for a bit more?". A file that still waits is shown there as a plan that is wrong, so remove it before a rollback, after approval; nothing else has to be done. After the next update the mark works again. A page that was open during the update may need one reload.

### Leaving new names for workouts

A workout can be renamed on the Plan tab, one at a time. An operator can also rename several at once, without touching anything else in the plan: in the same table and with the same steps 1 to 5 above, with this file in place of `plan.json`. The warning about the readable copy holds here too, and there is no import for it on the page. It needs no migration.

```json
{"names":[{"from":"Sample day one","to":"Sample Strength"},
  {"from":"Sample day two","to":"Sample Strength"}]}
```

- One to 14 entries, with names of 1 to 80 characters. `from` is the name that the workout has now, whatever its capitals and spaces, and stands in the file once.
- Two workouts may get the same name. Lists then show the days of each beside it. A later file cannot tell them apart, so it can only rename them after one was renamed on the Plan tab. A workout for every day cannot be left under a name that two workouts have.
- A `to` cannot be the `from` of another entry, because the same file a second time would then rename again. To swap two names, use two files and a third name.

The script prints the number of `names`. Workouts takes the file in when it or the card on Wellness is opened, when there is a plan: all of it or nothing, and the row is gone afterwards. Without a plan the file waits, and the page says nothing about it. Every workout keeps its exercises, its days and the mark for every day, the build-up stays, and "Undo" and "Go back" of a harder plan are still offered and keep the new names. A workout that has its new name already counts as done, so the same file twice changes nothing. A name that no workout has, or that two have, makes the file wrong: it stays, and the page names the place only ("Name 2"). Saved workouts are not stored again. The page shows them, and past days of the plan, under the present name for as long as the workout is in the plan, and under the one they were stored with after it is deleted; an exercise that was logged keeps its own name.

**Going back to a release without this.** The plan is an ordinary one there and keeps the new names. Saved workouts and past days show the names they were stored with again. A file that still waits is shown there as a plan that is wrong, so remove it before a rollback, after approval; nothing else has to be done. A page that was open during the update may need one reload.

### Leaving changes to exercises

An operator can give exercises a new name, put another exercise in the place of one in every workout of the plan, add, remove and recount the lines of an exercise in the workouts of the week, or set the time of an exercise in circuits and the steps of a climb, without replacing the plan: in the same table and with the same steps 1 to 5 above, with this file in place of `plan.json`. The warning about the readable copy holds here too, and there is no import for it on the page. It needs no migration.

```json
{"changes":[
  {"rename":"Sample pull","to":"Sample row"},
  {"replace":"Sample lift","with":{"name":"Sample reach","muscles":"","equipment":"","unit":"seconds","side":"","load":"body",
    "target":{"sets":1,"low":30,"high":30,"loadG":null},"pace":null,"restS":null,
    "video":"","level":"easy","how":"","safety":"","progression":""}},
  {"add":"Sample hop","section":"main","target":{"sets":2,"low":8,"high":10},"unless":"Sample skip"},
  {"remove":"Sample tug","section":"warm-up","beside":"main"},
  {"setsOf":"Sample tug","section":"main","sets":2},
  {"secondsOf":"Sample march","section":"extra","seconds":60},
  {"stepsOf":"Sample stairs","section":"stairs","steps":20}]}
```

- One to 20 changes. `rename` and `replace` are the name that one exercise in the list of the profile has now, whatever its capitals and spaces. `with` has exactly the fields of an exercise in a plan file.
- No name of a `rename` or `replace` may stand in the file twice, so that the same file a second time changes nothing. A `rename` may only repeat its own name to change its capitals or spaces. To swap two names, use two files and a third name.
- `rename` keeps the exercise with its pictures and everything else, and gives the lines of the plan the new name too. The new name must not belong to another exercise.
- `replace` adds the new exercise and points every line of the old one to it. The line keeps its workout, place, section, circuit, sets and note. Its reps, seconds or climbs, weight, pace and rest come from the new exercise; in a circuit it lasts as long as the circuit says. When the profile already has an exercise of the new name, that one is used as it is, and what the file says of it does not count. The old exercise stays in the list.
- `add`, `remove` and `setsOf` name an exercise that is in the list, and change only the workouts that a day of the week plans: not the workout for every day, nor one that no day has. `section` and `beside` are `neck`, `warm-up`, `main`, `stairs`, `extra` or `stretch`. An exercise may have one of each, `setsOf` one for each section, and then no `rename` or `replace` in the same file. They count in the order add, remove, sets, whatever their order in the file.
- `add` gives each workout that has no line of this exercise one at the end of that section, behind a circuit that stands there. It is done like the first line of the exercise outside a circuit in the week, with the same weight, side, pace and rest, or as the exercise itself says when there is none. Only the sets and the amount come from `target`. A workout may have 24 lines; when one has no room, the file is wrong at that `add`.
- `unless` may be left out of an `add`. It names one other exercise in the list, and a workout that has a line of that one, in any section or circuit, gets no new line. The same file may not add, rename or replace that other exercise; it may remove or recount its lines, because `remove` always leaves one in the workout.
- `remove` takes the lines of the exercise out of `section` where the same workout has it in `beside` too. `setsOf` gives its lines in `section` that number of sets; a stage of the build-up with sets of its own still counts for the main part. Both leave the lines of a circuit alone, and a workout that has no such line stays as it is.
- `secondsOf` gives the lines of the exercise that stand in a circuit in that section a time of their own, 5 to 600 seconds; the other lines of the circuit keep the common time. `stepsOf` gives its lines there the steps in one climb, 1 to 500; the exercise must be counted in climbs. An exercise may have one of each for each section, and then no `rename` or `replace` in the same file. Both change every workout of the plan, also the one for every day, and count last, so also for lines that the file adds. A workout without such a line stays as it is.

The script prints the numbers of `renamed`, `replaced`, `added`, `removed`, `sets`, `seconds` and `steps`. Workouts takes the file in when it or the card on Wellness is opened, when there is a plan: all of it or nothing, and the row is gone afterwards. Without a plan the file waits, and the page says nothing about it. The week, the build-up and the mark for every day stay, and "Undo" and "Go back" of a harder plan are still offered and keep the changes. A replaced exercise that was tagged as a spare one goes to the exercises that are not offered, which the Plan tab lists. A warm-up line that gets longer goes on doing so with the new exercise, from its own time and from the day the file is taken in. Workouts that were logged, or are open, keep the exercise and the name they were started with; the history of an exercise goes by the exercise, so a new one starts without any. A name that is not in the list, or is there twice, makes the file wrong: it stays, and the page names the place only ("Change 2"). A new name that is there already, without the old one, counts as done.

Pictures wait under a name. Let those for the old name be taken in before it changes, and leave those for a new exercise before or after, as below.

**Going back to a release without this.** The plan and the exercises are ordinary ones there and keep the changes. A file that still waits is shown there as a plan that is wrong, and a release that knows only `rename` and `replace` shows a file with `add`, `remove` or `setsOf` as changes that cannot be used, as `aca1ea6f` does with `secondsOf` or `stepsOf`; neither takes anything in. So it must be removed before a rollback, after approval; nothing else has to be done. A page that was open during the update may need one reload. A page that was opened before the release with own times and steps cannot read a plan or a workout that has them, and needs a reload too.

After going back to `aca1ea6f`, every exercise of a circuit lasts the common time and climbs have no steps, in the plan and in logged workouts. Nothing else changes, and saving there works. The numbers stay sealed in their own records (`workout-amounts`) and are there again with the newer release, except for a line, a set or a workout that was removed meanwhile. A workout deleted there leaves its small record behind, which nothing uses. The same holds for the finish time of a workout (`workout-times`), which `aca1ea6f` and `77ea72a6` do not show. A workout that is opened again and finished there keeps the time of its first finish.

### Leaving pictures for a profile

Each exercise can have one or two pictures. They are private and never belong in a repository, a release or a public address. The page has no import for them: an operator leaves them by the name of the exercise, and Workouts stores them sealed after the plan, two exercises at a time, when it is opened. A cut-off loses nothing, because the next opening goes on with what is left.

**The waiting copies are not encrypted**, with the names of their exercises, exactly as described above for a plan: also in Time Travel, in exports made meanwhile and possibly in Cloudflare's query records. Each step that contacts Cloudflare needs the owner's approval.

1. In a private folder outside every Git checkout, make `pictures.json` with the WebP files beside it. Here with invented names:

```json
{"pictures":[{"exercise":"Sample squat","frames":[
 {"file":"sample-squat-1.webp","alt":"Start: standing tall, feet apart"},
 {"file":"sample-squat-2.webp","alt":"End: hips low, back straight"}]}]}
```

Limits: 120 exercises, 2 frames each, 60 KB a frame, 110 KB an exercise, 1,600 wide and high. WebP only, still or moving, without metadata and **without a colour profile**, because both can hold a name or a place. `cwebp` leaves both out by itself. In a picture editor, convert the picture to sRGB first and then save it without its profile, or the colours can change. Capitals and repeated spaces in a name do not matter.

2. Write the SQL. The script reads the size of each picture, checks everything with the app's own decoder, connects to nothing, prints counts and sizes only, and makes a new folder with `01.sql`, `02.sql` and so on, each about 1 MB at most. When something is wrong it names the place ("exercise 3, frame 2"), never the name.

```powershell
npx tsc -p tsconfig.local.json
node scripts/pcc-waiting-plan.mjs --pictures "$private\pictures.json" <owner id> <profile id> "$private\pictures-sql"
```

3. Put in one file after the other, as in step 3 for a plan. First try one or two **invented** pictures of the largest size. A file whose result is unknown can be run again: the same pictures then take the place of the ones that wait.

```powershell
node $wrangler d1 execute DB --remote --config $config --file "$private\pictures-sql\01.sql"
```

4. Open Workouts for that profile and leave it open for a minute, then look what is left:

```sql
-- waiting pictures: left
SELECT profile,COUNT(*) AS waiting,SUM(ready=0) AS incomplete FROM wellness_workout_waiting_picture GROUP BY profile;
```

No row means that all are stored. `incomplete` means that a file arrived in part: run it again. What still waits after a second opening has a name that no exercise of the profile has, or that two have, or more than 120 exercises would have pictures. Correct `pictures.json`, or after approval remove the readable copies with `DELETE FROM wellness_workout_waiting_picture;`. Then delete the SQL folder.

To add or replace pictures later, do the same with a file that holds only those exercises. The others keep theirs. Renaming an exercise keeps its pictures, and deleting it removes them. An exercise that is deleted and imported again is a new one, so leave its pictures again. **Keep `pictures.json` and the pictures on the owner's PC.** The [nightly backup](ENCRYPTED-BACKUP.md#how-it-works) leaves pictures out, so after a restore from it these files and this script are the only way back.

The sealed text is 1.78 times as long as the picture. For example, 20 exercises with one picture of 50 KB each would add about 1.8 MB to the database, and twice that with two such frames each.

## Planner encryption and task email: one activation order

**State on 2 January 2027:** all seven steps are done, so both are on. The email has been on since 1 January. On 2 January the saved key was proven, the count of step 3 was 0, 0019 was applied after a backup, and the earlier items were converted with `"done":true` and 0 problems. Only the schema check with the owner's own keys (`PCC_PRODUCTION_SCHEMA_COMPATIBLE`) is still to be run.

Both are off after the first release, and **each can be activated without the other**: only encryption is steps 1 to 4, only the email is steps 1 and 5 to 7. The linked sections hold the exact commands. Every approval is for that step alone.

| Step | What happens | Needs the owner's approval |
| --- | --- | --- |
| 1 | Release the code once for both. Confirm in production that nothing changed, and that protected master, which runs the gate, lists 0019, 0020 and the four email secret names | The merge and the manual deployment run |
| 2 | Confirm that 0011, the optional table for notes, is live. If not, back up D1 and apply it first ([private records](#switching-on-private-records-notes-prompts-wellness)). Keep at least one note, then [prove the saved key](#proving-the-saved-key) offline. If the ids differ, stop here; the email can still go ahead while nothing is sealed | Any remote read to check for 0011; if it is missing, the remote backup and applying it. Only the owner enters the key |
| 3 | Back up D1, apply only 0019 and run the gate ([steps 4 to 6](#encrypting-planner-text)), then the dry run and a sample task. Without 0011 and a note, new saves would be sealed, but the dry run would say `"keyProven":false` and the conversion would answer 409 | The count of step 4, the remote backup and applying 0019 |
| 4 | Convert the earlier items until `"done":true` ([step 7](#encrypting-planner-text)), then decide how long to keep the plain-text backup | The conversion |
| 5 | Back up D1 again, apply only 0020 in a new folder and run the gate ([step 3](#activation)) | The remote backup and applying 0020 |
| 6 | Choose the Gmail account and create its app password, enter the four Pages secrets, let the next protected release publish them, and save the Actions secret ([steps 4 to 8](#activation)) | The account, the secrets and that release |
| 7 | Set `PCC_TASK_EMAIL_ENABLED`, run the workflow once and check the inbox ([step 9](#activation)) | The variable and the first real email |

Encryption comes first so that the first real email already proves that sealed tasks can be read, but the order can be reversed. The email itself is always plain text. Once tasks are sealed, it needs the same `PCC_PRIVATE_DATA_KEY`. It opens only the tasks and goals it lists, and sends nothing if the key is missing or wrong while any open one that is overdue or due within seven days is sealed.

## Encrypting planner text

**On since 2 January 2027.** The steps stay here for a restored or new database. Before any older release goes live, read [going back](#going-back-to-a-release-without-this-code).

[0019_task_sealing.sql](../../migrations/optional/0019_task_sealing.sql) adds one empty table that acts as a switch. While it exists, every saved task or goal keeps its title, category, milestones and repeat pattern only as ciphertext, sealed with the existing `PCC_PRIVATE_DATA_KEY`. Items saved earlier stay readable until they are next changed or converted. The release stage does not change. The owner runs or approves each step, in this order:

1. Switch on [private records](#switching-on-private-records-notes-prompts-wellness) first and keep at least one note. The conversion below refuses to start unless the key opens a note.
2. Release the code. Without the table nothing changes. The release changes `migrations/`, so its automatic run stops before upload: let that run finish, then dispatch `PCC Pages production deployment` on master once. Confirm that it is verified in production and that protected master, which runs the gate, lists 0019.
3. [Prove the saved key](#proving-the-saved-key). After the conversion everything depends on it, and Cloudflare never shows it again. If the ids differ, stop here.
4. With approval for this one remote read, count the earlier saves whose record in `tx_attempt` is missing: `SELECT COUNT(*) FROM tx_receipt r WHERE json_extract(r.source_key,'$[1]') IN('task','goal') AND NOT EXISTS(SELECT 1 FROM tx_attempt t WHERE t.receipt_key=r.record_key)`. Expect 0. Such a save keeps its old fingerprint, and the `digests` part below then never reaches `"done":true`, so with any other number ask the owner before going on. Then back up D1, and stage and apply only this file with the steps for private records in a new folder. Expect only 0019 as pending, then 0019 in `d1_migrations` and the `task_sealing` table. Run the release gate and expect `PCC_PRODUCTION_SCHEMA_COMPATIBLE`. Keep this backup, which holds the plain text, in the encrypted folder until step 7 is done and the saved key matches.
5. Before any other change in the planner, sign in on the owner's own computer (a [second computer](#switching-on-a-second-computer) gets status 403 here) and run the command below in the browser's developer console, exactly as it stands. It writes nothing. Expect `"switch":"on"`, `"keyProven":true`, the `keyId` from step 3, and 0 `problems` in every part. `"keyProven":false` means that there is no note, or that the note it tried does not open with this key. Status 503 means a missing key, an item sealed with another key, or an expired session. Correct either first, because until then no task can be saved, or new text is sealed with a key that does not fit the notes.
6. Add a sample task, edit it, reload and delete it. Do this before step 7 also if `write-status` already says `"writable":true`: saving settles an earlier save that broke off, and the conversion is refused while one is open.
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

It converts 15 items, then the fingerprints of 40 earlier saves, in each request. Every request is one transaction that changes all of its rows or none, is refused while a save is unsettled, and replaces an item only if it is exactly as it was read, so no edit is lost. Stopping is safe: both forms work together, and running it again goes on with what is left. Status 409 means that there is no note to prove the key. Status 503 can mean that a save which broke off is still open: add and delete a sample task, which settles it, then run the command again. It can also mean that the note it tried does not open: nothing is ever converted with such a key.

`problemItems` names what was left as it was, by kind and id:

- In `items`, an item that could not be converted exactly.
- In `digests`, an earlier save whose receipt is missing, or a receipt whose save is missing. It keeps its old fingerprint, because the two can only be replaced together. An add without its receipt has no id.
- Also in `digests`, a save that was closed for good without changing anything (`state` is `no_effect` in `tx_attempt`). It never has a receipt, so it is expected here and may stay, although `"done":true` is then never reached. No route of the live app writes such a row. It keeps the fingerprint of what was typed.
- In `check`, a sealed item that cannot be opened. The planner's list then answers 503, and so do the homepage priorities when they would show it. Do not delete it. Keep the newer release live and decide with the owner whether to restore that row from the backup. If the command stops with 503 before it gets that far, open `/api/v1/productivity/sealing?part=check` in the signed-in browser: it also names items sealed with another key.

Opening a sealed item takes the Worker about 0.04 ms. The homepage and reminders therefore open only the items they show and the open goals due within the week or overdue; the rest are checked and counted by their readable fields. The homepage shows every item that is overdue or due within a week, so 100 of those cost about 4 ms on each visit. The planner's own list opens one page of 25.

A saved change used to keep a SHA-256 fingerprint of what was typed, which would let someone who holds the database test guesses at a title. With the switch on, a mark that depends on the key is stored instead, and the `digests` part replaces the earlier ones.

What stays readable: due date, priority, status, ids, revisions, times, and how long the text roughly is. Backups and D1 Time Travel from before the conversion still hold the plain text until they are deleted or expire. The [encrypted daily backup](ENCRYPTED-BACKUP.md) keeps such copies for up to six months, locked with the recovery key.

### Proving the saved key

This compares a short id of the key in use with the id of the saved copy. The id is a keyed mark, so it does not reveal the key. The key itself never goes on a command line, into a file or over the network.

1. In the owner's signed-in browser, not on a second computer, open `/api/v1/productivity/sealing?part=items` and note `keyId`. This works before 0019 is applied. Require `"keyProven":true` as well: `false` means that this key opened no note.
2. On the owner's machine, open PowerShell in the clean control checkout of protected master and run `node scripts/pcc-private-key-id.mjs` with nothing after it. Use the Node version in `package.json`; it may print warnings first.
3. At the prompt, paste the copy from the password manager and press Enter. Nothing appears while it is entered. The script calculates offline with the app's own code, stores nothing and prints only the id. Windows clipboard history can keep a pasted key and sync it to other devices, so switch both off first, or type the key.
4. Compare all 32 characters. **If they are equal**, the saved copy is the key in use. **If they differ, stop:** do not apply 0019 or convert anything. Look for the right copy in the password manager and try again. Without it, notes and bills already depend on a key that nobody holds, so tell the owner before anything else changes.

Once something is sealed, `keyId` is also the `sealedBy` value of every sealed row; if one differs, the address answers 503. To see that in D1 itself, with approval for the remote read, run `SELECT DISTINCT json_extract(payload,'$.sealedBy') FROM tx_source WHERE kind IN('task','goal')`. Null stands for plain items.

### Going back to a release without this code

Older code cannot read a sealed item. It answers 503 for any list that holds one, for the homepage priorities and for reminders, and refuses to change or delete it, so it neither shows ciphertext as a title nor overwrites it. It still saves new items, as plain text. Nothing is lost, and the newer release shows everything again. One sealed item left over is enough to make the older release refuse the whole list, so open all of them first, while the newer release is still live:

1. Open `/api/v1/productivity/write-status` in the signed-in browser and require `"writable":true`. If it stays `false`, the key does not fit or an earlier save cannot be settled, and then nothing can be opened again: **the newer release must stay live.** `true` does not prove that no save is open, because an ordinary save settles one that broke off by itself.
2. With approval, run `DELETE FROM d1_migrations WHERE name='0019_task_sealing.sql'` and `DROP TABLE task_sealing` together. From then on new items are plain, and an item that is still sealed stays sealed when it is edited.
3. Run the same console command with `true`. It now opens the items again. Require `"switch":"off"` and `"done":true`, with `"ready":0` **and** `"problems":0` in `items` and in `check`. If it stops with status 503, a save that broke off may still be open: add and delete a sample task, which settles it, then run the command again. If anything is left, do not roll back.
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

[pcc-public-news-schedule.yml](../../.github/workflows/pcc-public-news-schedule.yml) calls `POST /api/v1/scheduler/news` at minute 17 of every fourth hour (UTC). Without the flag the job is skipped, and without the token or the table the route answers 404. Signed-in refreshes keep the six-hour table until both exist; from then on they share the four-hour table with the schedule, so a feed is never fetched twice for one period. A claimed feed that fails waits for its next period, unless the owner presses a refresh button: a press may claim any feed again five minutes after its last attempt, on either table, and the next period then starts from that press. Because GitHub starts scheduled runs late by varying amounts, the scheduled run may claim a feed up to 30 minutes early.

Activate in this order. Each production step needs the owner's approval.

1. Release the code. Nothing changes.
2. Confirm that release is on protected master and verified in production. Its gate pins [0013_news_schedule_cache.sql](../../migrations/optional/0013_news_schedule_cache.sql) as optional, at the same release stage (9). An older gate stops every release once the table exists.
3. Back up D1, then apply only that file, using the steps for [private records](#switching-on-private-records-notes-prompts-wellness) with a new folder: check the pins, copy only `0013_news_schedule_cache.sql` into its `migrations`, export and check the backup, expect only 0013 as pending, apply, then expect 0013 in `d1_migrations` and the `pcc_public_news_cache_4h` table. Run the release gate as in step 5 there.
4. Generate a token of 64 lowercase hexadecimal characters (32 random bytes) on the owner's machine. Save it as the Pages production secret `PCC_NEWS_SCHEDULER_TOKEN` and deploy, so that it takes effect. `PCC_PUBLIC_NEWS_POLICY` must be valid; it expires after at most 90 days, and the schedule and the news stop with it; the festival dates stay. Renew it before that date: headlines saved under the earlier policy are then still shown, each until that policy's own date and for at most a day after it was fetched.
5. Save the same token as the repository Actions secret `PCC_NEWS_SCHEDULER_TOKEN`.
6. Set the repository variable `PCC_NEWS_SCHEDULE_ENABLED` to `true`, run the workflow once by hand and expect `PCC_NEWS_SCHEDULE claimed=... published=...`, then check the News page.

To stop, set the variable to anything else. Removing the Pages secret and redeploying returns reads to the six-hour table; leave the new table in place. To change the token, replace both secrets and redeploy.

Cost: six runs a day, about 186 a month, each billed as one minute if billing applied. Standard runners are free for this public repository, and skipped runs use nothing. GitHub can disable schedules in a public repository after 60 days without repository activity. A run fails when every due feed fails, so that GitHub notifies the owner.

## Task email

On since 1 January 2027: 0020 is applied, and the first real email arrived that evening.

[pcc-task-email-schedule.yml](../../.github/workflows/pcc-task-email-schedule.yml) calls `POST /api/v1/scheduler/task-digest` from 07:00 and from 18:00 IST. The email lists the tasks and goals of the homepage's "What’s due?" card: open, of every priority, in the groups Overdue, Today, Tomorrow and Next 7 days by the day in India, soonest first. It names at most 50 and adds "And N more." for the rest. It is sent whenever at least one task or goal is in these groups, also when that is only something due later in the next seven days. When there is none, nothing is sent.

A call for an email that is already claimed ends at once. Otherwise, before it lists them, the call checks yesterday's steps and may add one to-do for them; see [the steps to-do](../modules/productivity.md#steps-to-do). If that check fails, the email is sent without it. Nothing about it is logged or returned, so the public run log cannot show it. The reply does not change either.

The email holds the same list as HTML and as plain text ([digest-message.ts](../../apps/api/src/modules/notifications/digest-message.ts)). The day's date is at the top, and each group has a heading. Each item starts with when it is due: the day and, if it has one, the time on the 12-hour clock. Then come the title and, where they apply, how many days it is overdue, High priority and Goal. In the HTML the due time stands to the left of the title, or above it on a phone. Times are in India time. The HTML loads nothing from elsewhere, has no links of its own, and stays below the 102 KB where Gmail cuts an email.

**What leaves the app:** the titles and due dates of all listed tasks and goals, whether each is a goal and whether it has High priority, from the sending Gmail account through Google's mail servers to the address in `PCC_TASK_EMAIL_RECIPIENT`. Google can read them, and they stay in both mailboxes until deleted there. This is up to a week of the planner in each email. Encryption of tasks and goals in D1 does not cover the email. Categories, milestones, notes and all other records are never included, and the subject is always "What's due".

The request cannot choose the recipient, the sender or the content. The Worker speaks SMTP over TLS to `smtp.gmail.com:465` with a Google app password, through Workers TCP sockets and without a new dependency.

The route answers 404 until all four Pages secrets below and `PCC_OWNER_PRIMARY_TASKS_POLICY` are valid. Without the table it sends nothing. Each slot is claimed in `pcc_task_email_slot` before sending, so a repeated or simultaneous call sends nothing. A send that certainly failed releases the claim, so the next attempt can send, unless the database also fails: then the slot stays claimed, nothing is sent twice, and the next slot covers what is still due. The same happens if the database stores a claim but its reply is lost: that attempt fails without sending, the spare attempts answer 204, and that slot's email is not sent. A send with an unknown outcome keeps the claim: an email can be missed, but is not sent twice.

### Timing

GitHub's schedule is not punctual enough for exactly 07:00 and 18:00. It can start late and drop runs. In this repository, between 23 and 26 December 2026, the four-hour news schedule started 9 of 16 runs, and 7 of those 9 were about two to four hours late. Expect the email up to about four hours late, and sometimes not at all.

- The workflow tries three times for each slot, at 07:02, 07:47 and 09:17 and at 18:02, 18:47 and 20:17 IST. The first attempt that arrives sends; the others do nothing.
- A late attempt still counts: until 17:59 for the morning email and until 23:59 for the evening one. It lists what is due at that moment. Between 00:00 and 06:59 nothing is sent.
- If no attempt arrives in time, that email is skipped. The next one covers everything that is still open and due.
- If there was nothing to list at the first attempt, a later attempt in the same slot sends a task added since.
- GitHub can disable schedules in a public repository after 60 days without repository activity. The emails then stop without any sign: there is no failed run, and the app shows no warning. If none arrives for a few days, look at the workflow on the Actions page and enable it again.

For punctual emails, a small separate Cloudflare Worker can call the same route at 07:02 and 18:02 IST, with a spare attempt 15 minutes later (Pages has no cron). The owner sets it up once with the [email timer guide](EMAIL-TIMER.md). This workflow then stays on as the spare, and the app does not change.

### Activation

In this order. The owner runs or approves each production step. Steps 4 to 6 and 8 can also be done between merging the code to protected master and releasing it, because the gate runs from master. That release then publishes the secrets too, and step 7 needs no further one. Without the table the route sends nothing, and step 3 always waits for step 2.

1. Release the code. It changes `migrations/`, so its automatic run stops before upload: let that run finish, then dispatch `PCC Pages production deployment` on master once. Nothing changes in the app.
2. Confirm that the release is verified in production and that protected master, which runs the gate, lists 0020 and the four secret names. An older gate stops every release once the table or a secret exists.
3. Back up D1, then stage and apply only [0020_task_email_slot.sql](../../migrations/optional/0020_task_email_slot.sql) with the steps for [private records](#switching-on-private-records-notes-prompts-wellness) in a new folder. Expect only 0020 as pending, then 0020 in `d1_migrations` and the `pcc_task_email_slot` table. Run the release gate and expect `PCC_PRODUCTION_SCHEMA_COMPATIBLE`.
4. Choose the Gmail account that sends, with 2-Step Verification on, and create an app password for it (Google Account, Security, App passwords). Keep both in the password manager.
5. On the owner's machine, make a token of 64 lowercase hexadecimal characters: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
6. With `node $wrangler pages secret put <name> --project-name taiyou-home` (production only, never preview), enter each value at the prompt: `PCC_TASK_EMAIL_SENDER` (that Gmail address), `PCC_TASK_EMAIL_APP_PASSWORD`, `PCC_TASK_EMAIL_RECIPIENT` (the owner's address) and `PCC_TASK_EMAIL_SCHEDULER_TOKEN`.
7. A Pages secret takes effect only with a new deployment. Let the next protected release publish it.
8. Save the same token as the repository Actions secret `PCC_TASK_EMAIL_SCHEDULER_TOKEN`.
9. Set the repository variable `PCC_TASK_EMAIL_ENABLED` to `true`. With an open task or goal that is overdue or due within seven days, run the workflow by hand between 07:00 and 23:59 IST, expect `PCC_TASK_EMAIL_OK` and check the inbox and its spam folder. `PCC_TASK_EMAIL_OK` alone does not prove a send: nothing to list and an already sent slot give the same answer. This run uses up the current slot.

To stop, set the variable to anything else, and [switch off the email timer](EMAIL-TIMER.md#switch-it-off) if it is set up. To remove access as well, delete the app password in the Google account. To change the token, follow the order in the [email timer guide](EMAIL-TIMER.md#part-1-get-the-token), which also covers the Worker's copy. Keep the gate on a revision that lists 0020 while the table exists.

A failed run prints `PCC_TASK_EMAIL_HTTP_<status>`, and GitHub notifies the owner. The log is public, so it shows only the status: an `EMAIL_*` code would reveal that something was due. Running it again is always safe.

The public log also shows how long each step took. A call that sends an email takes seconds longer than one that has nothing to send, so a reader can tell in which slots an email was sent. It never shows a title, a number of items or an address. This is accepted, and the workflow adds no wait to hide it.

To see the code privately, call the route from PowerShell on the owner's machine and paste the token at the prompt. The token then stays off the command line and out of the shell history. This is a real attempt: it sends the email if one is due and not yet sent.

```powershell
'data = ""', ('header = "Authorization: Bearer ' + [Net.NetworkCredential]::new('', (Read-Host 'Token' -AsSecureString)).Password + '"') | curl.exe -q --config - --proto '=https' --max-time 45 --silent --show-error --include https://taiyou-home.pages.dev/api/v1/scheduler/task-digest
```

The codes below come with status 503.

| Status or code | Meaning |
| --- | --- |
| `000` | No answer from the site |
| `404`, no code | The route refused the call. Check that all four Pages secrets and `PCC_OWNER_PRIMARY_TASKS_POLICY` are set and valid, that the Pages and Actions tokens (and the email timer's) match, and that a deployment followed the last change. Valid but unusual addresses, such as one with an apostrophe, are also refused |
| `EMAIL_CONNECT` | No connection or greeting from Gmail |
| `EMAIL_AUTH` | Address or app password refused |
| `EMAIL_REJECTED` | Gmail refused the sender, recipient or message |
| `EMAIL_UNCONFIRMED` | Sent without a clear answer; not repeated |
| `DATA_UNAVAILABLE` | D1 could not be read or written, for example 0020 is missing, or a task is sealed and `PCC_PRIVATE_DATA_KEY` is missing, wrong or cannot open it |

The first real email, on 1 January 2027, proved outbound port 465 from this Pages project and that Gmail accepts the app password from Cloudflare addresses. Google may still block a later sign-in or raise a security alert. Cost: six short runs a day, free on standard runners for this public repository. GitHub can disable schedules after 60 days without repository activity.
