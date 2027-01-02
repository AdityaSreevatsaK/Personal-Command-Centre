# Email timer: set it up in Cloudflare

The task emails are due at 07:00 and 18:00 India time. GitHub often starts its schedule hours late. This small separate Cloudflare Worker asks the site on time instead. The GitHub schedule stays on as the spare. The site sends each email only once, whoever asks.

- It is free. It uses one of the five cron triggers (timers) that a free Cloudflare account has, and a second one during the test.
- It has no public address. It holds one secret, the call token, which can do nothing but ask the site for the email that is due.
- It is set up by hand, in the browser. A release of the site does not change it.

Cloudflare sometimes renames its buttons. If a name differs, look for the nearest match.

## Part 1: get the token

The Worker needs the same token that the site and GitHub already have: 64 characters, only `0` to `9` and `a` to `f`. Its name is `PCC_TASK_EMAIL_SCHEDULER_TOKEN`. Cloudflare and GitHub never show a saved secret again. Never put it in a chat, a file in the repository or a screenshot.

**If you have a copy** (look in your password manager), go to part 2. Nothing else changes.

**If you have no copy**, make a new one. Follow this order, so that the emails keep working:

1. In PowerShell, run the line below. Save the result in your password manager.

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

2. While no release is running, save it in the site's Pages project. It is the same way as for the [email secrets](https://github.com/AdityaSreevatsaK/Taiyou-Home/blob/master/docs/operations/PAGES-PRODUCTION-CICD.md#activation). In the first line, put in the folder where the project's packages are installed. Paste the token only when the last line asks for it:

   ```powershell
   $wrangler = '<folder>\node_modules\wrangler\bin\wrangler.js'
   node $wrangler login
   node $wrangler pages secret put PCC_TASK_EMAIL_SCHEDULER_TOKEN --project-name taiyou-home
   ```

   Nothing changes yet. The live site keeps the old token until its next release, and GitHub still works with it.
3. Wait for the next normal release of the site. It must be a new version: starting the deployment again for the version that is already live publishes nothing. Do not press "Retry deployment" in Cloudflare. The best time is just after an email has arrived.
4. When that release is live and checked, replace the token in GitHub at once: repository **Settings**, **Secrets and variables**, **Actions**, then edit `PCC_TASK_EMAIL_SCHEDULER_TOKEN`. Between the release and this step, GitHub's calls fail with 404 and send nothing.
5. On GitHub, open **Actions**, **PCC task email**, **Run workflow**, between 07:00 and 23:59 India time. A green run with `PCC_TASK_EMAIL_OK` proves that the site and GitHub have the same token. Then do part 2.

If the site is later put back to a version from before that release, the old token is live again, and GitHub and the Worker get 404 until a newer release.

## Part 2: make the Worker

1. Sign in at [dash.cloudflare.com](https://dash.cloudflare.com) and open **Workers & Pages**.
2. Choose **Create application**, then the option to start with a simple "Hello World" Worker. Name it `taiyou-home-email-timer` and press **Deploy**.
3. **Turn off its public address.** Open the Worker, then **Settings**, **Domains & Routes**. Disable `workers.dev`, and disable **Version URLs** (also called **Preview URLs**). Add no route and no domain.
4. **Put in the code.** Press **Edit code** and delete everything in the editor. Open [worker.mjs](https://github.com/AdityaSreevatsaK/Taiyou-Home/blob/master/apps/email-timer/worker.mjs), press **Copy raw file**, paste it into the editor and press **Deploy**. The preview beside the code may show an error, because the Worker has no page.
5. **Add the token.** In **Settings**, **Variables and Secrets**, press **Add**. Choose the type **Secret**, not Text. The name is `PCC_TASK_EMAIL_SCHEDULER_TOKEN`, and the value is the token, without spaces or an empty line. Press **Deploy**.
6. **Set the times.** In **Settings**, find **Trigger Events** (or **Triggers**), add a **Cron Trigger**, choose to type the cron expression, and enter exactly this:

   ```text
   32,47 1,12 * * *
   ```

   Cloudflare uses UTC, so this one line means:

   | UTC | India time | What it does |
   | --- | --- | --- |
   | 01:32 | 07:02 | Morning email |
   | 01:47 | 07:17 | Morning, spare attempt |
   | 12:32 | 18:02 | Evening email |
   | 12:47 | 18:17 | Evening, spare attempt |

   Do not choose an earlier minute. Before 07:00 the site sends nothing, and just before 18:00 a call still belongs to the morning email.

7. Look at **Domains & Routes** once more: `workers.dev` and Version URLs must still be disabled.

## Part 3: test it

Do this between 07:20 and 23:00 India time.

1. Add a second Cron Trigger with `*/5 * * * *`, which means every five minutes. A new trigger can take 15 minutes to start.
2. After about 20 minutes, look at the runs as described in the next part. `PCC_TASK_EMAIL_OK` means that the address and the token are right.
3. **Delete this second trigger** (three dots, **Delete**). Keep `32,47 1,12 * * *`.

**A successful test usually brings no new email.** The site sends one email for the morning and one for the evening. If that email was already sent, or nothing is due, the site answers "fine" and sends nothing. If nothing was sent yet in this half of the day and something is due, the test does send the real email. The full proof is the next email arriving at about 07:02 or 18:02.

## See that it ran

- **Observability** in the Worker shows each run and its message, usually within a minute. Cloudflare deletes these after a few days.
- **Settings**, **Trigger Events**, **View events** lists the last 100 runs with success or failure. For a new Worker this list can stay empty for 30 minutes.

Cloudflare sends no warning when a run fails, unless you set one up. If an email does not come, look here.

| Message | Meaning and what to do |
| --- | --- |
| `PCC_TASK_EMAIL_OK` | The site answered as it should. The email was sent now, was sent earlier, or nothing was due |
| `PCC_TASK_EMAIL_TOKEN_INVALID` | The secret is missing, has another name, or is not exactly 64 characters. The site was not called. Repeat step 5 of part 2 |
| `PCC_TASK_EMAIL_HTTP_404` | The site does not accept the token. Use the one the live site has, or follow part 1 |
| `PCC_TASK_EMAIL_HTTP_503` | The site could not send. The spare attempt or GitHub tries again. See the [codes](https://github.com/AdityaSreevatsaK/Taiyou-Home/blob/master/docs/operations/PAGES-PRODUCTION-CICD.md#activation) |
| `PCC_TASK_EMAIL_HTTP_000` | No answer within 45 seconds. The spare attempt tries again |

## Switch it off

- **Pause:** delete the Cron Trigger. It can take 15 minutes to stop. To start again, repeat step 6 of part 2.
- **Remove:** in the Worker's **Settings**, choose to delete the Worker. Its copy of the token goes with it.

GitHub then sends the emails alone, late as before. To stop the emails completely, also set the GitHub repository variable `PCC_TASK_EMAIL_ENABLED` to `false`.

## For developers

[wrangler.jsonc](https://github.com/AdityaSreevatsaK/Taiyou-Home/blob/master/apps/email-timer/wrangler.jsonc) records the same name, times and closed addresses. It is the other way to set the Worker up: `node $wrangler deploy --config apps/email-timer/wrangler.jsonc`, then `node $wrangler secret put PCC_TASK_EMAIL_SCHEDULER_TOKEN --config apps/email-timer/wrangler.jsonc`. Such a deployment replaces the times set in the dashboard. After a change to the code, run `node --test apps/email-timer/worker.test.mjs`, since the required checks do not, and put the new code in Cloudflare by hand.
