# Architect handoff: v0.05 done, v0.06 next

Written by the architect on 2026-12-10 at the close of v0.05, for the architect session that works
v0.06. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this file
holds the state and the working knowledge that neither records. The earlier handoffs,
[handoff-v0.05.md](handoff-v0.05.md), [handoff-v0.03.md](handoff-v0.03.md) and
[handoff-v0.02.md](handoff-v0.02.md), still hold working knowledge and SHOULD be read with this one.

RFC 2119 keywords; the capitals are load-bearing.

## v0.06 laid out, 2026-12-10

Terry said go on v0.06 on 2026-12-10 and settled the "Starting v0.06" questions below one at a
time. Epic card #7 records the decisions, and stories #65 to #68 hold the work. This section
supersedes the rest of the file wherever they differ.

- **v0.07 is folded into v0.06**, on the architect's recommendation. Card #8 is archived with a
  comment, as #5 was, and the version number v0.07 is not reused. Its one remaining piece, that a
  re-import corrects a saved flight whose posted PQP or PQF differs, is #66.
- **The pace covers every year that is not over and has thresholds**: the current year, and a later
  year once a flight in it is saved. Silver and Gold are paced on the PQP-only threshold; a tier
  already met is not projected; the four United-operated flights are counted, not paced; and a
  combined PQP and PQF path counts only toward "met". The calculation is a pure function in
  `src/lib/pace.ts`, so tests can check it against past years.
