# Architect handoff: v0.06 done, v0.08 next

Written by the architect on 2026-12-10 at the close of v0.06, for the architect session that works
v0.08. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this file
holds the state and the working knowledge that neither records. The earlier handoffs,
[handoff-v0.06.md](handoff-v0.06.md), [handoff-v0.05.md](handoff-v0.05.md),
[handoff-v0.03.md](handoff-v0.03.md) and [handoff-v0.02.md](handoff-v0.02.md), still hold working
knowledge and SHOULD be read with this one.

RFC 2119 keywords; the capitals are load-bearing.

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
