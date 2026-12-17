# Architect handoff: v1.04 approved, v1.05 next

Written by the architect on 2026-12-17, after Terry approved v1.04, for the architect session that works
v1.05. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this file holds
the state and the working knowledge that neither records. It supersedes
[handoff-v1.04.md](handoff-v1.04.md) and [handoff-v1.04-demo.md](handoff-v1.04-demo.md). The earlier
handoffs SHOULD be opened when a question needs them, not read at the start.

RFC 2119 keywords; the capitals are load-bearing.

## Where things stand

- **v1.04 Pace graph (#108) is approved.** Terry moved it and its 12 stories, #140, #148 to #156, #159 and
  #160, to Completed on 2026-12-17. Everything is merged and deployed.
- **Nothing is in progress, no PR is open and no dev lead is running.** v1.04's dev lead is archived.
- **`scripts/milestones.json` lists no milestone,** and the keeper has stopped the reporter. It restarts the
  reporter when the architect tells it that the file lists one.
- **v1.05's stories MUST NOT be laid out until Terry says so.** On 2026-12-17 he asked for this handoff and
  a prompt to start from. That prompt, once he sends it, is his word if it says so.
- **The lease, 9b958502, runs to 7:48am Eastern on 2026-12-18.** The keeper says that Terry told it to keep
  the lease, so the architect MUST NOT ask for its release without his word.
- **The restore drill passed on schema version 8** on 2026-12-17. Its first run that day restored the backup
  but could not delete its scratch database, and the second run deleted it, as the drill is built to.
- **v1.04's leftovers are in one list, the dev lead's final report in the comments on #108.** Three have
  cards under v1.05, below. Its numbers 27 and 28 are done.

## Next, in order

1. Read AGENTS.md, this file, card #84 with its comments, cards #157, #158 and #161, and the README's
   `Recovery estimate`, `Recovery by cabin` and `Pace graph` rows.
2. Settle the questions below with Terry, one per turn, each with a recommendation. Record each answer on
   #84 and in the README.
3. Draw a mockup with fictional figures, in both schemes, and send it before anything is built.
4. With his word, lay out the stories, each in the earliest turn its entry requirements allow, with a demo
   story of his at the end. Show him the list by turn in one short message first.
5. Move #84 to In Progress when its first story starts, add `v1.05` and its first turn to
   `milestones.json`, push, and tell the keeper.
6. Start one dev lead, titled `MDT v1.05 dev lead (EC2)`, with `start_session` in its own worktree, check
   with `get_session` that it is at Opus/high, and brief it to read AGENTS.md, this file and its cards.
   The app starts a session at once only on Terry's own words, so the architect asks him if it refuses.

## Starting v1.05 Pace insight (#84)

It answers what `FLY MORE` leaves open: what would it take? The README's example is "9 more economy trips,
or 4 in First, or 1 international business round trip", on a computer only.

### What the code does today

- **`src/lib/estimate.ts` holds the estimate:** the year's current total, plus flights projected from the last
  booked flight to December 31, plus activity projected from today, each from the last 12 months. Rows marked
  `Annual recurring` are left out of the monthly rate, and so are `Economy Plus` purchases in a year with the
  subscription (#159). Day-of-departure upgrades stay in, at Terry's word.
- **The gap is already there.** A tier's bar has its threshold, its `Safe` PQP and the projected share, all
  from `src/lib/pace.ts`, and the API gives the estimate.
- **The app has no trips.** It stores single flights, with an origin, a destination and a date.
- **A flight's cabin is often missing.** The import leaves `cabin` blank, because United's file does not give
  it, so a flight has one only where Terry typed it. `CABINS` in `src/lib/flight-format.ts` has economy,
  premium economy, business and first, which read Economy, Economy Plus, Polaris and First since card #167, and
  `premium_plus`, Premium Plus, since card #168. The architect cannot see how many flights have one.
- **A partner flight is a PQP activity row,** with no cabin and no airports of its own.
- **`src/lib/years-reads.ts` checks the pace with the tab's own copy of the rules,** so a change to a rule that
  it checks needs a new API date, `2026-12-19` since card #168. How the two projected lines are worked out is not one.
- **A year's address is `/years/<yyyy>`** (#160), and `/years` goes to the current year's.

### What to settle with Terry, one question per turn

1. **The missing cabins.** Recovery by cabin has nothing to work from without them. The architect's
   recommendation is to ask first whether he has filled them in, and if not, to give him a quick way to set
   the cabin of many flights, as the first story, with only the last few years needed.
2. **What a trip is.** The recommendation is the flights from leaving home until coming back, found from the
   airports and dates. It needs his home airports and what to do with a one-way.
3. **What "back on target" means.** The recommendation is `Safe`, 120%, because that is where `FLY MORE`
   turns into `ON PACE`.
4. **How a booking changes the estimate** (#158). Today a flight booked late in the year takes away the
   projection for the months before it, so one more trip could lower the estimate that this epic tells him
   to raise. The rule MUST be settled before the trips are worked out, and SHOULD still lean toward behind.
5. **Whether the recovery rate is still wanted,** such as "You need 84% of your highest PQP-a-year rate". He
   asked for it on 2026-12-09, and has since dropped the burndown rate from the pages as "extra". The
   recommendation is to leave it out and show trips alone.

### What the architect decides

- **The list shows for a tier that is `FLY MORE`, and for one that is `ON PACE` until `Safe` is covered**
  (Terry, 2026-12-17, at the demo; card #166). `IMPOSSIBLE` asks for nothing.
- **A cabin with no trips behind it is left out,** because a figure with nothing behind it MUST NOT be shown.
  A number of trips rounds up, toward behind.
- **#161 and #157 SHOULD go in the first turn.** #161 changes a rule that the reader checks, so it needs a new
  API date, and SHOULD share it with any other story that needs one. #157 may be a real flicker on load.

## Working knowledge

- **Terry's demos turn into small stories.** v1.04's demo added two, built and deployed within about two hours
  of his asking. They ran in the demo's own turn, beside it.
- **Walking his real figures through the arithmetic at the demo found the late-booking effect.** The
  architect SHOULD check every sum on a screenshot he sends, and say what the figures mean for him.
- **Messages to Terry SHOULD be short,** because he often reads them on his phone, with one question at the
  end. When two questions were left in the text of one day, he asked whether he had missed any.
- **A card that waits on Terry MUST NOT stay in In Progress,** or the milestone's clock runs. It goes to Needs
  Terry.
- **A turn's milestone SHOULD get a cap of 2 or 3 hours.**
- **Every push to `main` deploys, docs included,** and takes 8 to 16 minutes. A docs push just before a merge
  makes the merge wait.
- **The app refuses to archive a session while its Remote Control is on.** Turning it off takes Terry's word.
- **A dev lead and the architect both survive the host's stop,** with their context whole.
- **`data/` on the host holds a local copy of United's activity file,** which shows the real wording of a row.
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
- **Forms that work,** with `$B` the board: `localswim card get $B 84`, `card move $B <n> <lane id>`,
  `card create $B -` with JSON of `lane_id`, `owner_id`, `title` and `description` on standard input,
  `card description $B <n> <file>`, `card set-parent $B <n> 84`, `relationship create $B <n> blocks <m>`,
  `comment post $B <n> text "..."`, `comment list $B <n>`, `attachment list $B <n>`, `attachment download $B <id> <file>` and
  `attachment upload --filename <name> $B <n> <file>`.
- **A merge** is `gh pr merge <n> --squash --delete-branch --match-head-commit <reviewed head>`, run from
  outside the checkout with `-R SixbucksSolutions/MileageDollarTracker`, and only when no deploy is
  queued or running.
