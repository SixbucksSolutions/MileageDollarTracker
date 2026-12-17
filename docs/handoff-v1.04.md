# Architect handoff: v1.03 approved, v1.04 next

Written by the architect on 2026-12-16, after Terry approved v1.03, for the architect session that
works v1.04. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this
file holds the state and the working knowledge that neither records.
[handoff-v1.03-t06.md](handoff-v1.03-t06.md) is superseded by this file. The earlier handoffs still hold
working knowledge, and SHOULD be opened when a question needs them, not read in full at the start.

RFC 2119 keywords; the capitals are load-bearing.

## Where things stand

- **v1.03 Burndown rate (#40) is approved.** Terry moved it and its 13 stories, #133 to #138 and #141
  to #147, to Completed on 2026-12-16. Every story is merged and deployed, and the demo passed on his
  iPhone and his PC.
- **`scripts/milestones.json` lists no milestone.** The architect MUST add `v1.04` when its epic card
  enters In Progress, and tell the keeper.
- **Nothing is in progress, no PR is open and no dev lead is running.** v1.03's dev lead is archived.
- **v1.04's stories MUST NOT be laid out until Terry says so.** He said "Not yet" on 2026-12-15, and
  asked on 2026-12-16 for a prompt to start v1.04 with. That prompt, once he sends it, is his word if it
  says so.
- **The lease, 3a22222a, runs to 12:44pm Eastern on 2026-12-17,** unless Terry has the keeper release it
  sooner. The keeper takes the next one.
- **v1.03's leftovers are in one list, the dev lead's final report in the comments on #40.** Two have
  cards: #139,
  2028's thresholds, due before December 31, 2027, under v1.09, and #140, a toggle press that can be
  lost, under v1.04, whose first turn SHOULD take it.

## Next, in order

1. Read AGENTS.md, this file, card #108 with its comments and newest mockups, and the README's
   `Pace graph` rows.
2. Settle the questions below with Terry, one per turn, each with a recommendation, and record each
   answer on #108 and in the README.
3. Draw a mockup of what the approved ones do not show, with fictional figures, if the answers need one.
4. With Terry's word, lay out the stories, each in the earliest turn its entry requirements allow, with a
   demo story of his at the end.
5. Add `v1.04` and its first turn to `milestones.json`, push, and tell the keeper.
6. Start one dev lead, titled `MDT v1.04 dev lead (EC2)`, with `start_session` in its own worktree, check
   with `get_session` that it is at Opus/high, and brief it to read AGENTS.md, this file and its cards.
   The app starts a session at once only on Terry's own words, so the architect asks him if it refuses.

## Starting v1.04 Pace graph (#108)

The card holds the design Terry approved and the mockups. The two attachments whose names end in `-2`
are the newest.

### What the code does today

- **The projection is a straight line** from January 1 through the PQP on the pace's date, in
  `src/lib/pace.ts`. `yearPace` is pure and takes one year's report, so it has no rows from an earlier
  year. A rate from the last 12 months needs some, from January on, and the server has to pass them in.
- **The badges, the safety margin and FLY MORE's share all come from that line**, through
  `marginPercent` and `rateHundredths`, and the API's reader, `src/lib/years-reads.ts`, checks that they
  agree. v1.04 changes what they are worked out from, on `/pace` and `/years` together.
- **A met tier's margin is over the lowest PQP of the paths met** (#144). 2026 is the last year with a
  combined path.
- **`/years` draws its number lists by one snippet**, `numberList` in `src/routes/years/[[year]]/+page.svelte`,
  with level right edges and tabular figures. `Projected PQP` SHOULD use it.
- **`computer-only` hides what a phone leaves out**, below 1024 pixels.

### What to settle with Terry, one question per turn

1. **PQP activity that comes once a year**, such as starter PQP. The architect's recommendation is to
   leave it out of the monthly rate and count it only once it is entered.
2. **A year with little history**, if his last 12 months ever hold too little to give a rate. By his rule
   of 2026-12-15, a figure with nothing behind it is left out.

### What the architect decides

- **A year that has not begun,** such as 2027 on `/pace` today, MUST NOT count the months before its
  January 1 as months remaining, for flights or for activity.
- **The API changes with the estimate.** Its version is a date, `2026-12-14` now, and the README's API
  row says when a change needs a new one.
- **The closed dropdown on `/years` cuts its label** when a phone's text is enlarged to about 130% or
  more. It is leftover 19 on #40, and v1.04 changes that page.

How the bar is drawn when a year is far past `Safe`, and what it shows for a met year, are the
architect's to propose on a mockup. Text MUST NOT sit on the bar's colours unless the contrast check can
judge it, which is why the mockup labels the marks above the bar.

## Working knowledge

- **Terry's demos turn into small stories.** v1.03 had one planned display story and seven more from the
  demo. A mockup with fictional figures, sent before building, settled v1.04's design in three short
  messages, and SHOULD come first.
- **Messages to Terry SHOULD be short,** because he often reads them on his phone, with one question at
  the end.
- **When Terry points out something said twice, the second place goes.** That took off the year's tab
  (#145) and the count of United-operated flights (#147).
- **A turn's milestone SHOULD get a cap of 2 or 3 hours,** even for one small story: a story takes about
  an hour with its review and deploy, and a demo tends to add another. Terry had to ask for more on T06.
- **Every push to `main` deploys, docs included,** and takes 6 to 15 minutes. A docs push just before a
  merge makes the merge wait.
- **The app refuses to archive a session while its Remote Control is on,** saying that it still has live
  work. Turning it off takes Terry's word, and the archive then works, as it did for v1.03's dev lead.
- **A dev lead and the architect both survive the host's stop,** with their context whole.
- **Terry's own figures come up in demo talk and on his screenshots.** They MUST NOT reach a card, a
  commit or a test.

## Ids and commands

- **The board** is `1b4fa946-1b22-493d-8927-df805bb07f22`. Load the bot's credentials first with
  `set -a; . ~/.config/localswim/bot.env; set +a`.
- **Lanes:**

  | Lane | Id |
  |---|---|
  | Backlog | `ca0f8c39-c82f-407f-8a4e-bc83c7c7e4f7` |
  | Ready For Work | `d6101f7d-9278-41c5-9dd2-365d48e45b3d` |
  | In Progress | `d59cda59-8268-4d5d-b621-3934588b9e61` |
  | Blocked | `57d04af9-c3a7-4553-a6fb-30cb4d23064c` |
  | Needs Terry | `99593bff-d939-4fda-9121-0232c4c19959` |
  | Ready For Review | `a8575122-5fa6-4dc4-b6e5-1da00fcd33e4` |
  | Completed | `45578b8e-e756-45da-bd38-b2dfd4285338` |

- **Owners:** Bot `5bb4d8c2-2702-4c70-93e1-e98b5cd683f4`, Terry `3109cf0e-805f-4af2-b180-6cfed1c50ca1`.
- **Forms that work,** with `$B` the board: `localswim card get $B 108`, `card move $B <n> <lane id>`,
  `card create $B -` with JSON of `lane_id`, `owner_id`, `title` and `description` on standard input,
  `card description $B <n> <file>`, `card set-parent $B <n> 108`, `relationship create $B <n> blocks <m>`,
  `comment post $B <n> text "..."`, `comment list $B <n>`, `attachment list $B <n>`, `attachment download $B <id> <file>` and
  `attachment upload --filename <name> $B <n> <file>`.
- **A merge** is `gh pr merge <n> --squash --delete-branch --match-head-commit <reviewed head>`, run from
  outside the checkout with `-R SixbucksSolutions/MileageDollarTracker`, and only when no deploy is
  queued or running.