- **"On pace" needs the projected year-end to be at least 120% of the threshold** (Terry chose 20%
  over the architect's proposed 10%). Anything less reads "Behind pace: book more travel".
- **The wording Terry approved:** "As of your latest flight, August 14: 40% of Silver at 62% of the
  year. At this rate, 3,900 PQP by December 31, 2,100 short. Behind pace: book more travel.", or
  "As of today, March 3:", or "At this rate, Silver in November. On pace." #67 has every case.
- **The pace has a page of its own, `/pace`**, first in the navigation, and the root address
  redirects there with 307. Terry chose this over adding it to `/years`.
- **"Today" stays the UTC date on the Worker** (Terry, 2026-12-10).
- **The API keeps `2026-12-11`:** a `pace` field on each year of the years API, and an optional
  `updates` array in the bulk import, each carrying the saved values the preview saw, so the server
  refuses an update to a flight that changed since, inside the import's one D1 batch.
- **The turns:** T01 #65 (pace in the year report and the API) and #66 (the import's correction);
  T02 #67 (the `/pace` page, nav and root redirect); T03 #68, Terry's check, the epic's last story.
  In T01, #65 owns the years files and #66 the import's files, and each owns its own README
  paragraphs; whichever merges second rebases.
- **One dev lead for the epic, at Opus/high**, started by the architect on 2026-12-10.

## Added during v0.06, 2026-12-10

- **Terry approved v0.06 on 2026-12-10** and moved epic #7 and stories #65 to #70 to Completed.
  [handoff-v0.08.md](handoff-v0.08.md) holds the state after it.

- **Every code story is merged and deployed:** #65 (PR #50, 4525321), #66 (PR #51, da49613), #67
  (PR #52, d7462c1), #69 (PR #53, 1096e51) and #70 (PR #54, 597283c). Each is in Ready For Review,
  and the dev lead's epic report and its addendum are comments on #7. Terry passed #68's steps 1
  to 8 on 2026-12-10; step 9 checks #70 against the deploy of the commit that adds this line.
- **Backlog from v0.06:** #71 (a write to a retired API date says the row is gone), and the nit
  that the import's partner-flight note shows under "New PQP activity (0)" when the partner flight
  is a duplicate, recorded on #68.

- **#69 and #70 joined the epic during Terry's check (#68)**: the United-operated flights as check
  marks (Terry asked), and a reload onto a new deploy after his open tab kept the pre-#66 import page
  until a hard reload (Terry asked for the card and left its placement to the architect). #68 is now
  `E0.06-T04-S04`, with steps 8 and 9 for them. Steps 1 to 7 passed on 2026-12-10.
- **A real value on a card leaks into the public repository.** The architect quoted Terry's real
  count of United-operated flights in #69's card, and its subagent put it in PR #53's spec and
  body. The review caught it, the branch was rewritten and the card reworded, but GitHub keeps the
  PR body's edit history and the force-pushed commit. AGENTS.md's privacy section now covers cards.
- **SvelteKit's options are in `vite.config.ts`**, passed to `sveltekit({...})`. This repository
  has no `svelte.config.js`.

## Where things stand

- **v0.05, Qualification years, is done and closed.** Terry approved it on 2026-12-10 and moved
  epic #6 and every story to Completed: #50 to #58, #21, #59, #60, #61 and #64. The dev lead's epic report and its addendum are comments on #6, with the
  peak subagents per turn: T01 2, T02 2, T03 4, T04 2, T06 1.
- **Terry's demo passed on the deployed app on 2026-12-10.** His 2025 and 2026 totals of PQP and
  PQF on `/years` match his MileagePlus account exactly, and Silver for 2027 shows as met. A second
  import of his real file saved nothing.
- **`main` is at the commit that adds this file**, with no open PRs, at schema version 6 and API
  date `2026-12-11`. Every deploy since PR #45 has passed.
- **The v0.05 dev lead is archived**, and its worktree and branch removed. The host has only `main`
  checked out, and its disk was 43% full on 2026-12-10.
- **The Cloudflare token lives only in the GitHub environment `production`** (#21, #59, #60). The
  repository secrets are deleted, and a Deploy dispatched from `main` passed without them.
- **Backlog after v0.05:** #62 (one shared API client for the pages), #63 (make the app a
  single-page app, after v1.0, Terry 2026-12-10) and #40 with the README's After v1.0 table.
- **Deferred nits**, recorded on #6, none blocking: in `years-display.ts`, `flownTierText` leads
  with "PQP alone short by N" even when only the flights hold a tier back; the `[year]` endpoint
  spec's header claims more independence from the thresholds file than it has; and `flownTiers` is
  checked only by its length.

## What v0.05 built

| Piece | Where |
|---|---|
| `pqp_activity` table: uuid key, date, description, PQP in tenths (never 0, may be negative), PQF 0 or 1 | `migrations/0006_pqp_activity.sql`, `src/lib/server/pqp-activity.ts`, `src/lib/pqp-activity-rules.ts` |
| Thresholds per activity year, Silver and Gold, each with its source and the date checked, validated at import so a bad file fails dev, test and build | `src/lib/qualification-years.json`, `src/lib/qualification-years.ts` |
| Grouping by calendar year, totals, flown and booked apart, and each tier's standing, all in tenths | `src/lib/year-standing.ts` |
| API `2026-12-11`: `pqp-activity`, `pqp-activity/<id>`, `years`, `years/<yyyy>`, and the import with an `activity` array | `src/routes/api/2026-12-11/`, `src/lib/server/years.ts` |
| Pages: `/activity` to list, add, edit and delete; `/years` with each year's totals and standing | `src/routes/activity/`, `src/routes/years/`, `src/lib/years-display.ts` |
| The import saves non-flight PQP rows and partner flights as activity, and every copy of a row the file repeats | `src/lib/import-preview.ts`, `src/lib/flight-import.ts`, `src/routes/flights/import/` |
| The add-flight form starts with PQF ticked | `src/lib/flight-form.ts` |

The thresholds file holds every activity year from 2021 to 2027. 2021 and 2022 were reduced years
(Silver 3,500 PQP, or 3,000 and 8 PQF); 2023 and 2024 were 5,000, or 4,000 and 12; 2025 and 2026
were 6,000, or 5,000 and 15; and 2027 is 6,000 PQP with no PQF path. Every year also needs four
flights on United or United Express. Each entry names its source: United's page or a Wayback
capture of it where one shows the figures, and otherwise The Points Guy or Live and Let's Fly,
found by Terry.

## Decisions made during v0.05 that bind v0.06

All on 2026-12-10.

- **A booked flight is an ordinary flight dated after today**, and Terry counts it as certain
  ("booked flights are 98% likely to happen so I price them in and don't separate personally").
  Its PQP is United's own figure, shown at booking, not an estimate. The headline standing counts
  flown and booked together; a secondary standing counts flown alone.
- **"Today" is the UTC date on the Worker.** No zone is committed, because one would point at where
  Terry lives, and he travels. v0.06 MAY take the browser's date or a deploy-time variable instead.
- **Award flights count toward the four United-operated flights** when they earn PQP, by Terry's
  choice.
- **A row United's file repeats is saved once for each copy** (Terry: "Save every copy", and "GIGO,
  caveat emptor"). A copy is a duplicate only when as many identical rows are already saved, so a
  second import of the same file saves nothing. Flights keep the one-copy rule.
- **The pace is a coarse signal, and SHOULD err toward "book more travel"** (Terry, on card #7:
  "the only real signal I'm looking for is "on burndown glideslope" or "bro book some extra travel,
  go see some friends""). Historical rates need not be exact.

## Starting v0.06

Card #7 and its comments, and the README's v0.06 row, are the plan. Its stories MUST NOT be laid
out until Terry says so for v0.06. These are the questions the first turn SHOULD settle with him:

- **Whether v0.07 is now mostly done.** Its milestone row is "Booked flights that count toward the
  projection until flown", and v0.05 already made booked flights ordinary future-dated flights that
  `/years` counts and splits out. What remains of v0.07 is the what-ifs, which moved after v1.0,
  and card #8's note that an import SHOULD compare a booked flight's posted PQP and PQF with the
  saved ones. The architect SHOULD propose folding that note into v0.06 or v0.08 and archiving
  #8, as #5 was, and let Terry decide.
- **Which year the pace is for, and which targets.** Card #7 says Silver and Gold for 2028, from
  2027 activity, where the rules are PQP and four United-operated flights, with no PQF path. The
  pace SHOULD also work for any year that has thresholds, so that it can be checked against a past
  year.
- **The pace's date**, which the README already settles: the later of today and the latest entered
  flight's date. With Terry's 2027 trips booked, that date is the last booked flight, so the
  question for the first turn is only how the page words it.
- **Where it shows**: on `/years`, inside the current year's section, or a page of its own. `/years`
  already has the totals it needs, so the architect SHOULD propose adding it there.
- **What "today" means for the pace.** UTC on the Worker is off by a day only around midnight UTC.
  The architect SHOULD propose keeping it unless Terry wants the browser's date.
- **Whether the API needs a new date.** Adding a field to the years report is additive and keeps
  `2026-12-11`; changing an existing one needs a new date.

## Working knowledge for the next architect

Everything under this heading in the earlier handoffs still holds. These are new:

- **Terry likes to be walked through his own steps one per turn** ("Walk me one step per turn
  plz"), each with a screenshot back. Say what to expect before he clicks.
- **A one-off change to Terry's real data SHOULD be run by Terry in the D1 console** (Cloudflare
  dashboard, D1, `mileage-dollar-tracker`, Console), not committed as a migration, because a
  migration would put his data in the public repository. Count first with a `SELECT`, then run the
  change, then check with a `SELECT`. D1's Time Travel can restore the database if needed. On
  2026-12-10 he set every flight with no cabin to Premium Economy this way.
- **`vi.mock` of a module the code imports by two specifiers is order-dependent** under CI's
  unisolated test step, which orders files by the previous step's timings. #56's specs failed on
  some runs for that reason, and PR #45 removed every mock of `qualification-years.ts`. Inject data
  through a function's options instead, and prove a fix under `--sequence.shuffle` with several
  seeds.
- **GitHub's merge API sometimes answers HTTP 500 for a few minutes**, both GraphQL and REST, while
  its status page says all is well. Retry the REST merge, `PUT repos/<repo>/pulls/<n>/merge` with
  `merge_method=squash` and `sha=<reviewed head>`, once a minute; it succeeded on the fourth try.
- **United's qualify page from mid-2024 on is drawn by JavaScript**, so a Wayback capture fetched
  from the host is an empty shell. Terry can open the capture in his browser and send a screenshot.
  Captures before mid-2024 live at `united.com/ual/en/us/...` instead.
- **The architect MAY write a small data-only change itself**, such as a thresholds year, as a PR
  that passes CI, saying in the PR that it had no separate review. PRs #46, #48 and #49 did so.
- **The architect MAY dispatch Deploy from `main`** when a card's "Done when" asks for a
  dispatched run, as it did for #60.
- **Counts from Terry's activity file:** a first import saves 69 flights and 32 activity rows, one
  of them a second copy of an identical row. #55's comment said 32 were saved under its rule; 32
  were read, and 31 were saved until #64. No value from the file was recorded.
