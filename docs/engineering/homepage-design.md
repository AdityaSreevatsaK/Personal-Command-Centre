# Personalised homepage

Design source: Taiyous-Shared-Core 21780423, apps/hub/src/App.tsx and styles.css (central brand, warm gold ornament, direct accessible destinations); Novel Library 606a238f (existing exact eight palettes), existing private planner type scale. No media artwork, copied private data, remote fonts or new packages. Radix primitives (unstyled accessible controls), shadcn/ui (MIT local code ownership), Mantine (MIT component library) assessed from official documentation. Native dialog, semantic buttons and existing shared CSS suffice for this increment, so no dependency or lock changes.

Neutral time-aware greeting until the authenticated contract explicitly carries an approved display name; fixed Asia/Kolkata date and time, local-only clock. No network polling. Visible homepage attention and daily priorities use the existing guarded complete reminder scan, one descriptive GET, no new admission, no fabricated totals. Strict typed summary decoder and bounded four-item deadline and milestone buckets. Missing/failed/old-day summary remains unavailable. Initial budget at most eight reads: two bootstrap, three preference, three visible priority summary; S07 exact /me revalidation checks same CSRF/expiry/capabilities/grant before and after each operation, server guards unchanged. No completed auth cache. S05 exact shared IST deadline and goal milestone projection consumed, no invented milestone date. Notifications remain derived deadlines, not delivery receipts. Only admitted routes displayed; no health activation by this change. Route-specific fixed tab titles, a right-hand navigation drawer, and a non-modal header appearance popover. Hover/focus previews are local; one direct choice commits through existing CAS, or saves a same-base variant locally. Dismissal restores saved appearance and a failed CAS rolls back. Variants device-local, base theme and density durable. Pending/failure remains honest.

Existing endpoint paths retained; shared typed operation names and getDailyPriorities added. Broader compatible aliases and read-clock diagnostic/witness remain separate reviewed changes. Existing reminder scan, release policy, DB and OAuth unchanged. Actual production signed read acceptance and responsive browser verification required.

Homepage items open their own view. Each card or row has one real link stretched over it, with any other link or control kept above it. Calendar events, in Week ahead and under Today's priorities, open the Calendar page. A day in Week ahead opens in the planner, which also lists that day's events and upcoming repeats. The weather card opens `/weather`. A focused planner view reads every task and goal page, so it costs more reads than the ordinary planner page. Headlines and application tiles still open their own sites. The sunrise time has no view of its own and is not a link.

Addresses are real paths, changed with the History API and parsed strictly by `workspace-navigation.ts`:

| Path | Shows |
| --- | --- |
| `/` | Overview |
| `/news`, `/news/<desk>` | All desks or one desk (`karnataka`, `national`, `international`, `politics`, `economy`, `technology`, `ai-ml`, `sport`) |
| `/festivals`, `/festivals/<list>`, `/festivals/day/<date>` | Festival list (`major`, `hindu`, `other`, `holidays`, `all`) or one date |
| `/calendar` | The owner's Google Calendar events, read only |
| `/planner`, `/planner/tasks`, `/planner/goals`, each optionally `/open` or `/complete` | Planner list |
| `/planner/today`, `/planner/day/<date>`, `/planner/task/<id>`, `/planner/goal/<id>` | Focused planner view |
| `/wellness/<profile>`, `/wellness/<profile>/<7-days, 30-days or 90-days>`, `/wellness/<profile>/medical` | One profile |
| `/wellness-doctor` | Doctor visit page. It never names the profile, because browsers print the address |
| `/applications`, `/applications/<view>`, `/applications/category/<id>`, `/applications/<view>/category/<id>` | Application view (`favourites`, `recent`, `entertainment`, `engineering`) and category |
| `/weather`, `/credits`, `/notifications`, `/finance`, `/notes`, `/prompts`, `/bills` | That page |

Paths carry record ids, dates and filter names. The one exception is `<profile>`, a slug made at run time from the Wellness profile name, at the owner's request: it therefore appears in browser history and in the request address the host receives. Search text, tags and record content never go in an address. Old `#/` links are rewritten to paths, and unknown addresses go to the Overview.

Anything that shows another view is a real link, so it can be opened in a new tab or window; a plain click changes the view without a reload, and controls that only act stay buttons. Tabs and pills use `ViewLink`, which marks the selected one with `aria-current`, so a style for those buttons must also cover `a.ws-view`. Dropdowns cannot offer links.

Inner pages: the header shows only the Taiyou Home link. A Back link above the page content returns to the previous in-app page, or to the homepage when the page was opened directly. The page name remains a level-one heading, visually hidden where the page already shows its own.


