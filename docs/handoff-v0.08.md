# Architect handoff: v0.06 done, v0.08 next

Written by the architect on 2026-12-10 at the close of v0.06, for the architect session that works
v0.08. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this file
holds the state and the working knowledge that neither records. The earlier handoffs,
[handoff-v0.06.md](handoff-v0.06.md), [handoff-v0.05.md](handoff-v0.05.md),
[handoff-v0.03.md](handoff-v0.03.md) and [handoff-v0.02.md](handoff-v0.02.md), still hold working
knowledge and SHOULD be read with this one.

RFC 2119 keywords; the capitals are load-bearing.

## v0.08 laid out, 2026-12-11

Terry said go on v0.08 on 2026-12-11 and settled the "Starting v0.08" questions below one at a
time, in the architect's session. Epic card #9 records the decisions, and stories #62, #71 and #72
to #80 hold the work. This section supersedes the rest of the file wherever they differ.

- **The export is a new dated resource on the server** (Terry chose it over the architect's
  proposed browser download), so that a script can call it: API date `2026-12-12`, with
  `GET .../export` as JSON and `GET .../export/flights.csv` and `.../export/pqp-activity.csv`, and
  an `/export` page. `2026-12-11` is retired (#77).
- **An unattended script can call it too** (Terry chose this over his own sign-in only). An Access
  service token, which Terry creates (#72), reaches the export's paths only: Access lets it
  through on them alone (#76), and the Worker, which refuses every service token today, admits it
  on `GET` and `HEAD` of the export alone (#79). AGENTS.md's privacy section holds the rules for
  its secret.
- **Backups: the Worker's own cron writes every table to the private R2 bucket
  `mileage-dollar-tracker-backups` once a day and keeps the last 90** (#75), and every page's
  footer shows the latest backup's date. A dispatched workflow restores the latest to a scratch
  D1 database, compares checksums and fails on a backup more than 2 days old (#78). D1's Time
  Travel stays the 30-day undo; it restores only in place. No GitHub schedule is needed, so
  AGENTS.md's rule that a workflow using the token runs only on a push to `main` or a dispatch
  is unchanged.
- **On a phone, only `/pace` and `/years` need to work** (Terry chose this over laying out every
  page). The lists, forms and import stay desktop pages until after v1.0, in the README's After
  v1.0 table, and CI fails if `/pace` or `/years` scrolls sideways at 402 by 874 in WebKit (#74).
- **#62, #71 and the import's partner-flight note nit (#73) joined the epic.** #71 MUST be
  deployed before #77 retires `2026-12-11`, so that a stale tab's first write says the app was
  updated rather than that its row is gone.
- **The turns:** T01 #62, #72 (Terry), #73, #74; T02 #71, #75, #76; T03 #77, #78; T04 #79; T05
  #80, Terry's check, the epic's last story. #75 is the riskiest code story, because SvelteKit's
  Cloudflare adapter has to export a `scheduled` handler, and its card says to stop and report if
  it cannot.
- **One dev lead for the epic, "MDT v0.08 dev lead (EC2)", at Opus/high**, started by the
  architect on 2026-12-11.

## v0.08 approved, 2026-12-12

Terry approved epic #9 and all its stories on 2026-12-12; every card is in Completed.

### Before his approval

Every story, #62, #71 and #72 to #80, and epic #9 are in Ready For Review, waiting for Terry to
move them to Completed. On 2026-12-12 the first cron backup ran at 9:17 UTC, the restore drill
passed twice (runs 48979118872 and 48980451211), and Terry's check (#80) passed all five steps.
Card #9 holds the epic's report. The next epic MUST NOT be laid out until Terry says so.

## Where v0.08 stood at the end of 2026-12-11

RFC 2119 keywords; the capitals are load-bearing.

- **Done and in Ready For Review:** #62 (PR #56), #71 (PR #58), #72 (Terry), #73 (PR #55), #74
  (PR #57), #76 (PR #61, Provision run 48783689387), #77 (PR #60, API `2026-12-12` live) and #79
  (PR #62, export check run 48793033134 and Terry's signed-in step both passed; no cookie clash).
- **#75, the daily backup (PR #59, merged as c979002 and deployed at 8:02am EST), stays In
  Progress** until the first cron, at 9:17 UTC on 2026-12-12, writes a backup. The deploy log does
  not show the cron trigger being set, so that backup is the check. The architect MUST confirm it
  from the footer or the bucket's object names before moving #75, and if no backup appears, MUST
  treat the trigger as unset and look there first.
- **#78, the restore drill (PR #63), is merged as 92fb330 and not yet run.** Its loader POSTs the
  rows to D1's query API from memory, as the architect ruled, after the first review found them
  reaching npm's debug log through `npx`. It MUST NOT be dispatched until the first cron backup
  exists; then the architect dispatches `restore-drill.yml` from `main`, reads its log, and moves
  #78 to Ready For Review if it passes. Card #78's comment 3d0964fa holds the dev lead's notes.
- **#79's cleanup (PR #64) is merged as aeca549:** a corrected `access.spec.ts` case, and
  `check-export-access.js` no longer prints a fetch error's text, which on Node 26 could have
  quoted a malformed Client Secret. The architect checked that the one Provision run that used it,
  48783689387, printed no such line. The mTLS rule is in the README (9dbf4a3).
- **The epic report's facts** (turns, PRs, merge commits, peak subagents) are card #9's comment
  aef78ce7, from the dev lead. The report itself waits for #75, #78 and #80.
- **The host was stopped for the night** at Terry's request, after the dev lead reported nothing
  open. The dev lead's session ends with it; tomorrow's architect MAY start a new one if work
  remains beyond #80.
- **Backlog card #82** (not in the epic): Provision logs "Updated" for the main Access application
  and owner policy even when nothing changed, because v0.01's step always PUTs them.
- **Left after those:** #80, Terry's check of the epic, which the architect walks him through one
  step per turn.

## Where things stand

- **v0.06, Pace and projection, is done and closed.** Terry passed every step of his check (#68)
  on his iPhone and PC on 2026-12-10, and moved epic #7 and stories #65 to #70 to Completed the
  same day. The dev lead's epic report and its addendum are comments on #7, with the peak subagents
  per turn: T01 2, T02 1, T03 2, T04 0.
- **v0.07, Booked flights, was folded into v0.06** on 2026-12-10. Card #8 is archived, and the
  version number v0.07 is not reused, as v0.04 was not. **v0.08, Export and polish, epic card #9,
  is next.**
- **`main` is at the commit that adds this file**, with no open PRs, at schema version 6 and API
  date `2026-12-11`. Every deploy of v0.06 passed.
- **The v0.06 dev lead is archived**, and on Terry's yes the architect removed its worktree, which
  the archive had left on disk, and every local branch but `main`: each was either no commits ahead
  of `main` or the head of a squash-merged PR. The host has only `main` checked out, and its disk
  was 43% full.
- **Backlog after v0.06:** #71 (a write to a retired API date says the row is gone), #62 (one shared
  API client for the pages; #71 MAY ride along), #63 (single-page app, after v1.0), #40 with the
  README's After v1.0 table, and a wording nit recorded on #68: the import's partner-flight note
  shows under "New PQP activity (0)" when the partner flight is a duplicate.

## What v0.06 built

| Piece | Where |
|---|---|
| The pace: a pure function of a year's report and its latest flight, in integer tenths, rounding toward "behind" | `src/lib/pace.ts`, called by `yearReport` in `src/lib/year-standing.ts` |
| An additive `pace` field on each year of the years API, under the same date | `src/lib/server/years.ts` |
| `/pace`, first in the navigation, which `/` redirects to with 307 | `src/routes/pace/`, `src/lib/pace-display.ts`, `src/lib/server/pace-years.ts`, `src/routes/+server.ts` |
| United-operated flights as check marks, inline SVG, WCAG AAA contrast, filled against outlined | `src/lib/components/FlightChecks.svelte` |
| The import corrects a saved flight whose posted PQP or PQF differs, guarded inside the import's D1 batch | `src/lib/import-preview.ts`, `src/lib/flight-import.ts`, `src/lib/server/flights.ts`, the import endpoint and page |
| A tab picks up a new deploy: a five-minute version poll, a notice with a Reload button, and a full load on the next link | `src/lib/new-version.ts`, `src/lib/components/NewVersionNotice.svelte`, `src/routes/+layout.svelte`, `vite.config.ts` |

## Decisions made during v0.06 that bind v0.08

All by Terry on 2026-12-10.

- **The pace is the landing page.** `/` redirects to `/pace`, still with 307.
- **"On pace" needs the projected year-end to be at least 120% of the threshold.** Anything less
  reads "Behind pace: book more travel".
- **"Today" stays the UTC date on the Worker.**
- **Looks MAY come before v1.0 when Terry asks for them**, as he did for the check marks. Otherwise
  AGENTS.md's rule holds: visual design waits until after v1.0.
- **Terry's real values MUST NOT go on a board card**, as AGENTS.md now says, because subagents copy
  a card into code and PRs. A real count did, in #69, and reached PR #53 before review caught it.
  Terry chose to leave the old PR body revision and the force-pushed commit on GitHub.

## Starting v0.08

Card #9 and the README's v0.08 row are the plan: CSV and JSON export of all data, D1 backups
confirmed restorable, and a layout that works on a phone. Its stories MUST NOT be laid out until
Terry says so. These are the questions the first turn SHOULD settle with him, one at a time:

- **What the export holds and how it is fetched.** All flights and all PQP activity, as CSV and as
  JSON. A new export resource is a new method, so it needs a new API date under the README's API
  rule; a download built in the browser from the existing `GET` resources needs none. The architect
  SHOULD propose the browser route unless Terry wants the export scriptable.
- **How a backup is proven restorable.** D1's Time Travel restores to a point within its window,
  and an export to a scratch database proves the data round-trips. Anything that needs the
  Cloudflare token MUST run in GitHub Actions on `main`, per AGENTS.md, so a restore drill is a
  dispatched workflow, and its scratch database MUST NOT be the production one.
- **What "works on a phone" means beyond `/pace`.** `/pace` and `/years` already fit 402 CSS pixels;
  the flight list and the activity list are tables that scroll sideways, which Terry's screenshots
  of 2026-12-10 show. The epic SHOULD decide per page what a phone shows, and it is function, not
  looks (AGENTS.md).
- **Whether #71 and #62 join.** Both are small and touch the pages' API clients.

## Working knowledge for the next architect

Everything under this heading in the earlier handoffs still holds. These are new:

- **Sessions are titled `MDT <role> (<machine>)`** (AGENTS.md). The architect is "MDT Architect
  (EC2)"; a brief MUST name a peer by its current title.
- **Read every PR's diff before merging, and grep it for Terry's values.** The dev lead's report
  that PR #53 was clean arrived before the rewrite had landed; the architect's own grep found the
  old head still there.
- **An open tab keeps the app it loaded.** Before #70 that meant a hard reload after each deploy;
  since #70 the tab notices within five minutes or on refocus, and the next link loads the new
  version. A demo step on a just-deployed page SHOULD still start with a reload.
- **A deploy to test against is one docs-only push to `main`**, because every push deploys. #68's
  step 9 used one.
- **The host cannot open the deployed app**, because of Access, so Terry's screenshots are the only
  rendered check. Each demo step SHOULD say what he should see before he clicks.
- **The keeper relays Terry's board moves** by cross-session message. Check the board before acting
  on one, as for #7's approval.
