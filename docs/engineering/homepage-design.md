# Personalised homepage

Design source: Taiyous-Shared-Core 21780423, apps/hub/src/App.tsx and styles.css (central brand, warm gold ornament, direct accessible destinations); Novel Library 606a238f (existing exact eight palettes), existing private planner type scale. No media artwork, copied private data, remote fonts or new packages. Radix primitives (unstyled accessible controls), shadcn/ui (MIT local code ownership), Mantine (MIT component library) assessed from official documentation. Native dialog, semantic buttons and existing shared CSS suffice for this increment, so no dependency or lock changes.

Neutral time-aware greeting until the authenticated contract explicitly carries an approved display name; fixed Asia/Kolkata date and time, local-only clock. No network polling. Visible homepage attention and daily priorities use the existing guarded complete reminder scan, one descriptive GET, no new admission, no fabricated totals. Strict typed summary decoder; deadlines are listed for seven days (see [What’s due?](#whats-due)). Missing/failed/old-day summary remains unavailable. Initial budget at most eight reads: two bootstrap, three preference, three visible priority summary; S07 exact /me revalidation checks same CSRF/expiry/capabilities/grant before and after each operation, server guards unchanged. No completed auth cache. S05 exact shared IST deadline and goal milestone projection consumed, no invented milestone date. Notifications remain derived deadlines, not delivery receipts. Only admitted routes displayed; no health activation by this change. Route-specific fixed tab titles, a right-hand navigation drawer, and a non-modal header appearance popover. Hover/focus previews are local; one direct choice commits through existing CAS, or saves a same-base variant locally. Dismissal restores saved appearance and a failed CAS rolls back. Variants device-local, base theme and density durable. Pending/failure remains honest.

Existing endpoint paths retained; shared typed operation names and getDailyPriorities added. Broader compatible aliases and read-clock diagnostic/witness remain separate reviewed changes. Existing reminder scan, release policy, DB and OAuth unchanged. Actual production signed read acceptance and responsive browser verification required.

Homepage items open their own view. Each card or row has one real link stretched over it, with any other link or control kept above it. Calendar events in "What’s due?" open the Calendar page; a task, goal, repeat or festival there opens itself. The weather card opens `/weather`. A focused planner view reads every task and goal page, so it costs more reads than the ordinary planner page. Headlines and application tiles still open their own sites. The sunrise time has no view of its own and is not a link.

Addresses are real paths, changed with the History API and parsed strictly by `workspace-navigation.ts`:

| Path | Shows |
| --- | --- |
| `/` | Overview |
| `/news`, `/news/<desk>` | All desks or one desk (`karnataka`, `national`, `international`, `politics`, `economy`, `technology`, `ai-ml`, `sport`) |
| `/festivals`, `/festivals/<list>`, `/festivals/day/<date>` | Festival list (`hindu`, `major`, `other`, `holidays`, `all`) or one date. Without a list, `hindu` |
| `/calendar` | The owner's Google Calendar events, read only |
| `/planner`, `/planner/tasks`, `/planner/goals`, each optionally `/open` or `/complete` | Planner list |
| `/planner/today`, `/planner/day/<date>`, `/planner/task/<id>`, `/planner/goal/<id>` | Focused planner view |
| `/wellness/<profile>`, `/wellness/<profile>/<7-days, 30-days or 90-days>`, `/wellness/<profile>/medical`, `/wellness/<profile>/entries`, `/wellness/<profile>/entries/<7-days, 30-days or 90-days>`, `/wellness/<profile>/setup` | One profile |
| `/wellness-doctor` | Doctor visit page. It never names the profile, because browsers print the address |
| `/applications`, `/applications/<view>`, `/applications/category/<id>`, `/applications/<view>/category/<id>` | Application view (`favourites`, `recent`, `entertainment`, `engineering`) and category |
| `/prompts/<id>`, `/prompts/<id>/edit`, `/prompts/new` | One prompt, its form, or the form for a new one. An id that is not there says so |
| `/weather`, `/credits`, `/notifications`, `/finance`, `/notes`, `/prompts`, `/bills` | That page |

Paths carry record ids, dates and filter names. The one exception is `<profile>`, a slug made at run time from the Wellness profile name, at the owner's request: it therefore appears in browser history and in the request address the host receives. Search text, tags and record content never go in an address. Old `#/` links are rewritten to paths, and unknown addresses go to the Overview.

Anything that shows another view is a real link, so it can be opened in a new tab or window; a plain click changes the view without a reload, and controls that only act stay buttons. Tabs and pills use `ViewLink`, which marks the selected one with `aria-current`, so a style for those buttons must also cover `a.ws-view`. Dropdowns cannot offer links.

Inner pages: the header shows only the Taiyou Home link. A Back link above the page content returns to the previous screen in one press, however many tabs, filters, people, periods, days or items were chosen since, and that screen opens as it was left. It goes to the homepage when there is no earlier screen, or when the browser has already dropped it from a very long history. The browser's own Back and Forward still step through each choice. The page name remains a level-one heading, visually hidden where the page already shows its own.


Follow-on: optional validated owner-scoped presentation configuration supplied through the existing signed session-scope response only. No public identity or new GET, no local persistent name cache. Missing/malformed/foreign scope remains neutral. Production binding must be permitted by exact reviewed release control before provisioning. Footer uses the IST year. Calendar sources are deduplicated by exact URL with per-row numbered references.

Festivals and Calendar are separate pages, at the owner's request: Festivals shows only the reviewed festival dates, and Calendar only the owner's Google Calendar events. A government leave row with the date and shown name of a festival is one row with it, which keeps the festival's description, says it is a holiday and names both sources (`withLeave` in `festival-year-model.ts`). In code, the id `calendar` belongs to Festivals and `google-calendar` to Calendar.

Other signed-in screens (Planner, News, Festivals, Calendar, Applications, Notifications, Finance and navigation) reuse the homepage tokens through `workspace-screens.css` and their module stylesheets: one heading style, shared panel radius per density, no card-inside-card page wrapper, and panel-style loading, empty and failure states. The generic `.pcc-workspace button` rule outranks single-class module button styles, so primary and selected states need the `.pcc-workspace` prefix. The generic hover rule outranks even those, so it may only lay a translucent wash (`background-image`), never set a background colour. Text fields take their edge from `--line`, not the decorative `--border`.

The greeting follows the IST clock: Good night from midnight, Good morning from 5 am, Good afternoon from noon and Good evening from 5 pm. It stays on one line at every width: its size follows the width of its column and an estimate of the text length, so a very long name gets small type rather than a second line. From sunrise to sunset the sun follows the same arc as the moon, pale when high and orange near the horizon, and passes behind a copy of the scenery clipped to its ridge. The veil that darkens the photo behind the greeting lies under the sun, so the sun is equally bright on both sides; the words carry their own shade above it, which only darkens anything brighter than itself. Text over the sun or its glow is held at 4.5:1 or better, and the large greeting at 3:1 or better.

From 1061 px the cards below the menu stand in two columns that stack on their own: "What’s due?", the evening close and News on the left, and weather, festivals and Your apps on the right. No card changes column, so choosing a tab in "What’s due?" only moves News up or down. The difference between the columns is taken up by the pictures in News and the festival card (up to 700 px). With a long day open the left column is longer. Narrower screens have one column, with the festivals and then Your apps after News. `DailyOverview.tsx` moves those two cards in the page itself, so the reading and Tab order always match what is seen; its width and the one in `workspace-home.css` must stay the same.

Routine loading is silent. The banner line is empty, with its height kept, until the first planner answer; a value already held is shown as normal while it is checked again. Only a failed update, or a retry still unanswered three seconds after a failure (at once after a timeout), adds the "as of" note or says the planner cannot be reached. The saved-preferences bar pushes the page down, so it appears only after ten seconds or a failure. Both messages then stay until the read succeeds. Before the homepage, the session check is put into words only after two seconds, or at once when the owner asks for it.

The rest of the homepage follows the same rule. While a card has nothing to show yet, it holds a still block with no words (screen readers get `aria-busy` and one hidden "Loading"), then its content once. Failures, and retries that last as above, are explained inside that block or below the content, with their retry buttons; a check the owner asks for says so at once. By card:

- "What’s due?": calendar events and festival names stand among the tasks, so the list waits for them at most one second after the planner has answered, and then fills once. After that second, one line under the tabs says that the calendar is still being read; until it has answered, no tab says "0 open" or calls its days free. A held list stays while it is checked again. The card keeps its own height, as it was on Today, apart from its column's, so its events and the add-task box do not move while the rest of the column loads.
- Bills line: one line under "What’s due?", counts only, never a name or amount. It is read once, after the planner summary, and is absent when nothing is due, the read fails or bills are not set up. See [bills](../modules/bills.md#homepage-line).
- Calendar events: a first failed read counts as still loading until it is worth mentioning.
- News: the page's own first fetch is explained after three seconds. A failed update is noted below the stories.
- Your apps: the invitation to add one appears only for a directory that was read and is empty. A tile stays blank until the icons have answered or failed, then shows its picture or its letter.
- Festivals: its placeholder shows only until the first answer. With no festivals to show it goes. No festival is named before it is known which are hidden, for at most three seconds, so a hidden one never flashes up. When every coming one is hidden, the card says so and links to the full list.
- Weather: the same rule, kept in `modules/weather`.

`home-loading.ts` keeps each finished card's height in session storage (numbers only, per tab and window width), so a refresh reserves the real size; a first visit uses the estimates in `home-loading.css`.

The path is a 45 degree arc from 4% to 96% of the banner (6% to 94% at 900 px and below). Its height follows the banner width, never the banner height, so it stays flat at every size; its horizon is the same all day. The next task and the clock sit top right (the next task under the greeting at 900 px and below) so neither the sun nor the moon passes under them.

Boundaries that carry meaning use `--line`, held at 3:1 or better against the panel, and text at 4.5:1 or better in every palette (checked in `tests/homepage-sky.test.cjs`). There is no in-app contrast setting: the device's `prefers-contrast: more` and forced-colours settings are honoured.

With a mouse, whatever is clicked as a whole rises on hover: tiles by 5 px, the wide homepage cards by 3 px and buttons by 2 px (`hover-lift.css`). Text links, list rows, calendar days, menu entries and chart controls stay still, as does everything on touch screens and with reduced motion. A new tile needs its selector in two places there: the lift, and the cover that keeps the link under a pointer resting on its bottom edge.

## What’s due?

The planner card is the one list of the coming days; it replaced Week ahead, at the owner's request. It has three tabs, at the owner's request, by the day in India (`dueGroups` in `home-day.ts`): Today, with whatever is carried over; Tomorrow; and Next 7 days, which is the days after tomorrow up to seven days from today. Each tab starts with its dates; those of Today and Tomorrow open that day in the planner.

- The card opens on Today each time the homepage opens. The chosen tab then stays through refreshes, ticks and added tasks. After a task is added, the confirmation names its tab and nothing switches.
- A tab counts its open tasks and goals. Events are counted instead only where no task is open, so that a day with events never looks free. Today also says how many are carried over, on a phone as a number in a warm mark.
- They are ordinary tabs (`role="tab"`): one Tab stop, then the arrow keys, Home and End. The other panels stay in the page, hidden, so each keeps its own Show more.

- It lists open tasks and goals with a date. An open item has one date, so it is under one tab only. A repeating task ticked today is there twice: finished today, and open on its next date.
- Calendar events stand among the tasks in order of time, with a calendar mark instead of a tick, "Calendar event" and the place. A task without a time is due at the end of its day, so it follows that day's events. An event over several days is listed once, on its first day still ahead, with its last day. The card's other counts are the planner's and leave events out.
- With Google Calendar not connected nothing is said about it. A failed or old read, or events that cannot be shown, is one line under the tabs. If the planner cannot be read, the events are still listed under what is said about it, without task counts and without calling any day free.
- A repeating task stands once more, in a short line without a tick below the tasks of the tab its next date falls in, with how often it repeats. A daily task is therefore named once, not on every day, and Next 7 days left empty by that says that tasks repeat.
- Every reviewed festival and holiday date in the seven days, except the [hidden ones](../modules/feature-tranche.md#festivals-page), is named beside its tab's dates and opens that date. In Next 7 days its own date stands with it.
- A long tab shows five tasks and goals, four events and six repeats, then "Show 9 more, 3 of them events", which opens the rest in place, because no planner page lists several days. Each kind has its own places, so a busy calendar hides no task. Carried-over work never takes every place from what is due today, and the events that ended first give way first.
- A goal's row names its first unfinished milestone and how many are left. This replaced the Next milestones card, which would have repeated the same goals. A milestone has no date of its own.
- Bills stay a line of counts. Their names and dates are encrypted, and only the Bills page reads them.

While the day is closed, the three tabs give way to two tiles side by side, stacked on a phone: Tomorrow, and Next 7 days, which names its dates and says "After tomorrow" (`closedGroups` in `home-day.ts`). Each lists the same rows as its tab, with its count.

- No task is in both: a task of Tomorrow that repeats is not named again in the second tile.
- What today still holds is one quiet line under the tiles, "3 still open from today or earlier", which opens Today in the planner. With nothing left there is no line.
- A new task is for Tomorrow unless another day is chosen. "Open it again" brings the three tabs back, as does the next day.

A task can be ticked off in any tab or tile, with Undo. The box is the planner's green one (`DoneBox.tsx`); its tick stays faint until it is pressed, and priority is said in words, not by its colour. The change is the planner's own guarded write (`task-actions.ts`): it carries the revision shown, is sent once, and one that gets no receipt is looked up, never repeated. Nothing else is sent meanwhile. Finished tasks keep their place, struck through, for the rest of the day. No completion time is stored, so "Done 11:18 AM" is the time of the task's last change. Goals are changed in the planner only.

- Repeating tasks: a tick moves the task to its next date, so Undo puts the old date back, and only while the planner still holds exactly what the tick left. Doing so restarts the stored schedule on that date, so a tick is offered only when every later date stays the same (`task-moves.ts`). A monthly task whose 31st was held to a shorter month, and the last date of a series, are finished in the planner instead, and the row says so. The struck-through row of a repeat lasts until the page is reloaded; its next date is already saved. Until then, for the rest of that day, the next date has no tick here: a second one would take away the finished row, its Undo and its place in the count. The planner can still finish it.
- The reply has three forms, chosen by the `X-PCC-Daily-Priorities` header. The page asks for the third: everything due within seven days, with revisions and the tasks finished today. The second has only the first four of each group, and the first, sent without the header, has no revisions either. Both are still sent as before, so a tab left open across a release keeps working. An older server answers the page with the first form: the list then has no ticks and says how many items it leaves out. If the four end inside Tomorrow, the rest may be due then or later, so Tomorrow ("4+ open") and Next 7 days both say it. None of these is an error.
- "All done" needs a reply with nothing open in its totals, which count goals and the tasks the list leaves out.
- "Carried over" is said on the homepage for what the planner calls overdue, and only for an earlier day. An item due earlier today is still today's.
- When the last task of the day is ticked here, the card shows one warm light for a few seconds: behind the words, once a day, still with reduced motion. Only the date it was last shown is kept, on the device (`pcc.home.light.v1`).

From 8 pm IST the page offers to close the day, in its own card under the priorities. It never opens by itself, and every step can be skipped.

- It reads the whole open list, not the few in the summary. Only a task the owner chose for is changed: Tomorrow and Pick a day replace its one date, Later clears it, Drop deletes it with an Undo. Every other field is kept, and the old date is shown before it is replaced.
- Choices are sent only on Save, one at a time. The first change that is refused or not confirmed stops the rest. An unconfirmed one is looked up, never sent again, and the other choices are kept.
- A task changed or deleted in another tab or device is never overwritten: the server refuses the change. The list is read again and shows what the planner has, and the choice is kept if the task is still left over.
- A repeating task always needs a date, so it has no Later, and it is not moved when that would change its later dates.
- The device keeps ids, dates and choices for the evening, never a title (`pcc.home.evening.v1`). Another day's choices are forgotten.
- "Good night" closes the day at once, unless the owner is signed in and Wellness has no steps for that day for one of its profiles. Then one small form asks for the missing ones only, by the profile's own name (`closing-steps.ts`). "Not now" closes the day without them, also when Wellness cannot be read or a save fails, and a number already saved stays saved.
- Steps go through the Wellness client: its limits, its question about unusual numbers, the month's revision and its check of a lost save. Only an empty place is filled. If the server refuses because the month has changed, the month is read again and the save tried once more; steps that arrived from another device meanwhile are kept and shown. The day asked about is the one the evening began on, also after midnight.
- The server decides who is asked. At present it admits only the owner. For a session that is not the owner's own, its answer must say `remembered: true`, and such a session is never asked. The browser already understands that mark; the server does not send it yet.
- "Open it again" opens the day, not the dialog; its Start button does that.
- The first task chosen for tomorrow leads Today that day if it is still open. Another device does not know of it.

## Sign-in page

The sign-in view and "Sign-in is not configured" (`.home`) centre a large "Taiyou Home" in the sky, with the line and the button on the dark front hill. The page is a grid of three rows: sky, mountains and hill. The sun is placed inside its row and the hill grows with its text, so windows of every size need only two exceptions: wide, short ones get lower mountains, and tall ones put the sun under the name. The line follows the greeting ("Good morning. Sign in to start your day."), except that midnight to 5 am says "Welcome back" instead of the homepage's "Good night". The two message pages (`.noted`) keep their words on the left.

`apps/api/src/core/sign-in-page.ts` draws the homepage's sky and mountains in CSS and SVG. The Worker picks dawn, day, dusk or night and the greeting with `packages/shared-core/day-phase.ts`, which the homepage uses too, so a change there moves both. The page never shows a name. The same design carries "Sign-in is not configured", "Sign-in did not work" and "Workspace access unavailable". Text is 4.5:1 or better in all four skies; check short, narrow and tablet windows after any colour or wording change, because the words then sit over a brighter part of the sky. The browser journey recognises the page by its `.entry` element.
