# From a backup back to a working app

This guide takes you from an encrypted backup file to readable records or a working app. [The backup guide](ENCRYPTED-BACKUP.md) explains how backups are made. The steps were rehearsed on one PC with invented data. [What was proven](#rehearsal-27-december-2026) and what was not is at the end.

## Which part do you need?

Do [Get ready](#get-ready) first, then only the part for your case.

| What happened | Go to | What you get back |
| --- | --- | --- |
| You only want to read your records | [Read everything on your PC](#read-everything-on-your-pc) | All of it, in one file |
| The database is damaged or lost. The Cloudflare account and its settings are still there | [Case A](#case-a-only-the-database-is-lost) | The whole app, as it was at the backup. If it went wrong in the last 7 days, A1 needs no backup file |
| Everything on Cloudflare is gone | [Case B](#case-b-everything-on-cloudflare-is-gone) | The whole app, after setting Cloudflare up again |
| `PCC_PRIVATE_DATA_KEY` is lost | [Case C](#case-c-the-private-data-key-is-lost) | Links, tasks and goals only. With planner encryption on, tasks and goals without their text |

## What to keep safe

Keep each of these in two places that are not Cloudflare, GitHub or Hugging Face.

1. **The recovery key.** Without it no backup opens.
2. **`PCC_PRIVATE_DATA_KEY`.** Without it Notes, Prompts, task notes, Bills, Outings, Expenses, Learning corner, Wellness and Workouts stay locked for good, and so does the text of tasks and goals once [planner encryption](PAGES-PRODUCTION-CICD.md#encrypting-planner-text-not-activated) is on. Cloudflare never shows a saved secret again, so check your own copy now.
3. **A downloaded backup file**, at least one a month.
4. **A copy of this code** (on GitHub: Code, Download ZIP). The scripts below are in it.
5. **Your Hugging Face account.** The app knows you by it. If it is gone, you can still read everything on your PC, but you cannot sign in to a restored app.

The other settings can be made again. It saves work to also keep the Google Calendar address, the weather area and the greeting name.

**A quick test of both saved keys:** [open a backup](#2-open-the-backup) with the recovery key pasted from your saved copy, then [read it](#read-everything-on-your-pc). `not_opened=0` proves that both saved copies are right. Do this every few months.

## Get ready

### 1. The tools

You need Node 22.24 or newer and Git. Open PowerShell and paste this. **Paste it again in every new window**, and also the line with `$day` from step 2 once you have used it:

```powershell
Set-PSReadLineOption -HistorySaveStyle SaveNothing
$private = "$HOME\pcc-private"
$code = "$private\code"
$wrangler = "$code\node_modules\wrangler\bin\wrangler.js"
$config = "$private\wrangler.json"
$stop = 'STOP. The step above failed. Nothing after it was run.'
if (Test-Path $code) { Set-Location $code }
```

The first line keeps this window out of the PowerShell history, in case a key is pasted at the wrong moment. The second names the folder for everything private. If you change it, keep it outside any code folder and outside OneDrive or other sync.

Then get the code. This replaces the folder `code` if there is one, so that you do not use old code. It also closes `$private` to the other accounts of the PC:

```powershell
& {
  New-Item -ItemType Directory -Force $private | Out-Null
  if (!$?) { throw $stop }
  icacls $private /inheritance:r /grant:r "*$([Security.Principal.WindowsIdentity]::GetCurrent().User.Value):(OI)(CI)F"
  if (!$?) { throw $stop }
  Set-Location $private
  if (Test-Path $code) { Remove-Item -Recurse -Force $code }
  if (!$?) { throw $stop }
  git clone -c core.autocrlf=false -c core.eol=lf https://github.com/AdityaSreevatsaK/Taiyou-Home.git $code
  if (!$?) { throw $stop }
  Set-Location $code
  npm.cmd ci --ignore-scripts
  if (!$?) { throw $stop }
  'READY'
}
```

Expect `READY`. If it stopped, you can paste the same block again.

- Run one block at a time, press Enter, and compare the result. Stop if it is not described here. Do not repeat a command that may have changed something.
- `STOP` means that a step failed. The reason is above it. The rest of the block did not run.
- `OUTPUT_EXISTS` means **stop**: a file from an earlier run is in the way, and nothing new was made. Never go on with the old file. Delete it, then run the block again.
- **Paste a key only after you see the line that asks for it.** Never type a key as part of a command.
- Wrangler asks `Ok to proceed?` before it copies, loads or turns back a database. Where a step says so, type `y` and press Enter. Say no to any other offer, such as installing something.
- Lines that say `Warning`, `ExperimentalWarning` or `EBADENGINE` come from Node or npm and are harmless. Lines that start with `PCC_` are results.

### 2. Open the backup

Skip this for [A1](#a1-it-went-wrong-in-the-last-7-days), which needs no backup file.

1. Take the newest backup from before the problem: from the Files page of the Hugging Face dataset, or your own copy. Save it in `$private` and keep its name, such as `2027-01-30.jwe`. `Invoke-Item $private` opens the folder.
2. Copy the recovery key from your saved copy. Run `notepad "$private\saved-recovery-key.txt"`, say yes to a new file, paste the key with nothing else, save and close.
3. Change the first line to the day in the name of the backup, then run it. The day is also in the names of the files that you make, so that an old file cannot be mistaken for a new one:

```powershell
$day = '2027-01-30'
& {
  node scripts/pcc-backup-restore.mjs "$private\$day.jwe" "$private\saved-recovery-key.txt" "$private\restored-$day.sqlite"
  if (!$?) { throw $stop }
}
```

| Result | Meaning |
| --- | --- |
| `PCC_BACKUP_RESTORED made=... tables=... rows=...` | It worked. `made` is when the backup was made, in Indian time. Check that it is the day you expect |
| The same, then `PCC_BACKUP_WARNING_BROKEN_LINKS` | The new file was kept, but some rows in the tables it names point to rows that are missing. You can [read it](#read-everything-on-your-pc). It cannot go back into the app, so for Case A or B delete it and open the backup of another day |
| `PCC_BACKUP_OUTPUT_EXISTS` | **Stop.** A file from an earlier run is in the way. Nothing was restored now. Delete that file and run this again |
| `PCC_BACKUP_NAME_HAS_ANOTHER_DATE made=...` | The file was renamed. An older backup may be posing as a new one. `made` is its real date. If that is the backup you want, give the file that date as its name and run the command again |
| `PCC_BACKUP_WRONG_KEY_OR_DAMAGED_FILE` | Another recovery key, or a damaged file. Download it again, or try an older key or another day |
| `PCC_BACKUP_RECOVERY_KEY_INVALID` | The key file does not hold a recovery key: 64 characters, 0 to 9 and a to f |

Except in the first row and the one about broken links, no file was made.

From here on, the files that you make are **readable by anyone who opens them**. [Delete them](#clean-up) at the end.

## Read everything on your PC

No Cloudflare, no sign-in and no internet are needed.

```powershell
node scripts/pcc-backup-way-back.mjs read "$private\restored-$day.sqlite" "$private\readable-$day.json"
```

Wait until it asks for `PCC_PRIVATE_DATA_KEY`. Then paste the key (nothing shows) and press Enter. If it stops without asking, do not paste the key.

Expect `PCC_WAY_BACK_READ made=... opened=... not_opened=0 ...`, with the day of the backup after `made=`. Open the new `readable` file in Notepad. It holds your notes, prompts, task notes, bills, outings, expenses, Learning corner questions, Wellness, Workouts without its pictures, tasks, goals and links. Amounts are in paise and weights in grams.

| Result | Meaning |
| --- | --- |
| `PCC_WAY_BACK_OUTPUT_EXISTS` | **Stop.** A file from an earlier run is in the way. Nothing was written now. Delete that file and run this again |
| `PCC_WAY_BACK_PRIVATE_DATA_KEY_WRONG` | A real key, but not the one that locked these records. Nothing was written |
| `PCC_WAY_BACK_PRIVATE_DATA_KEY_INVALID` | Not a key: it must be 64 characters, 0 to 9 and a to f |
| `not_opened` is above 0 | Those records are damaged, or locked with another key. They are listed under `notOpened`. A task or goal among them is also under `tasksAndGoals`, with its dates, priority and status and `"title": null` |

## Case A: only the database is lost

First, for A1, A2 and A3:

1. Close all tabs of the site. Make sure that no release is running.
2. In `$private`, make `wrangler.json` with your real ids (Cloudflare dashboard, D1). Never put it in the code folder:

   ```json
   {"name":"pcc-hosted-synthetic-pilot","compatibility_date":"2025-12-01","account_id":"<account id>","d1_databases":[{"binding":"DB","database_name":"pcc-hosted-synthetic-pilot-db","database_id":"<database id>"}]}
   ```

3. Run `node $wrangler login` once and sign in to Cloudflare in the browser.

### A1. It went wrong in the last 7 days

Cloudflare can turn the database back by itself. This loses less than a backup and needs no file and no key.

1. Show the bookmark of the database as it is now, and **write it down**. It is the way to undo:

   ```powershell
   node $wrangler d1 time-travel info DB --config $config
   ```

2. Only then turn it back. Put a time just before the problem in place of `<time>`, written like `2027-01-30T06:00:00+05:30`. Wrangler shows what it will do and asks. Type `y` and press Enter. Expect `restored back to bookmark`:

   ```powershell
   node $wrangler d1 time-travel restore DB --timestamp "<time>" --config $config
   ```

3. Do [the checks](#check-the-result).

To undo it, run this with the bookmark that you wrote down: `node $wrangler d1 time-travel restore DB --bookmark "<bookmark>" --config $config`.

### A2. The database is still there, but A1 cannot help

This empties the live database and fills it from the backup. Do [Open the backup](#2-open-the-backup) first, in this window.

1. Show the bookmark and **write it down**. It is the way to undo, for 7 days. The line above says how:

   ```powershell
   node $wrangler d1 time-travel info DB --config $config
   ```

2. Keep what is there now, if it can still be read. Type `y` at `Ok to proceed?`. Go on if this fails. If you do A2 a second time, use another file name, or the first copy is replaced:

   ```powershell
   node $wrangler d1 export DB --remote --config $config --output "$private\before.sql"
   ```

3. Make the file. Expect `made=` with the day of the backup, `unfinished_changes=0` and `mode=REPLACE`:

   ```powershell
   & {
     node scripts/pcc-backup-way-back.mjs sql "$private\restored-$day.sqlite" "$private\replace-$day.sql" $day --replace
     if (!$?) { throw $stop }
   }
   ```

   | Result | Meaning |
   | --- | --- |
   | `unfinished_changes` above 0 | The backup was made while a change was being saved. Everything can be read, but the app may refuse changes to tasks and links. Use the backup of another day |
   | `PCC_WAY_BACK_OUTPUT_EXISTS` | **Stop.** A file from an earlier run is in the way. Delete it and run this again |
   | `PCC_WAY_BACK_BACKUP_IS_FROM_ANOTHER_DAY made=...` | **Stop.** The restored file is not from `$day`. `made` is its real date |
   | `PCC_WAY_BACK_BROKEN_LINKS` | No file was made, because D1 would refuse it. The restore warned about the same rows. Use the backup of another day |

4. Only if step 3 gave the expected result, load it. Type `y` at `Ok to proceed?`. The site does not answer while this runs. Expect `Executed ... queries`:

   ```powershell
   node $wrangler d1 execute DB --remote --config $config --file "$private\replace-$day.sql"
   ```

   `FOREIGN KEY constraint failed` means that a table newer than the backup, such as Workouts, holds records of a Wellness profile that was made after it. The backup does not fit then: use one from after the profile was made, or A1.

No setting changes and no release is needed. A table that is newer than the backup stays, with its content. Go to [the checks](#check-the-result).

### A3. The database was deleted

Do [Open the backup](#2-open-the-backup) first, in this window.

1. Make a new one with the same name. Put the new id into `wrangler.json`.

   ```powershell
   node $wrangler d1 create pcc-hosted-synthetic-pilot-db
   ```

2. Make the file, without `--replace`. Expect `made=` with the day of the backup, `unfinished_changes=0` and `mode=NEW_DATABASE`. Other results mean the same as in [A2](#a2-the-database-is-still-there-but-a1-cannot-help).

   ```powershell
   & {
     node scripts/pcc-backup-way-back.mjs sql "$private\restored-$day.sqlite" "$private\load-$day.sql" $day
     if (!$?) { throw $stop }
   }
   ```

   Only then load it. Type `y` at `Ok to proceed?` and expect `Executed ... queries`:

   ```powershell
   node $wrangler d1 execute DB --remote --config $config --file "$private\load-$day.sql"
   ```

   If the load says `already exists`, the database is not empty. Nothing was changed. Check the id in `wrangler.json`.
3. Cloudflare dashboard: Workers & Pages, `taiyou-home`, Settings, Bindings, production. Point the D1 binding `DB` to the new database.
4. GitHub repository: Settings, Environments, `pcc-pages-production`. Change the secret `PCC_PAGES_D1_ID` to the new id.
5. The site uses the new database only after a new deployment. Let the next release publish it, then do [the checks](#check-the-result).

### Check the result

```powershell
node $wrangler d1 execute DB --remote --config $config --command "SELECT (SELECT COUNT(*) FROM app_owner_scope) AS owners,(SELECT COUNT(*) FROM tx_source) AS items,(SELECT COUNT(*) FROM tx_attempt WHERE state='open') AS unfinished"
```

Expect `owners` 1 and `unfinished` 0. Then open the site and sign in again. Look at a note, a bill, Wellness, a task and a link, and change one of them.

The next release checks the database by itself before it publishes anything. If it stops there, leave the database as it is and ask a developer.

**A table that was added after the backup:** in A2 it stays, with its content, and the script keeps its name in the list of applied migrations. Never apply its migration again: that fails, because the table is there. In a new database it is missing, and its page says "Not set up yet". That stops no release. To get an empty one, follow the steps for that page in [Pages production](PAGES-PRODUCTION-CICD.md).

**If planner encryption was switched on after the backup:** the restored tasks and goals are readable in the database again. In A2 the switch itself stays, so convert them once more with step 7 of [encrypting planner text](PAGES-PRODUCTION-CICD.md#encrypting-planner-text-not-activated). In a new database it is off.

## Case B: everything on Cloudflare is gone

You need a backup file, the recovery key, `PCC_PRIVATE_DATA_KEY` and your Hugging Face account. **These steps were not tried on a real Cloudflare account.** Ask a developer to sit with you.

1. Make a free Cloudflare account. Make `wrangler.json` and sign in as in [Case A](#case-a-only-the-database-is-lost), then do steps 1 and 2 of [A3](#a3-the-database-was-deleted).
2. Make the site, and note the address it gets:

   ```powershell
   $env:CLOUDFLARE_ACCOUNT_ID = '<account id>'
   node $wrangler pages project create taiyou-home --production-branch release-pilot-verified --compatibility-date 2025-12-01 --compatibility-flags fetch_redirect_error
   ```

3. Make the settings for that address. If it is not the one below, change it. Write it exactly, without a `/` at the end:

   ```powershell
   node scripts/pcc-backup-way-back.mjs settings "$private\restored-$day.sqlite" "$private\settings" https://taiyou-home.pages.dev
   ```

   The new folder holds five files. Who you are comes from the backup. The sign-in key and the paging key are new, because nothing in a backup depends on the old ones.
4. Save each file as a production secret with the same name, without `.txt`. Run this line for each, and paste the content of the file when asked:

   ```powershell
   node $wrangler pages secret put PCC_PILOT_CONFIG --project-name taiyou-home
   ```

   The names are `PCC_PILOT_CONFIG`, `PCC_AUTH_KEY_HEX`, `PCC_OWNER_PRIMARY_TASKS_POLICY`, `PCC_OWNER_PRIMARY_GATEWAY_POLICY` and `PCC_PUBLIC_NEWS_POLICY`. Do the same for `PCC_PRIVATE_DATA_KEY` with **your saved key**. Never make a new one here.
5. In the dashboard, add the D1 binding `DB` for production, and set the site to fail closed. Leave preview empty.
6. Build the released code and publish it once by hand. If it stops, delete the folders `release` and `package` in `$private` before you run it again:

   ```powershell
   $release = "$private\release"
   & {
     git clone -c core.autocrlf=false -c core.eol=lf --branch release-pilot-verified https://github.com/AdityaSreevatsaK/Taiyou-Home.git $release
     if (!$?) { throw $stop }
     Set-Location $release
     npm.cmd ci --ignore-scripts
     if (!$?) { throw $stop }
     npm.cmd run build:web
     if (!$?) { throw $stop }
     $source = git rev-parse HEAD
     $tree = git rev-parse 'HEAD^{tree}'
     $lock = (Get-FileHash package-lock.json -Algorithm SHA256).Hash.ToLower()
     node scripts/pcc-pages-package.mjs build "$private\package" $source $tree $lock
     if (!$?) { throw $stop }
     node $wrangler pages deploy "$private\package\site" --project-name taiyou-home --branch release-pilot-verified --commit-hash $source --no-bundle
     if (!$?) { throw $stop }
   }
   Set-Location $code
   ```

7. Do [the checks](#check-the-result).
8. Add the optional settings again if you want them: greeting, weather, calendar, news schedule and backup. See [Pages production](PAGES-PRODUCTION-CICD.md) and [the backup guide](ENCRYPTED-BACKUP.md#switching-on). The news setting stops after 89 days and must then be renewed.
9. Automatic releases need new tokens and ids in GitHub, and a reviewed change if the site address is not `https://taiyou-home.pages.dev`, because that address is fixed in the release scripts.

## Case C: the private data key is lost

**If the site still works, act now.** It still holds the key, so your records still open there. Cloudflare does not show the key, but you can copy your records out of the pages by hand. Do not delete or replace the secret before you have done that.

If the site is gone too:

| Cannot be recovered by anyone | Can be recovered |
| --- | --- |
| The text of all notes, prompts and task notes | Tasks and goals, with dates, steps and repeats, if planner encryption was never on |
| With planner encryption on: titles, categories, steps and repeats of tasks and goals | Their due dates, priority and whether they are done |
| All bills, amounts and payments, all outings, all expenses, and all Learning corner questions | Links, categories and their pictures |
| All of Wellness: names, readings, targets, ailments, medicines, and the plans and workouts of Workouts | Theme and layout |

To get the right-hand column as a file, [read the backup](#read-everything-on-your-pc) and press only Enter when it asks for the key. A locked task or goal is listed with `"title": null`.

There is no second key and no reset. Older backups are locked with the same key, so they do not help. What stays visible about the locked records is how many there are, their size, the times of notes, bills, outings and questions, the months with expenses, and the months with Wellness readings and workouts.

To go on, make a new key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and save it in two places. Follow Case A or B, and save the new key as the production secret `PCC_PRIVATE_DATA_KEY` with the line in step 4 of [Case B](#case-b-everything-on-cloudflare-is-gone). It works from the next deployment. Then:

- Links work at once, and new notes can be saved. Old notes show as unreadable. Old outings are only counted as such, and new ones can be added. Expense months saved with the old key stay locked and cannot be deleted in the app. Tasks and goals work at once too, if planner encryption was never on.
- With planner encryption on, the planner stays unavailable until this is done. It gives every locked task and goal the title "Text lost" and keeps its date, priority and status. The locked text is removed for good. Afterwards such an item is encrypted with the new key when it is next changed. [Converting](PAGES-PRODUCTION-CICD.md#encrypting-planner-text-not-activated) them all at once is refused as long as it tries a note that is locked with the old key. Going back to plain text still works:

  ```powershell
  node $wrangler d1 execute DB --remote --config $config --command "UPDATE tx_source SET payload=json_set(json_extract(payload,'$.item'),'$.title','Text lost','$.category',NULL,'$.milestones',json('[]'),'$.deleted',json(iif(json_extract(payload,'$.deleted'),'true','false'))) WHERE kind IN('task','goal') AND json_extract(payload,'$.sealedBy') IS NOT NULL;"
  ```
- Bills and Wellness, with Workouts, stay blocked by their old locked records. The two commands below remove those records for good and let you start again.

  First empty the three tables of Workouts, because their records belong to a Wellness profile. `no such table` means that Workouts was not set up in this database. Go on with the second command then:

  ```powershell
  node $wrangler d1 execute DB --remote --config $config --command "DELETE FROM wellness_workout_waiting_picture; DELETE FROM wellness_workout_waiting; DELETE FROM wellness_workout;"
  ```

  Then empty the rest. `FOREIGN KEY constraint failed` means that the first command was left out or did not work:

  ```powershell
  node $wrangler d1 execute DB --remote --config $config --command "DELETE FROM bill_record; DELETE FROM wellness_record; DELETE FROM wellness_profile;"
  ```

Keep the backup and the recovery key anyway, in case the private data key turns up.

## Clean up

When you have what you need, and the recovery key is saved in two other places, delete the readable files and the copies of the keys. This does not use the Recycle Bin:

```powershell
Remove-Item "$private\*.txt", "$private\*.sqlite", "$private\*.sql", "$private\readable-*.json"
if (Test-Path "$private\settings") { Remove-Item -Recurse "$private\settings" }
node $wrangler logout
```

The last line signs this PC out of Cloudflare. Leave it out if you did not sign in. If you use the clipboard history (Windows key and V), choose Clear all there. Keep the encrypted `.jwe` file.

## What a backup does not hold

- Changes after the backup was made, which can be a day or more.
- Sign-in sessions. Everyone signs in again. Saved headlines are fetched again.
- Pictures of exercises, and a plan or pictures that Workouts had not stored yet. A2 also removes the pictures that are in the database now. Afterwards an operator [leaves them again](PAGES-PRODUCTION-CICD.md#leaving-pictures-for-a-profile) from the originals on the owner's PC. A1 brings them back by itself.
- The Cloudflare and GitHub settings and secrets, and anything kept only in a browser.

## For developers: why this works

- Each sealed value is bound to the format (`pcc1`), the key version (`k1`), the owner id, the kind, the record id and the revision. For a Wellness record, the id is the profile id and the record id together. It is **not** bound to the database, the Cloudflare account, the site address, the sign-in subject or the epochs. So records open anywhere with the same key, as long as the owner id and rows are unchanged.
- There is only one key version, and the app has no way to change the key of existing records.
- `PCC_PILOT_CONFIG` and the three policies must match the owner, recipient and epochs in the database. `settings` reads them from there. `PCC_AUTH_KEY_HEX` seals only sign-in state, which a backup leaves out.
- The digests in the task and link ledger are plain SHA-256. With planner encryption on, those of tasks and goals are marks made with `PCC_PRIVATE_DATA_KEY` instead. A stored mark is only compared with the same mark in its receipt and never calculated again, so old receipts stay valid with any key, and new changes continue from them.
- `sql` writes tables, rows, then indexes and triggers. A row above D1's 100,000-byte statement limit is written in pieces.
- The restore keeps the moment of the backup in `PRAGMA user_version`, in seconds. `read` and `sql` print it, and `sql` refuses a day that does not match.
- `sql --replace` drops only the tables that are in the backup. For each file in `migrations/optional` that the backup does not list, it adds the name to `d1_migrations`, but only if all its tables are there after the load. That is what the release gate compares. A new table must not have `ON DELETE CASCADE`: dropping its parent would empty it. A test checks this.

## Rehearsal, 27 December 2026

Done in full once on a Windows PC with Node 26.13, the locked Wrangler and Cloudflare's local runtime. All data and keys were invented, and a local stand-in answered for Hugging Face. A short second run used the final scripts: backup, restore, `read`, `sql`, `settings`, load, sign-in, then the same note, bill and Wellness entry in the app.

Proven there:

- The real built app wrote a note, a prompt, a task note, 59 bills, a Wellness profile and readings, a task and five links. It made the backup, and the restore script opened it.
- The file loaded into a new, empty local D1. The release gate's checks of history, tables, owner and links passed on it.
- With settings from `settings` and the same private data key, the old session was refused, a new sign-in worked, every page returned the same content, and changes to a note, a task, the bills and Wellness were saved.
- `--replace` did the same over a damaged database that still held data. A load that failed part-way changed nothing.
- With another key, tasks, links and new notes worked, and the locked records did not open. Planner encryption did not exist then. Bills and Wellness worked after the clearing step.
- In a later run on the same day, with a plan, exercises, workouts and pictures in Workouts, the clearing step was refused until the tables of Workouts were empty. After both commands a new profile, readings and a new plan could be saved. This was tried after A2 and A3, and with a backup from before Workouts. A test runs the commands of Case C in their order on a local SQLite that has every table.
- `read` opened every sealed record. The hidden prompt showed nothing.
- `sql` refused a restored copy with a broken link and made no file. It also refused a copy from another day.
- `--replace` with a backup from before the Bills table kept the table and its bill, and the release gate's checks passed on the result.
- The blocks for the tools, for opening and reading a backup, for making the two `sql` files, for the package and for cleaning up were pasted into Windows PowerShell 5.1 with scripts blocked, as on a new PC. A step that failed stopped its block.

Not proven:

- Anything on the real Cloudflare: Time Travel, loading with `--remote`, bindings, secrets, `pages deploy`, and whether a failed remote load is fully undone.
- The dashboard steps, and the GitHub secret in A3.
- A real Hugging Face sign-in, and that it gives the same identity at a new site address.
- A database of the real size, and Node 22.24.
- Planner encryption and the task email, which came later. Only the tests cover them: that a backup holds their tables, that `read` opens them, and the "Text lost" command of Case C on a local SQLite.