Follow-on: optional validated owner-scoped presentation configuration supplied through the existing signed session-scope response only. No public identity or new GET, no local persistent name cache. Missing/malformed/foreign scope remains neutral. Production binding must be permitted by exact reviewed release control before provisioning. Footer uses the IST year. Calendar sources are deduplicated by exact URL with per-row numbered references.

Festivals and Calendar are separate pages, at the owner's request: Festivals shows only the reviewed festival dates, and Calendar only the owner's Google Calendar events. In code, the id `calendar` belongs to Festivals and `google-calendar` to Calendar.

Other signed-in screens (Planner, News, Festivals, Calendar, Applications, Notifications, Finance and navigation) reuse the homepage tokens through `workspace-screens.css` and their module stylesheets: one heading style, shared panel radius per density, no card-inside-card page wrapper, and panel-style loading, empty and failure states. The generic `.pcc-workspace button` rule outranks single-class module button styles, so primary and selected states need the `.pcc-workspace` prefix. The generic hover rule outranks even those, so it may only lay a translucent wash (`background-image`), never set a background colour. Text fields take their edge from `--line`, not the decorative `--border`.

The greeting follows the IST clock: Good night from midnight, Good morning from 5 am, Good afternoon from noon and Good evening from 5 pm. It stays on one line at every width: its size follows the width of its column and an estimate of the text length, so a very long name gets small type rather than a second line. From sunrise to sunset the sun follows the same arc as the moon, pale when high and orange near the horizon, and passes behind a copy of the scenery clipped to its ridge. The veil that darkens the photo behind the greeting lies under the sun, so the sun is equally bright on both sides; the words carry their own shade above it, which only darkens anything brighter than itself. Text over the sun or its glow is held at 4.5:1 or better, and the large greeting at 3:1 or better.

From 1061 px the cards below the menu stand in two columns that stack on their own: Today's priorities, the evening close, milestones and News on the left, and weather, Week ahead and festivals on the right. Each card is as tall as its content, so a long list of tasks never stretches the weather or the week. The columns still end together where they can: on a light day the News lead picture and rows take up the difference, and on a full one the festival picture does, up to 700 px. In the narrow column Week ahead is a list of the days that hold something. Narrower screens have one column, with the festivals after News. `DailyOverview.tsx` moves that card in the page itself, so the reading and Tab order always match what is seen; its width and the one in `workspace-home.css` must stay the same.

From 5 am to noon IST the News briefing card is the morning brief (`MorningBrief.tsx`, rules in `morning-brief.ts`): the weather now and later, the first calendar event, what to start with, the News briefing's own headlines, then "That's all for today" with Done. It uses only what the homepage has already read, and says nothing that is not in that data. While it is open, the banner's Next line links to it. It appears whole once its parts have answered, or after three seconds; a part that is late or failed says so in its own row, and one that is not set up is left out. Done or Skip brings back the News briefing, with a button to open the brief again until noon. Only the date is kept, in this browser. What to start with is the task chosen in last night's close, while it is still open and due, and otherwise the first of Today's priorities. The brief shares the lookup that Today's priorities makes for that task, so it adds no request, and its row says it is checking until that lookup answers.

Routine loading is silent. The banner line is empty, with its height kept, until the first planner answer; a value already held is shown as normal while it is checked again. Only a failed update, or a retry still unanswered three seconds after a failure (at once after a timeout), adds the "as of" note or says the planner cannot be reached. The saved-preferences bar pushes the page down, so it appears only after ten seconds or a failure. Both messages then stay until the read succeeds. Before the homepage, the session check is put into words only after two seconds, or at once when the owner asks for it.

The rest of the homepage follows the same rule. While a card has nothing to show yet, it holds a still block with no words (screen readers get `aria-busy` and one hidden "Loading"), then its content once. Failures, and retries that last as above, are explained inside that block or below the content, with their retry buttons; a check the owner asks for says so at once. By card:

- Today's priorities: a held list stays while it is checked again. The card keeps its own height apart from its column's, so its events and the add-task box do not move when milestones arrive below it.
- Bills line: one line under Today's priorities, counts only, never a name or amount. It is read once, after the planner summary, and is absent when nothing is due, the read fails or bills are not set up. See [bills](../modules/bills.md#homepage-line).
- Calendar events: a first failed read counts as still loading until it is worth mentioning.
- Week ahead: the seven day boxes are the placeholder and always stay. As a list, only today is there until the rest arrive. They fill once the planner, festivals and calendar have all answered, waiting at most three seconds for the last two after the planner. "Nothing is due" needs an answer from every source.
- News: the page's own first fetch is explained after three seconds. A failed update is noted below the stories.
- Your apps: the invitation to add one appears only for a directory that was read and is empty. A tile stays blank until the icons have answered or failed, then shows its picture or its letter.
- Festivals: its placeholder shows only until the first answer. With no festivals to show it goes.
- Weather: the same rule, kept in `modules/weather`.

