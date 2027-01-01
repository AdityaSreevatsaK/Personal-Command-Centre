# Encrypted daily backup

Once a day the app copies its D1 database into one encrypted file in a private Hugging Face dataset. D1 stays the live store. Without the four settings below nothing runs, nothing is sent and no page changes. It is on since 28 December 2026.

## How it works

1. [pcc-encrypted-backup.yml](../../.github/workflows/pcc-encrypted-backup.yml) calls `POST /api/v1/scheduler/backup` at 02:17 and 05:17 IST. It holds only the call token. Its public log shows an HTTP status and nothing else.
2. The app checks that the dataset is private. If that is not certain, it stops before reading the database.
3. If today's file exists, it makes no new one. Otherwise it reads all tables in one D1 batch, so every table shows the same moment.
4. It encrypts the copy to the owner's public key and stores it as `YYYY-MM-DD.jwe` (the date in India) with the fixed commit message `Backup`.
5. It lists the dataset again. The run counts only if the file is there at full size and the dataset is still private.
6. It deletes older files, keeping the newest 14 and the first of each of the newest 6 months. With the first backup of a new month it also replaces the Git history with a single commit, because a deleted file otherwise stays in the history. This cannot be undone. The second call of the night repeats the clean-up, in case the first one failed. If both fail, old files go the next day, but the history waits until the next month.

The file is a standard JWE (RFC 7516): `ECDH-ES` on P-256 with a new key pair per file, and `A256GCM`. The app holds only the public key, so neither the app, Cloudflare's settings, GitHub nor Hugging Face can open a backup.

Left out on purpose:

