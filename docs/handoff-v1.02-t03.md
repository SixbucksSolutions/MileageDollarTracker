# Architect handoff: v1.02 stopped mid-T03

Written by the architect on 2026-12-14 at about 7:15pm Eastern, when work stopped for the night, for
the architect session that carries v1.02 on. [AGENTS.md](../AGENTS.md) holds the rules and
[README.md](../README.md) the plan; this file holds the state and the working knowledge that neither
records. [handoff-v1.02.md](handoff-v1.02.md) and the handoffs it lists still hold working knowledge
and SHOULD be read with this one.

RFC 2119 keywords; the capitals are load-bearing.

## Where things stand

- **v1.02 Visual design (#111) is In Progress, in its third turn.** T01 (#112 to #115) and T02 (#116
  to #120) are merged, deployed and in Ready For Review. T03 is Terry's demo (#121) and the eleven
  changes he asked for during it (#122 to #132).
- **Nine of the eleven are merged, deployed and in Ready For Review:**

  | Card | Change | PR | Merge | Deploy run |
  |---|---|---|---|---|
  | #122 | Tabular figures only in number columns | #92 | `dcf72aa` | 49393846545 |
  | #123 | The page fades in over 200 ms | #95 | `4a9d28e` | 49392245692 |
  | #124 | `/pace` in rows across years, and the heading | #94 | `6ab94bd` | 49395431690 |
  | #125 | The footer's backup line gives the time | #93 | `d5fb548` | 49397036626 |
  | #126 | Flights list: Year column and alignment | #96 | `5f50933` | 49413151602 |
  | #127 | Sun or moon toggle and the cross-fade | #99 | `a2b4e4f` | 49416584847 |
  | #128 | `/years`: delta lines, checks, one year by a dropdown | #100 | `94e9126` | 49414462010 |
  | #131 | Export: type dropdown and Create Export | #98 | `f4f2c9a` | 49411242496 |
  | #132 | A secondary Cancel on the forms | #97 | `41ab044` | 49405698523 |

- **#129, the activity list, is PR #101 and is not merged.** Its head is `48cc5e4` on the branch
  `v1.02-s18-activity`, which answers the second re-review's three findings but is not re-reviewed,
  and whose CI was still running when work stopped; the head before it, `505b7f0`, passed CI. It
  MUST NOT be merged until it is re-reviewed. Its card lists the five steps left, and it is back in
  Ready For Work so that the milestone's clock does not run. It makes
  `src/lib/components/ListTable.svelte`, which both lists now use, and a generic `groupByYear` in
  `src/lib/components/list-table.ts`.
- **#130, the import preview, has not started.** It waits for #129. Its card has a comment that adds
  the minus sign U+2212 for a negative number in a number column, in every list and preview table.
- **Terry's demo (#121) is in Needs Terry.** Steps 1 to 4 passed on the design as first deployed:
  the PC load, the PC pages, the light scheme and the iPhone. What is left is his second look at the
  changed pages once all eleven changes are deployed, and step 5, the home-screen icon, is optional.
  The architect told him, when #127 deployed, which pages to look at for the nine that are live. He
  SHOULD also try Create Export on his iPhone, because the download starts after an awaited status
  read, which only a real iPhone can prove.
- **`scripts/milestones.json` lists `v1.02` (cap 12) and `v1.02-T03` (cap 6)**, each with tickets
  #121 to #132. Terry said to raise the caps on 2026-12-14. Both stay until their work ends.
- **The dev lead, "MDT v1.02 dev lead (EC2)", ended with the host** when the keeper released the
  lease. It was not archived. Its epic report so far is a comment on #111, with the nine stories,
  the peak of 7 subagents at once in T03 and 19 leftovers in full. The
  next architect MUST start a new dev lead for the rest of T03 with the title
  `MDT v1.02 dev lead (EC2)`, since the old one's context is spent.

## To finish v1.02

1. Start the dev lead at Opus/high, and have it read #111's comments, #129, #130 and PR #101.
2. #129: finish its second fix round, re-review, take main in, and the architect merges it.
3. #130: build it on main with #129 in, review, merge.
4. Tell Terry that all eleven are live, and walk his second look, one step per turn, recording each
   on #121 with no value from his screen.
5. When #121 passes, move it and then #111 to Ready For Review, remove `v1.02-T03` and then `v1.02`
   from `scripts/milestones.json`, and tell the keeper to stop each after its removal.
6. Archive the dev lead with Terry's OK, and write the handoff for v1.03.

## Open questions for Terry

- **Three CI items outside v1.02**, which the architect asked him about three times on 2026-12-14
  with no answer: whether to add cards to v1.09 for them.
  - CI's "Install WebKit" step hung five times in v1.02 and came within seconds of a sixth. Runs
    49330370321 and 49361793088 were cancelled at the job's 20 minutes. The cure is to cache the
    browser and give the step its own time limit.
  - A run that crosses midnight UTC on 31 December fails the `/pace` phone tests, because the seed
    script's year and the server's today differ. This predates v1.02.
  - `e2e/schemes.e2e.ts`'s "last press wins" test failed 1 of 16 local runs on `a2b4e4f`. It has not
    failed in CI.
- **CI's warning "Missing required secrets: ACCESS_EXPORT_CLIENT_ID"**, noted earlier in the epic,
  may want a v1.09 card too.

## Working knowledge from v1.02

- **The Deploy workflow keeps only its newest queued run.** A push to main right behind a merge
  cancels the merge's queued deploy. The architect MUST merge the next PR only after the previous
  deploy has finished, and SHOULD hold a docs or milestones push while a merge's deploy is queued.
  A run that has started is not cancelled.
- **`scripts/milestones.json` MUST pass Prettier.** On 2026-12-14 a ticket list grew past the line
  width, lint failed on main and that commit's deploy was skipped. After a text edit the architect
  MUST run `npx prettier --check scripts/milestones.json`, and MAY run `--write`, which changes
  layout only.
- **A PR that takes main in with a conflict MUST be checked on contents.** PR #96's merge resolved
  `global-css.spec.ts` to its own side and dropped a test that #95 had added; a check of file names
  could not see it. `git diff main...<head>` MUST touch only the story's files, and each conflicted
  file MUST differ from main's only by the story's change. The architect makes the same read.
- **Inter's tabular figures widen its hyphen** and narrow its period, comma and colon. So tabular
  figures go only on the `num` cells of a table, and a negative number there wants U+2212 (#130).
- **During a view transition WebKit hit-tests the html element.** A click on anything is lost for
  the 200 ms of the scheme's cross-fade, except on the toggle, which a capture-phase listener
  routes (`routeClicksDuring` in `src/lib/scheme.ts`). Playwright's `locator.click()` waits the
  transition out, so a test of it MUST use `page.mouse`.
- **A `<a download>` cannot be watched from the page.** The export page makes the footer's status
  read first, with `redirect: 'manual'`, and downloads only on a 200. An export that fails after
  that read still downloads its error body. A HEAD of an export would build it twice.
- **No check depends on today's date for `/years`.** The seed's year is in
  `.cloudflare/e2e-seed-year.txt`, and `scripts/page-paths.js` builds `/years?year=` from it.
- **The year's heading comes from one function**, `yearHeading` in `src/lib/years-display.ts`, for
  `/pace` and `/years`. `/activity` has no year heading.
- **`replaceState` from `$app/navigation` is deprecated in SvelteKit 3.5** and `/years` uses it for
  `?year=`. Its move to `goto` with `shallow` needs `src/lib/new-version.ts` to skip shallow
  navigations, and belongs with a SvelteKit upgrade.
- **Terry gives changes page by page during a demo.** Each became a story at once, with his words on
  #111 and the architect's readings told to him in the same turn, and he corrected the readings he
  disagreed with. That worked, and cost eleven stories in one turn.
