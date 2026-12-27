# Project state and roadmap

## Current verified delivery | 21 December 2026

Production Pages release `c5a331e9d01a5f12524584d015f62f2006a95b696711169c5823aeea3e34ae82`, protected master control `d656241b`, automatic deployment run [50851221867](https://github.com/AdityaSreevatsaK/Personal-Command-Centre/actions/runs/50851221867), actual provider postflight `PCC_PAGES_PRODUCTION_VERIFIED`. PR62 implements the personalised homepage, strict admitted planner priorities and goal milestones, native appearance previews and exact current `/me` verification. Prior PR59–61 release provided ordinary planner/gateway policy, due reminders and cached News/Festivals. Existing database, identity, migrations and credentials are preserved; no repeated initialisation. Prior owner feedback confirms improved planner typography and signed access, not full acceptance of this latest release. Production request/latency and new functionality acceptance are still required. Health/medical, external AI, email, scheduled news and financial sensitive authority are not established by the homepage. All follow-ons remain independently reviewed and zero-cost.

Next code-only usability candidate: reviewed Festivals from December 2026 to December 2027 (84 entries across thirteen months), fixed route titles, right-hand navigation and single-choice appearance. Source integration is not production evidence; required browser/CI, independent review and protected promotion remain.

Successor integration after the annual calendar: private scoped display name, dynamic Novel-style footer, single calendar source index, bounded directory import with repeat-preview no-op. Source and synthetic validation are not production activation. Existing import policy and private presentation binding are separately reviewed; no bundled personal links or name.

### 23 December 2026: live app fixes (source, not yet deployed)

- Planner summary: database round trips cut from 29 to 8. Homepage reads retry a bounded number of times and keep the last good data in memory only, labelled as not current. The cause of the live failures is not proven.
- News: refresh accepts the browser's empty POST body, and headlines are fetched automatically once per session when nothing is saved (replaced below).
- Homepage: the festival card leads with the date, and Entertainment opens in the same tab.
- Weather: an owner-only `/api/v1/weather` read and a self-contained homepage card using Open-Meteo. It sits beside What is due. Beside the current conditions it shows today’s high and low with the IST hour of each, taken from that day’s hourly forecast (earliest hour when equal), and today’s rain chance unless the card already says no rain is expected; later days are not shown, though the response still carries them. The Worker adds the hours only for a page that asks with `X-PCC-Weather-Times: 1`, so an already open earlier page keeps working.
- Google Calendar (source only until released and the optional secret is saved): an owner-only `/api/v1/google-calendar` read of one secret iCal address. Events show in What is due, the planner's day views and on their own Calendar page (`/calendar`), not on the Festivals page. Read only, nothing stored, no notifications. Setup and limits are in [Pages production](operations/PAGES-PRODUCTION-CICD.md#google-calendar-read-only).
- GitHub page (in the production release of 27 December 2026): a menu page, with no homepage tile, listing the repository owner's open public pull requests, review requests and assignments. Source only until released: the owner's pull requests are two lists, in the owner's repositories (forks included) and in other people's, grouped by repository; review requests and assignments say whose repository each is in; and a count is exact only when the whole list was read. An owner-only `/api/v1/github-attention` read makes at most three unauthenticated GitHub search requests, with no token or setting. Successful lists are reused for five minutes in one Worker's memory; after a failure an earlier list is shown with its time for up to an hour, and an unread list is never reported as empty. Worker addresses are shared, so GitHub may rate limit the read. The homepage card that repeated these lists was removed at the owner's request (27 December 2026, source only until released). Private repositories, review decisions and check results are not shown.
- Homepage planner card (27 December 2026, source only until released): [What is due](engineering/homepage-design.md#what-is-due) shows today, tomorrow and the next seven days in three tabs, with calendar events, repeats and festival dates on their days, and replaces the Week ahead strip. The planner summary lists everything due in that time instead of four items a group, for a page that asks for it; no migration or stored-data change. The morning brief and the Next milestones card are gone, and a goal's row names its next milestone.
- Sign-in page (24 December 2026, source only until released): the homepage's sky and mountains, drawn, following the time of day in India. A failed, cancelled or expired sign-in shows a short page with Try again instead of bare JSON. How signing in works is unchanged. The centred layout with a large name and a line that says why to sign in (25 December 2026) is source only until released. See [homepage design](engineering/homepage-design.md#sign-in-page).
- Encrypted daily backup (27 December 2026, source only, switched off): built and tested with invented data and a local stand-in for Hugging Face. Nothing runs without its four settings. See [encrypted backup](operations/ENCRYPTED-BACKUP.md). The way [from a backup back to a working app](operations/BACKUP-WAY-BACK.md) is written down and rehearsed on one PC with invented data, not on the real Cloudflare.
- Browser caching (24 December 2026, source only until released): the signed-in browser keeps public pictures and app code between visits instead of downloading them on every refresh. Pages, API and sign-in responses stay no-store. See [browser caching](operations/DEVELOPMENT.md#browser-caching-of-public-app-files).

### 23 December 2026: application icons (source, not yet deployed)

- The Applications tiles can show a private icon per link, added in the Edit dialog or in bulk. It stays off until the owner applies [optional migration 0015](operations/PAGES-PRODUCTION-CICD.md#switching-on-application-icons). The homepage shortcuts show the same icons (source, not yet deployed), and a letter without one.
- Section icons are flat muted tiles with one white glyph, the same on every theme.

### 23 December 2026: homepage (source, not yet deployed)

- Quick add for tasks, application shortcuts and a photographic banner for dawn, day, dusk and night. An uncertain quick add is checked with its original key and never sent twice.
- The banner photos are CC0 1.0 and the moon is credited NASA imagery; see [productivity](modules/productivity.md).
- The festival card uses the Festivals page pictures and names, with Hindu festivals named in Kannada. Its headline is today’s festival, or else the next one, from the whole reviewed calendar; the rows below it add only later major festivals. The weather card is compact, and short news desks share a row.

### 23 December 2026: news desks (source, not yet deployed)

- News is filed under seven desks and ranked by importance. Empty desks are hidden, and buying guides never lead or reach the homepage list. arXiv and UN Geneva are retired from the reader. No schema change.
- Stories carry the publisher's own picture, relayed to the signed-in owner by story key. The News page leads with one large story, then picture cards by desk with everyday dates; feed details sit at the bottom.

### 23 December 2026: news freshness (source, not yet deployed)

- Opening the homepage or News page, or returning to its tab, refreshes news in the background when a feed is due. One automatic attempt per waiting period, silent on failure, no migration or setting.

### 23 December 2026: four-hour news schedule (source, not activated)

- A token-only route and a GitHub Actions workflow can refresh public headlines every four hours with the app closed. It stays off until the [activation steps](operations/PAGES-PRODUCTION-CICD.md#four-hour-news-schedule-not-activated) are approved and completed: optional migration 0013 (`migrations/optional/`), scheduler token and an explicit flag.

The material below is retained historical evidence, not the current activation or deployment procedure. Use [Pages production CI/CD](operations/PAGES-PRODUCTION-CICD.md) for current releases.

### 23 December 2026: success toasts (source, not yet deployed)

Success confirmations (saves and confirmed receipt checks) show as a green top-right toast that closes itself. Failed or unconfirmed writes stay on their page as before. Wellness no longer offers to rename a saved profile; the API is unchanged.

On inner pages the Back arrow sits beside the page heading (in the left margin on wide screens) instead of taking its own row. Height and targets are edited on their own Wellness screen, and only BMI, blood sugar and blood pressure carry a colour-coded level.

## Historical roadmap and checkpoints

**Evidence snapshot: 20 December 2026.** Source master inspected at cac179a5efdce9ab3cfbedf03c440da901f993d45542b24a383389967f13a484; protected hosted release at 2750caa7ada5abc5e0698ef7090180d6e72176f256b9741e9d9ec6b3eeba99f3. Recheck live refs, PRs, code, CI and deployment before substantial work. This is not a runtime configuration or activation approval.

## Vision and requirements

One owner-controlled personal OS/browser homepage with editorial daily briefing, agenda, tasks/goals and analytics, health profiles with distinct consent, finance and document records behind stronger protection, link-first application gateway and eventual media/engineering/career integrations. Responsive UI, meaningful freshness, accessible navigation, light/dark and density preferences, later richer customisation; no duplicate independent app databases. Free-tier-only infrastructure; no paid fallback. External AI, if separately enabled, is limited to public information, never private records. Broader notification, reports, backup, festival/calendar and import capabilities are phased.

## Actual state

Status vocabulary: **planned** = requirements only; **source** = code exists but not necessarily mounted; **synthetic verified** = scoped local/CI acceptance only; **merged** = source branch updated; **deployed** = exact reviewed artifact/provider postflight; **owner verified** = actual authorised end-to-end outcome. These are not interchangeable.

| Domain | Implemented and evidenced | Remaining |
| --- | --- | --- |
| Identity and workspace | OIDC/PKCE, RS256 verification, scoped server sessions, protected assets, React session gate. PR23 native START409 recovery redirects only with current scope. PR27/28 promoted and deployed in run 50604544957. | Actual scoped dashboard, session/me read and logout/teardown not confirmed. Pilot was disabled at verified deployment postflight. The later attended attempt reached a provider error; successful login and teardown are not yet verified. PR34 merged on master (9807e9e3) after 17 hosted/authentication and 20 release-control tests and CodeQL passed. CIMD/PKCE release PR35 merged as 053eec84 and was published disabled in run 50636330989. The subsequent attended flow reached provider consent but failed before callback. Proposed openid profile and explicit durable owner-only read-only sign-in correction needs review and actual acceptance; no recurring lease in the new mode. |
| Homepage/preferences | Bounded home and preference reads, revision-aware foundation storage, session-based workspace, theme/density. | Real durable preference writes and richer dashboard/customisation require admitted runtime; hosted pilot is read-only. |
| Tasks/goals | Domain planning, workload review, milestone edits, canonical write/receipt primitives and scoped browser recovery (PR22/24/26/30). Targeted synthetic persistence/recovery tests. | Production mount with independent current read/page/grant/allocation/retention/receipt, atomic revocation, native D1 and browser recovery, actual hosted CRUD. PR31 merged on master after green focused/required checks; captured-command grant binding, not an issuer or deployed change. |
| Migration | Bounded non-sensitive task/goal preview/import/rollback controls, original-key recovery separated from ordinary write permission; Gateway selected export/preview tested on synthetic browser. | Durable mounted admission/recovery and actual import/reload/rollback; no real import enabled. |
| Intelligence/festivals | Public adapter, recorded snapshots and V2 read composition, festival source/client work, canonical refresh storage compatibility PR25. Pilot optional recorded-only manifest (not base lease). | Actual lawful live issuer, held original command, current rights/retention, terminal receipt/readback; real morning briefing and reminders unverified. |
| Gateway | Bounded authorised directory, explicit session-only or independently admitted persistent shortcuts; synthetic HTTPS/Chrome pin/receipt/reload and logout. | Hosted directory/shortcut authority, directory editing and migration. No real destinations bundled. |
| Health (Wellness) | Source only, not deployed or activated: two owner profiles, manual weight and steps with graphs, blood sugar (FBS, PP, RBS) and blood pressure with graphs and colour coding, readings logged with a time and tags, per-profile height, targets and own sugar and blood pressure ranges with BMI and colour coding, Pacer CSV parsed in the browser (tolerates title lines, comma, semicolon or tab separators and uneven rows; several step rows a day are added or the highest taken, as chosen), ailments and medicines; records encrypted by the Worker before D1. Focused synthetic tests. | `PCC_PRIVATE_DATA_KEY`; owner backup, approval and apply of `migrations/optional/0012_wellness_records.sql` ([steps](operations/PAGES-PRODUCTION-CICD.md#switching-on-private-records-notes-prompts-wellness)); desktop and phone check; a real Pacer export layout is unconfirmed. Device health sync deferred. |
| Notes and Prompts | Source only, not deployed or activated: owner-only pages with search, tags and pin, and one note per planner task or goal; content encrypted by the Worker before D1. Focused synthetic tests. | `PCC_PRIVATE_DATA_KEY`; owner backup, approval and apply of `migrations/optional/0011_private_records.sql` ([steps](operations/PAGES-PRODUCTION-CICD.md#switching-on-private-records-notes-prompts-wellness)); desktop and phone check. |
| Bills and renewals | Deployed on 24 December 2026 (release PR232, run 51593053576); 0016 applied the same day with the owner's approval: hand-entered bills with dates, totals, Undo and an autopay check-up; one document encrypted by the Worker before D1; the homepage reads counts only. Focused synthetic tests. See [bills](modules/bills.md). | Owner has not yet confirmed using it on desktop and phone. The question about unlikely amounts and dates was added after that release, on 25 December 2026, and has synthetic tests only. |
| Notes/journal | Encrypted envelope, scoped note routes/storage, device host and synthetic fixture paths. | Independent admission, device key custody, recovery, actual hosted operation. |
| Finance/vault | Connected finance panel, ledger/commitment/receipt code and synthetic tests. | Step-up, independent authority, retention/recovery, appropriate field encryption/custody; general vault and live bank imports not accepted. |
| Automation | Shared transitions, scheduled admission/storage/dispatcher, inbox, V2 effects and receipt foundations. | Live Cron/provider scheduling, delivery, quotas, recovery and external integrations not enabled. |
| Backup/recovery | Encrypted envelopes, keyring, transfer/reconciliation and synthetic restore tests. | Actual export, independent durable custody and restore/deletion/revocation proof; no daily live backup claim. |
| Entertainment/engineering/career | Link-first category views, approved directory capability. | Dedicated media backlog/recommendations, GitHub analytics, career and other sync are planned. |

## Release evidence

- [50594632989](https://github.com/AdityaSreevatsaK/Personal-Command-Centre/actions/runs/50594632989): first assembled disabled release faf5232c; immutable build and provider postflight passed.
- [50604544957](https://github.com/AdityaSreevatsaK/Personal-Command-Centre/actions/runs/50604544957): updated release 2750caa7 deployed disabled; gate, build, validate-package, deploy passed; PCC_DISABLED_DEPLOYMENT_VERIFIED at 08:57:54 UTC.
- [PR30](https://github.com/AdityaSreevatsaK/Personal-Command-Centre/pull/30) merged d6e0728f after that deployment; not part of deployed artifact. [PR31](https://github.com/AdityaSreevatsaK/Personal-Command-Centre/pull/31) merged cac179a5 after focused 50605693785 and required 50605673606/50605673560 passed; not part of the deployed artifact.
- [PR29](https://github.com/AdityaSreevatsaK/Personal-Command-Centre/pull/29) removed three obsolete default-branch workflows (eight to five). Historical entries/evidence retained. Not proof sidebar is fully clean.
- Remote auth/scope baseline was provisioned; 0003–0005 are source migrations, not verified remote applications. Current authority/session revocation and access must be verified independently of deployment.

## Priorities and acceptance

1. Complete reviewed PCC-specific public CIMD/PKCE registration correction and validate exact callback/metadata reachability; retain the short-lived synthetic base lease, actual scoped sign-in/dashboard and safe teardown. Do not redeploy unchanged code merely to repeat proof.
2. Actual same-primary task/goal CRUD and retained receipt across reload, with independent authority and recovery; then non-sensitive bounded migration. Apply exact additive schema only after remote migration/recovery review.
3. Actual lawful live public intelligence acquisition, independent issuer and durable receipt/readback.
4. Health synchronisation next, with consent/retention and source rights; Android deferred until browser milestones. Later protected finance/documents, richer analytics, media/engineering/career, notifications and backups.

No owner-visible milestone in this sequence has yet been fully verified. Avoid further detached compatibility increments in place of mounting the real provider. Use [acceptance gates](operations/ACCEPTANCE.md) and [security](security/BOUNDARIES.md); update this page when new evidence changes the status.


## Pages migration candidate

The existing protected owner-only application is being adapted to a replacement Cloudflare Pages advanced-mode target. The source candidate reuses existing authentication, D1, React build and zero-cost controls; no schema change, domain grants or new auth provider. No production Pages deployment or provider acceptance is claimed. Existing Worker deployment retained disabled for rollback. Pages activation requires exact reviewed production project and release, all-request routing, fail-closed quota setting and production-only existing bindings. No repeated Worker OAuth attempts.


## Dashboard recovery candidate | 21 December 2026
Owner reported actual signed-in Pages shell blocked on unavailable preferences. Source now renders styled authenticated overview independently of preference availability, uses presentation-only defaults and explicitly labels unavailable modules; retains current session/authority and read-only preference controls. Preference GET accepts matching weak or missing ETag with exact revision in validated body; no storage/auth change or persistent fake values. Actual cause of production preference failure remains unverified. Required CI adds real Chromium built-app regression with the existing signed synthetic Pages-equivalent fixture and persistent SQLite, not merely API tests. Actual module integration/CRUD/news still need independently admitted production provider composition; no grants fabricated. No deployment/configuration changes made.


## Functional integration candidate | 21 December 2026
The styled dashboard and persistent preference read are verified by the owner on the existing Pages deployment. This candidate integrates the ordinary task/goal primary-authoritative route, explicit optional Pages policy binding, existing canonical captured-command transaction and original receipt, migration-recovery UI, independently guarded Gateway directory route, and held public briefing job with one-use scheduled reservation. The proposed primary-only ordinary task/goal model deliberately does not independently detect consistent primary rollback; it remains decision-gated and disabled without a separate reviewed policy and empty-domain onboarding. Migration remains separately gated. Gateway directory requires a genuine independent provider, not the ordinary task policy. Held NIST job/scheduled reservation requires independently retained custody and quota, not a general live news or Cron claim. No production schema, secret, authentication, provider, real record or infrastructure change has been applied. General public-news and derived due reminders are separate pending specialist composition. No production module acceptance is claimed. Existing independent safeguards for sensitive data and recovery remain.


## Approved functional MVP integration
The owner has approved bounded ordinary non-sensitive D1 authoritative task/goal and gateway storage, derived read-only reminders, and reconstructible public metadata. The new candidate combines the real ordinary productivity provider, optional explicitly configured due reminder projection, existing notification UI, and opt-in public metadata cache with UN Geneva official RSS and arXiv AI descriptive metadata. Public news coverage is partial, calendar unavailable until source admission, and no scheduled push delivery is claimed. The Pages adapter passes only the exact explicit optional domain policies and the existing auth bindings. Synthetic signed Pages and built Chromium acceptance cover CRUD/reload and original-receipt recovery; actual deployment and owner verification remain pending. Ordinary primary rollback limitation, restore quarantine, no automatic replay, separate sensitive-domain guarantees and separate migration admission remain. No changes to live auth, D1 configuration, secrets or infrastructure. Gateway independent route is integrated but its ordinary primary policy is still a separate implementation dependency.

## Links, Wellness graphs and planner form (source only until released)

Views, tabs and pills are real links with their own addresses, plus weather and credits pages. The steps graph shows its period average. Weight, blood sugar and blood pressure graphs show the latest reading and only real readings, and sugar and pressure add their average beneath, with aligned dates and one blood sugar graph. Private reads tolerate D1 clock lag and Wellness reads retry. Quick capture shows every field, a due time can always be chosen, and pickers close on an outside click or Escape. The main Wellness screen holds only the period, logging a reading and the four graphs, each with one line under it; weight, target weight, Target streak and Momentum streak stay in the left margin and the person's name shows on the right while scrolling, or both share one slim line where the margins are too narrow. The entries, logged readings, step streaks and stretches have a screen of their own, as do the height, targets and CSV import, and a doctor visit page prints the chosen dates. The steps graph counts the days at or above 10,000, 15,000 and 20,000 steps and shades the areas between them. The Wellness forms ask before saving a value that looks like a typing slip, and the CSV preview lists such values.