| What | Why | Way back |
| --- | --- | --- |
| Sign-in sessions (`auth_login`, `auth_session`) | A restored session would be a risk | Everyone signs in again |
| Second computers (`auth_remembered_browser`) | A restored row could bring back access that was cancelled since | Set each one up again with a new link |
| The public news caches | Not private, and fetched again | By itself |
| Pictures of exercises (rows of kind `workout-picture` in `wellness_workout`) | A few megabytes of them would stop the whole backup at the 7 MB limit | The operator [leaves them again](PAGES-PRODUCTION-CICD.md#leaving-pictures-for-a-profile) with the pictures script, from the originals on the owner's PC. **Keep `pictures.json` and the pictures: there is no other copy** |
| A plan or pictures that still wait for Workouts (`wellness_workout_waiting`, `wellness_workout_waiting_picture`) | They are not encrypted yet, and backups are kept for months | Leave them again from the same files |

The tables themselves are always there. All other rows of `wellness_workout`, such as plans, exercises and workouts, are saved. Any new table is included by itself. Any binary (BLOB) value makes the run fail instead of being changed. So does a database whose owner row (`app_owner_scope`) is gone, because saving an emptied database every day would push out the good daily copies. Other missing rows are not noticed.

The Notifications page shows the last backup, or a warning if there is none for today by noon IST, the dataset is not private, renamed or out of reach, the key is refused or a setting is wrong. It asks Hugging Face each time, so it shows what is stored there. A failed run also makes GitHub notify the owner.

It goes by file names and sizes, because the app cannot open a backup. It ignores files dated in the future and files too small to be a backup.

## What can still be seen

- Anyone who can see the dataset learns the time of each backup, its size in steps of 256 KB (so roughly how the database grows), which days are missing, and that the files are backups.
- Anyone can see on GitHub when the job ran and whether it worked.
- Cloudflare runs the app and can read the live database, as before.
- The encryption proves that a file is undamaged, not who made it: anyone with the public key could make one. The public key is therefore kept as a secret too.
- Someone with the Hugging Face key can delete backups or replace them with junk, not read them. Junk of a believable size looks like a good backup on the page. Only a practice restore shows the difference, so keep a downloaded copy every month.

## Keys

| What | Where | If it is lost |
| --- | --- | --- |
| Recovery key | Offline and in the owner's password manager. Never in Cloudflare, GitHub or Hugging Face | No backup can be opened. There is no other way in |
| `PCC_PRIVATE_DATA_KEY` | Pages secret, and offline and in the password manager like the recovery key | Notes, prompts, task notes, bills, outings, expenses, Learning corner questions, Wellness and Workouts stay sealed in a restored copy. Tasks, goals and links are readable |
| `PCC_BACKUP_PUBLIC_KEY` | Pages secret | Make new keys, then do a practice restore: a wrong public key is noticed only there. Older files still need the older recovery key |
| `PCC_BACKUP_HF_TOKEN` | Pages secret | Make a new one |
| `PCC_BACKUP_SCHEDULER_TOKEN` | Pages secret and GitHub Actions secret | Make a new one. It can only ask for today's backup |
| `PCC_BACKUP_DATASET` | Pages secret, `owner/name` exactly as Hugging Face shows it | Not a key |

**Both of the first two keys are needed to read everything.** Check that both are saved in two places before relying on the backup. The other settings that a restored app needs can be made again from the backup.

## Limits

- **The live database may already be too large for the free plan.** The plan allows 10 ms of CPU time per request. Reading and encrypting 1 MB of invented data took 13 to 32 ms on a desktop PC when the program had just started, as in a night run, and 10 to 19 ms once warmed up. This is elapsed time on a PC, not Cloudflare's CPU time, which has not been measured. The size that Cloudflare shows also includes indexes and tables that are left empty.
- Cloudflare tolerates an occasional overrun, so the backup may work, work on some nights, or stop as the data grows. A stopped run fails visibly and damages nothing. Step 10 of [Switching on](#switching-on) is how to find out.
- If it is over the limit, switch the backup off here and use a backup script on the owner's own PC instead, with Cloudflare's own D1 export. That has no computing limit, but it runs only when started, and its file must be encrypted or kept safe. It is not built yet. A separate Worker with a Durable Object would stay automatic, but is one more service and needs the owner's approval.
- Above 7 MB of content the app refuses, because Hugging Face takes files over 10 MB only by another route.
- GitHub may start a run late or drop it, and disables schedules after 60 days without repository activity. The warning covers both.

## Switching on

The owner does these steps, or approves each one.

1. Release the code and confirm that it is verified in production. An older release gate denies every release once a new secret exists.
2. In the Cloudflare dashboard, open the D1 database and note its size. See [Limits](#limits).
3. Do [The tools](BACKUP-WAY-BACK.md#1-the-tools). It makes a folder that only you can open, `$private`, and sets `$wrangler`. When it says `READY`, run `node scripts/pcc-backup-keys.mjs $private`. It writes three files there and prints no key.
4. Save the recovery key in the password manager and on paper or a USB stick. Check that `PCC_PRIVATE_DATA_KEY` is saved in both places too.
5. Check that the dataset is private. Then make a key for it alone: `https://huggingface.co/settings/tokens/new?tokenType=fineGrained&displayName=home-backup&repos=dataset:<owner>/<name>&repoPermissions=repo.write`. Confirm that only this dataset is listed and that no other permission is ticked.
6. Run `node $wrangler login`, then `$env:CLOUDFLARE_ACCOUNT_ID = '<account id>'`. While no release is running, because a changed secret stops it, run `node $wrangler pages secret put <NAME> --project-name taiyou-home` for each of `PCC_BACKUP_DATASET`, `PCC_BACKUP_HF_TOKEN`, `PCC_BACKUP_PUBLIC_KEY` and `PCC_BACKUP_SCHEDULER_TOKEN`, and paste each value only when Wrangler asks for it. Production only, never as a command argument.
7. In the GitHub repository settings, save the same call token as the Actions secret `PCC_BACKUP_SCHEDULER_TOKEN`.
8. Let the next protected release publish the secrets. Until one is due, they have no effect and the backup stays off. Do not upload a deployment by hand.
9. After about an hour without using the app, so that it starts cold, set the Actions variable `PCC_BACKUP_ENABLED` to `true`, run "PCC encrypted backup" once by hand and expect `PCC_BACKUP_OK`. Notifications should show today's date. If today's backup already exists, the run makes no new one, so it tests nothing.
10. Check the computing limit: in the Cloudflare dashboard, look in the metrics of the `taiyou-home` project for `exceededCpu` ("Exceeded CPU Time Limits"). One good run proves little, so look again after the first week. If it appears, see [Limits](#limits).
11. Do a practice restore: [open the backup](BACKUP-WAY-BACK.md#2-open-the-backup), then [read it](BACKUP-WAY-BACK.md#read-everything-on-your-pc). Paste both keys from the saved copies, not from the files of step 3. `not_opened=0` then proves that both saved copies are right. Compare the copy on paper or the USB stick with them too. Only then [clean up](BACKUP-WAY-BACK.md#clean-up), which also deletes the three files from step 3.

To switch it off, set the variable to anything else. To remove it, also delete the four Pages secrets; that applies from the next deployment. Rolling back the application code is safe. Do not revert the release gate while the secrets exist.

## Restoring

Needs Node 22.24 or newer. Download the file from the dataset's Files page into a folder that only you can open, outside any repository, then:

```powershell
node scripts/pcc-backup-restore.mjs <backup.jwe> <recovery key file> <new file.sqlite>
```

Expect `PCC_BACKUP_RESTORED made=... tables=... rows=...`. `made` is when the backup was made, in Indian time, read from inside the encrypted file. [Open the backup](BACKUP-WAY-BACK.md#2-open-the-backup) explains every other result. `PCC_BACKUP_OUTPUT_EXISTS` means stop: nothing was restored, and the file that is there is an old one.

The script writes a new SQLite database and checks its row counts, integrity and links between tables. It keeps the moment of the backup in the new file, so that the way-back script can show it and refuse a copy from another day. It uses no network, never replaces a file and refuses to write into a Git repository. It ends with code 0 if all is well, 2 if it kept the file but found broken links, and 1 if it stopped and left nothing behind. The restored file holds readable tasks and links, so delete it after checking.

Keep a copy of the script with the recovery key: it needs nothing else from this repository. Practise after switching on and every few months.

To read a restored copy or put it back into a working app, follow [From a backup back to a working app](BACKUP-WAY-BACK.md). Changing the live database needs separate approval. For the last 7 days, D1 Time Travel is [the simpler way back](BACKUP-WAY-BACK.md#a1-it-went-wrong-in-the-last-7-days).

## If a run fails

The public log gives only a status. `404`: a setting is missing or malformed, the tokens differ, or the secrets are not deployed yet. `000`: the site did not answer at all, so try again later. `503`: open Notifications, which names a dataset that is not private and a refused key. If it names neither, check in the Cloudflare dashboard for `exceededCpu`, then that the key can write, then the database size. A binary value or a missing owner row also gives `503`.
