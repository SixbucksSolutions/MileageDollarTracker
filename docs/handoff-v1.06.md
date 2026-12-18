# Architect handoff: v1.05 approved, v1.06 next

Written by the architect on 2026-12-17, after Terry approved v1.05, for the architect session that works
v1.06. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this file holds
the state and the working knowledge that neither records. It supersedes
[handoff-v1.05.md](handoff-v1.05.md). The earlier handoffs SHOULD be opened when a question needs them, not
read at the start.

RFC 2119 keywords; the capitals are load-bearing.

## State on 2026-12-18, after the demo

- **Terry's demo, #174, passed on 2026-12-18,** every step recorded on the card.
- **It turned up two stories, both merged:** #175, the likely range never shows a figure below the current
  total and is left out when its ends are the same (PR #139, `b8ec401`), and #176, the typical PQP of the
  trips to book lines up down the list (PR #140, `61a3097`).
- **Terry approved v1.06 on 2026-12-18** ("approved and moved"), and moved #85 and #171 to #176 to Completed.
- **`scripts/milestones.json` lists no milestone.** The keeper stops `v1.06` and `v1.06-T04`.
- **The dev lead is archived.** Its final report on #85 lists 12 leftovers, none carded.
- **The architect put three of Terry's figures from a screenshot on #176's description,** and took them off
  when the dev lead pointed it out. The board's history of the card may still hold them.

## State at the end of 2026-12-17

Written by the architect when Terry put the demo off to the next day ("We will do demo tomorrow") and asked
for the leases to be released. It overrides the section after it where they differ.

- **Terry settled the six questions below and approved the mockup and the stories the same evening.**
  Card #85 holds each answer as a comment, the README's After v1.0 rows record them, and the mockup is
  attached to #85.
- **#171 to #173 are merged, deployed and in Ready For Review:** PR #136 (the simulation, `9467150`), PR
  #137 (the years API, `c7a02ba`) and PR #138 (`/years`, `5dd7860`). Each PR carries the architect's review.
- **The API date is `2026-12-20`.** A read of all years runs 10,000 simulations, about 11 ms on the host.
- **#174, Terry's demo, is in Needs Terry,** assigned to him. Its steps are on the card, walked one per turn.
  The architect checks each figure on his screenshots against what the page should show, and keeps his
  figures off the card.
- **`scripts/milestones.json` lists `v1.06` and `v1.06-T04`.** The keeper stopped `v1.06-T01` to `T03`.
- **The dev lead's final report is on #85,** with 12 numbered leftovers and no cards. If the demo turns up
  small stories, the architect starts a dev lead again, titled `MDT v1.06 dev lead (EC2)`, because the
  release of the lease ends the sessions on the host.
- **After the demo passes,** the architect moves #85 to Ready For Review with every story there, and waits for
  Terry to approve the epic.

## Where things stand

- **v1.05 Pace insight (#84) is approved.** Terry moved it and its 11 stories, #157, #158 and #161 to #169,
  to Completed on 2026-12-17. Everything is merged and deployed. Its dev lead is archived.
- **v1.06 Confidence and what-ifs (#85) is In Progress,** moved by the architect on Terry's word ("Pull 1.06
  to in progress, write handoff to it, and then give post /clear prompt to break it into stories and work
  it"). It has no story card yet.
- **`scripts/milestones.json` lists `v1.06`,** started 2026-12-18T00:11:24Z with a cap of 8 hours and no
  tickets. The keeper had stopped the reporter, and restarts it when told the file lists a milestone. Each
  story card goes into `tickets` when it is made, and each turn gets a milestone of its own.
- **No PR is open and no dev lead is running.**
- **The lease stays up.** The keeper says that Terry told it to keep the lease, so the architect MUST NOT ask
  for its release without his word.
- **The API date is `2026-12-20`** (card #172, which added the chance, the range and the what-ifs), and
  `2026-12-19` is retired. The next free date is `2026-12-21`, or the day's own date if that is later.
- **The database is at schema version 9** (`0009_premium_plus.sql`, card #168).
- **The project runs on TypeScript 7.1** (card #169). Oxlint with `oxlint-tsgolint` runs the non-Svelte lint
  rules, and ESLint with `eslint-plugin-svelte` on Babel's parser runs the Svelte ones. #170, in Blocked under
  v1.06, brings `typescript-eslint` back once it accepts TypeScript 7; it lists what was lost. It does not
  hold v1.06 up, and MUST NOT be laid out as one of its stories while it is blocked.
- **v1.05's leftovers are in the dev lead's final report** in the comments on #84, numbered 1 to 20. None
  has a card.

## Next, in order

1. Read AGENTS.md, this file, card #85 with its comments, and the README's `Confidence projection`,
   `What-ifs` and `A safety margin that shrinks` rows under After v1.0.
2. Settle the questions below with Terry, one per turn, each with a recommendation. Record each answer on
   #85 and in the README.
3. Draw a mockup with fictional figures, in both schemes, and send it before anything is built.
4. With his word, lay out the stories, each in the earliest turn its entry requirements allow, with a demo
   story of his at the end. Show him the list by turn in one short message first.
5. Add the stories to `v1.06`'s `tickets` and the first turn to `milestones.json`, push, and tell the keeper.
6. Start one dev lead, titled `MDT v1.06 dev lead (EC2)`, with `start_session` in its own worktree, check with
   `get_session` that it is at Opus/high, and brief it to read AGENTS.md, this file and its cards. The app
   starts a session at once only on Terry's own words, so the architect asks him if it refuses.

## Starting v1.06 Confidence and what-ifs (#85)

The demo is "Terry sees his chance of reaching Silver and Gold, and how one more trip would change it". The
README's row: a simulation of the rest of the year drawn from his travel history, weighting recent years
more, with flown flights, booked flights and expected bonuses counted as known, giving the chance of
reaching each target and a likely year-end range. The range narrows to nothing on December 31, roughly with
the square root of the days left, and narrows in a step when a flight is booked.

### What the code does today

- **`src/lib/estimate.ts` gives one figure,** the year's estimate: the current total, plus flights projected
  at the last 12 months' rate, plus activity projected the same way. A booking never lowers it (#158). The
  badges `ON PACE` and `FLY MORE` come from that one figure against `Safe`, 120%, in `src/lib/pace.ts`.
- **`src/lib/trips.ts` groups past flights into trips,** home to home, and gives the typical PQP of a trip in
  each cabin (#162). The trips to book under a tier come from that (#163). A simulation SHOULD draw from the
  same trips.
- **`src/lib/years-reads.ts` checks the pace with the tab's own copy of the rules.** A new field is ignored by
  an older tab, and a rule that it checks needs a new API date.
- **Terry's history has cabins filled in** for every flight, five cabins since #168.

### What to settle with Terry, one question per turn

1. **What the chance is drawn from.** The recommendation is to replay his own past: draw the rest of the year
   many times from his past trips and activity, by time of year, with the last 12 months weighted most, and
   count flown and booked PQP as known. It is the chance that a year like his recent ones reaches each
   target.
2. **Whether the chance changes the badges.** The recommendation is no: the badges keep today's rule, and the
   chance shows beside them, so a page never says two things about the same tier. A badge that disagrees
   with a low chance is the question to show him.
3. **The likely range.** The recommendation is the middle 80% of the simulated year-ends, rounded toward
   behind, shown as `6,900 to 8,100 PQP`.
4. **What a what-if is.** The recommendation is one row per cabin that he flies, "One more First trip: 62% to
   81%", from the typical trip of #162. A cabin upgrade of a booked flight SHOULD wait, because the app
   cannot tell what PQP an upgrade adds.
5. **Where it shows.** The recommendation is `/years` on a computer only, with nothing new on a phone, which
   is for a glance (AGENTS.md, Look and feel).
6. **The safety margin that shrinks.** The recommendation is to leave the fixed 120% alone in this epic, as
   the README's far-future note says, because changing `Safe` moves every badge and list that v1.03 to v1.05
   built.

### What the architect decides

- **A simulation MUST give the same figures on every load of the same data and day,** so the page does not
  flicker between answers: seeded from the date, never from the clock or a random source alone.
- **It runs on the server, in the Worker,** within its CPU time. The dev lead SHOULD measure the number of runs
  that it allows.
- **A chance and a range round toward behind,** as every projected figure does, and a figure with nothing
  behind it, such as a year with no history, is left out.
- **The burndown rate stays off the pages,** and a chance MUST NOT be shown as a negative number.

## Working knowledge

- **Terry's demos turn into small stories,** run in the demo's own turn beside it. v1.05's demo added four,
  one of them a database migration and one a move to TypeScript 7.1, and all were live the same evening.
- **Check every sum on a screenshot he sends,** and say what the figures mean for him. At v1.05's demo that
  showed a badge reading `ON PACE` with little of the year booked, and a cabin with the wrong name.
- **What a stored value is called is a question to ask, not to assume.** v1.05 named `premium_economy`
  Premium Plus, which he had never flown, while he had used it for Economy Plus. The fix was a rename, then
  a fifth cabin.
- **Messages to Terry SHOULD be short,** because he often reads them on his phone, with one question at the
  end.
- **The lanes mean who can move the work** (AGENTS.md, The board). A card that waits on agents' work is In
  Progress; Needs Terry is only for work that has stopped until he acts.
- **A permission prompt in a session is answered by Terry in that session.** The architect MUST NOT pass his
  choice on as an approval; it tells him where the prompt is.
- **A dev lead's subagent MUST keep its searches inside its own worktree.** A reviewer once ran a search over
  the whole home folder, which holds `data/`.
- **Every push to `main` deploys, docs included,** and takes about 10 to 20 minutes. A merge SHOULD wait until
  no deploy is running; a docs commit MAY wait in the checkout until a deploy has passed.
- **A migration that rebuilds a table** SHOULD be reviewed for every row and column kept and for what a
  rollback of the Worker would do, as #168's was.
- **Terry's own figures come up in demo talk and on his screenshots.** They MUST NOT reach a card, a commit
  or a test.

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
- **Forms that work,** with `$B` the board: `localswim card get $B 85`, `card move $B <n> <lane id>`,
  `card create $B -` with JSON of `lane_id`, `owner_id`, `title` and `description` on standard input,
  `card description $B <n> <file>`, `card set-parent $B <n> 85`, `relationship create $B <n> blocks <m>`,
  `comment post $B <n> text "..."`, `comment list $B <n>`, `board get --view lanes $B`,
  `attachment download $B <id> <file>` and `attachment upload --filename <name> $B <n> <file>`.
- **A merge** is `gh pr merge <n> --squash --delete-branch --match-head-commit <reviewed head>`, run from
  outside the checkout with `-R SixbucksSolutions/MileageDollarTracker`.
- **The dev lead's peer and the keeper** are reached with `SendMessage`: the keeper by the name
  `MDT Agentspace keeper (laptop)`, a session by its `local_…` id.