`home-loading.ts` keeps each finished card's height in session storage (numbers only, per tab and window width), so a refresh reserves the real size; a first visit uses the estimates in `home-loading.css`.

The path is a 45 degree arc from 4% to 96% of the banner (6% to 94% at 900 px and below). Its height follows the banner width, never the banner height, so it stays flat at every size; its horizon is the same all day. The next task and the clock sit top right (the next task under the greeting at 900 px and below) so neither the sun nor the moon passes under them.

The week shows seven separate day boxes with no column dividers, or one box under another where it has less than 820 px. Weekends have a tint and a warm frame; Today has a heavier accent frame and a filled label, and keeps the weekend tint when both apply. Boundaries that carry meaning use `--line` and `--weekend-line`, held at 3:1 or better against the panel, and text at 4.5:1 or better in every palette (checked in `tests/homepage-sky.test.cjs`). There is no in-app contrast setting: the device's `prefers-contrast: more` and forced-colours settings are honoured.

With a mouse, whatever is clicked as a whole rises on hover: tiles by 5 px, the wide homepage cards by 3 px and buttons by 2 px (`hover-lift.css`). Text links, list rows, calendar days, menu entries and chart controls stay still, as does everything on touch screens and with reduced motion. A new tile needs its selector in two places there: the lift, and the cover that keeps the link under a pointer resting on its bottom edge.

Today's priorities can tick a task off, with Undo. The change is the planner's own guarded write (`task-actions.ts`): it carries the revision shown, is sent once, and one that gets no receipt is looked up, never repeated. Nothing else is sent meanwhile. Finished tasks keep their place, struck through, for the rest of the day, here and in Week ahead. No completion time is stored, so "Done 11:18 AM" is the time of the task's last change. Goals are changed in the planner only.

- Repeating tasks: a tick moves the task to its next date, so Undo puts the old date back, and only while the planner still holds exactly what the tick left. Doing so restarts the stored schedule on that date, so a tick is offered only when every later date stays the same (`task-moves.ts`). A monthly task whose 31st was held to a shorter month, and the last date of a series, are finished in the planner instead, and the row says so. The struck-through row of a repeat lasts until the page is reloaded; its next date is already saved.
- The reply has two forms. The page asks for the second, with revisions and the tasks finished today, through the `X-PCC-Daily-Priorities` header. Without the header the first form is sent unchanged, so a tab left open across the release keeps working; an older server ignores the header, and the page then shows its list without ticks. Neither case is an error.
- "All done" needs a reply with nothing open in its totals, which count goals and the tasks the list leaves out.
- "Carried over" is said on the homepage for what the planner calls overdue, and only for an earlier day. An item due earlier today is still today's.
- When the last task of the day is ticked here, the card shows one warm light for a few seconds: behind the words, once a day, still with reduced motion. Only the date it was last shown is kept, on the device (`pcc.home.light.v1`).

From 8 pm IST the page offers to close the day, in its own card under the priorities. It never opens by itself, and every step can be skipped.

- It reads the whole open list, not the few in the summary. Only a task the owner chose for is changed: Tomorrow and Pick a day replace its one date, Later clears it, Drop deletes it with an Undo. Every other field is kept, and the old date is shown before it is replaced.
- Choices are sent only on Save, one at a time. The first change that is refused or not confirmed stops the rest. An unconfirmed one is looked up, never sent again, and the other choices are kept.
- A task changed or deleted in another tab or device is not sent either. The list is read again and shows what the planner has, and the choice is kept if the task is still left over.
- A repeating task always needs a date, so it has no Later, and it is not moved when that would change its later dates.
- The device keeps ids, dates and choices for the evening, never a title (`pcc.home.evening.v1`). Another day's choices are forgotten.
- The first task chosen for tomorrow leads Today's priorities that day if it is still open. Another device does not know of it.

## Sign-in page

`apps/api/src/core/sign-in-page.ts` draws the homepage's sky and mountains in CSS and SVG. The Worker picks dawn, day, dusk or night and the greeting with `packages/shared-core/day-phase.ts`, which the homepage uses too, so a change there moves both. The page never shows a name. The same design carries "Sign-in is not configured", "Sign-in did not work" and "Workspace access unavailable", and with larger words and button (`.link`) every `/join` page of [a second trusted computer](../security/BOUNDARIES.md#a-second-trusted-computer), whose fixed text is in `remembered-http.ts`. Text is 4.5:1 or better in all four skies; check short, narrow and tablet windows after any colour or wording change, because the words then sit over a brighter part of the sky. The browser journey recognises the page by its `.entry` element.
