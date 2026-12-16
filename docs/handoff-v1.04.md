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
- **Nothing is in progress and no PR is open.** v1.04's stories MUST NOT be laid out until Terry says
  so. He said "Not yet" on 2026-12-15.
- **v1.03's leftovers are in the dev lead's reports in the comments on #40.** Two have cards: #139,
  2028's thresholds, due before December 31, 2027, under v1.09, and #140, a toggle press that can be
  lost, under v1.04, whose first turn SHOULD take it.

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
- **`/years` draws its number lists by one snippet**, `numberList` in `src/routes/years/+page.svelte`,
  with level right edges and tabular figures. `Projected PQP` SHOULD use it.
- **`computer-only` hides what a phone leaves out**, below 1024 pixels.

### What to settle with Terry, one question per turn

1. **PQP activity that comes once a year**, such as starter PQP. The architect's recommendation is to
   leave it out of the monthly rate and count it only once it is entered.
2. **A year with little history**, if his last 12 months ever hold too little to give a rate. By his rule
   of 2026-12-15, a figure with nothing behind it is left out.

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
