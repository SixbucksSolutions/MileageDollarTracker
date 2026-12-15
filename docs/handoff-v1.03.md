# Architect handoff: v1.02 landed, v1.03 next

Written by the architect on 2026-12-15, after Terry approved v1.02, for the architect session that
works v1.03 with a cleared context. [AGENTS.md](../AGENTS.md) holds the rules and
[README.md](../README.md) the plan; this file holds the state and the working knowledge that neither
records. [handoff-v1.02-t03.md](handoff-v1.02-t03.md) holds v1.02's working knowledge, and its state
and to-do list are superseded by this file. The earlier handoffs still hold working knowledge, and
SHOULD be opened when a question needs them, not read in full at the start.

RFC 2119 keywords; the capitals are load-bearing.

## Where things stand

- **v1.02 Visual design (#111) is approved.** Terry moved it and its stories, #112 to #132, to
  Completed on 2026-12-15 ("all RFR tickets are now approved and in completed"). Every story is
  merged and deployed.
- **His approval did not say whether he tried Create Export on his iPhone.** Only a real iPhone can
  prove that the download starts after the status read that comes before it, so a report from him
  that it fails SHOULD be looked for there first.
- **The last two stories landed on 2026-12-15:** #129, the activity list, as PR #101, `1a11381`,
  deploy run 49588210307; and #130, the import preview and the minus sign, as PR #102, `d93a5d6`,
  deploy run 49605635788.
- **`scripts/milestones.json` lists no milestone.** The architect MUST add `v1.03` when its epic card
  enters In Progress and tell the keeper, which stopped the reporter on 2026-12-15.
- **Nothing is in progress.** #40, #133, #134 and #135 are in Backlog, no PR is open, main is deployed
  and every branch on the host is on origin. The prompt at the end of this file carries Terry's go on
  v1.03 when he sends it; before that, work MUST NOT start on v1.03 or on any other card.
- **The keeper took a lease on 2026-12-15 that ends at 11:24pm Eastern that night.** The keeper renews
  it. The host also stops after an hour in which no session writes, so work MUST be pushed as it goes.
- **The v1.02 dev lead, "MDT v1.02 dev lead (EC2)", is finished.** Its final epic
  report, with all 31 leftovers in one list, is a comment on #111. It was
  archived on 2026-12-15 with Terry's OK.

## Starting v1.03 Burndown rate (#40)

**What it delivers:** one number for each paced year, where 1.0 is the ideal straight line that
reaches the target on December 31 and above 1.0 is ahead of it. Terry, 2026-12-09: "eg 1.0 rate is
ideal burndown to hit 6,000 points on 12/31". The demo is Terry seeing it on his phone and on a
computer. Stories MUST NOT be laid out until he says so for this epic.

### What the code does today

- **The pace already holds every number the rate needs.** `yearPace` in `src/lib/pace.ts` is pure, in
  integer tenths, and gives each tier its `pqpTenths` and `thresholdTenths` and the year its
  `dayOfYear` and `daysInYear`. The rate is `(pqp / threshold) / (dayOfYear / daysInYear)`, which is
  the same as the projected year-end total over the threshold.
- **The pace's date is the later of today and the year's latest flight, booked flights included,** and
  its PQP is flown, booked and activity together. A rate built on it counts booked flights.
- **A tier is `met`, `pqpReached`, `noPqp` or `projected`,** and only `projected` has a projection.
- **Each rounding leans toward behind** (Terry, 2026-12-10: err toward "book more travel").
- **The pages recompute nothing.** The rate belongs in `pace.ts` and in the years API, and reaches
  `/pace` through `src/lib/server/years.ts`, `src/lib/years-reads.ts` (which MUST check its shape) and
  `src/lib/pace-display.ts`, each with its spec.
- **`/pace` lays years side by side on one grid,** whose rows `PACE_ROWS` in `src/lib/pace-display.ts`
  names. A new part needs a row of its own, so that it starts at the same height in every year.
- **The look is settled** (AGENTS.md, Look and feel): a large numeral under the same navy tab.

### What to settle with Terry, one question per turn

The architect SHOULD bring a recommendation to each, and show the choice on fictional figures.

1. **How the rate sits beside the verdict. This is the one that matters most.** The epic calls 1.0
   ideal, but since 2026-12-10 a tier is `On pace` only when it projects to 120% of its threshold, at
   Terry's word. So a rate from 1.00 to 1.19 would stand beside `Behind pace: book more travel.` The
   choices are to keep both and say what the margin is, to move the verdict to 1.0, or to make 1.0
   mean the 120% line.
2. **Which target.** Each year paces Silver and Gold, whose thresholds differ, so it has two rates,
   and the epic says one number. The choices are a rate for each tier, Silver's alone, or the rate of
   the next tier not yet met.
3. **What shows when there is no projection:** a tier that is met, one whose PQP is reached while its
   United-operated flights are short, and a year with no PQP.
4. **How many decimals, and the rounding.** One decimal or two. The architect's recommendation is to
   round down, so that the number never reads 1.0 when the year falls short of it.
5. **Where it shows.** `/pace` is the demo. `/years` is optional, and SHOULD be left out unless Terry
   wants it.

Two things are already settled by rule and MUST NOT be put to him as questions: the API keeps its
date, because a new field in a response is backwards compatible (README, Stack, the API row); and
every figure comes from the API's `asOf` and saved data, never the browser's clock.

v1.04's graph draws its ideal line from this rate, and v1.05 and v1.06 build on it, so the answers
SHOULD be recorded on #40 and in the README's pace section in the same piece of work.

### The CI cards

Three CI cards wait under the same epic, added on 2026-12-15 at Terry's word. They take their story
IDs and turns when the epic is laid out, and SHOULD go in its first turn, because every later PR
gains from them:

- **#133:** the Install WebKit step stalls on a slow Ubuntu mirror. The browser is already cached.
- **#134:** the `/pace` phone tests fail when a run crosses midnight UTC on December 31. The next is
  December 31, 2026, at 7:00pm Eastern. Until it is fixed, the cure is to rerun the run.
- **#135:** the toggle test "the last press wins" failed 1 of 16 local runs. The cause is not known.

## Leftovers of v1.02

The full list is in the final epic report on #111. These are the ones that can reach Terry or mislead an
agent:

- **An export that fails after its status read passes still downloads the error body** (#131).
- **A save already sent still writes after Cancel,** because aborting the request would not stop the
  server (#132).
- **A click elsewhere during the scheme's 200 ms cross-fade is lost in WebKit** (#127, accepted).
- **VoiceOver in Safari was not tested** on the import preview's hidden copy of each text, on the
  year cells' row-group headers or on the badges on `/pace`.
- **The delete dialog and the `/years` totals write a negative PQP with a hyphen,** while the number
  columns use U+2212. Neither is in tabular figures, so no wide gap shows (#130, by ruling).
- **The import preview's table of bad rows repeats ListTable's rules,** and
  `src/lib/components/list-colours.spec.ts` keeps the two equal (#130, by ruling).
- **The import preview's hidden `::after` copy can go when Safari ships `calc-size()`.**
- **Stale comments:** `.github/workflows/restore-drill.yml` line 7, `ci.yml` line 9 and
  `scripts/check-pages-405.js` line 26.
- **CI's warning "Missing required secrets: ACCESS_EXPORT_CLIENT_ID"** is harmless noise in a public
  log, and has no card.

## Working knowledge from the last two stories

- **An e2e check MUST NOT read a seeded row that another e2e file writes.** `e2e/cancel.e2e.ts` is the
  only file that writes: it saves over a seeded activity and a seeded flight and puts them back, and
  another worker can read them in between. `e2e/list-tables.e2e.ts` failed that way and now answers
  its reads with fictional rows of its own.
- **A cause that is only inferred MUST be reproduced before a test is changed for it.** S19 forced the
  overlap above, saw the failure, fixed it and forced it again.
- **A dev lead survives the host's stop.** On 2026-12-15 its session answered a message after the host
  came back, with its context whole. Its temporary files were gone. The architect SHOULD message the
  old session before starting a new one.
- **A demo card SHOULD leave Needs Terry as soon as its own Done when is met.** The architect held
  #121 there for a second look that the card never asked for, and Terry had to ask for it to move.
- **`gh run view --log` shows why a step was slow,** by the gaps between its timestamps. The architect
  had told Terry a cure for #133 without reading one, and it was wrong.

## Commands a fresh session needs

- **Board:** `set -a; . ~/.config/localswim/bot.env; set +a`, then `localswim card inspect --prose
  <board> <n>` to read a card with its comments. `localswim card create <board> -` takes JSON on
  standard input with `lane_id`, `owner_id`, `title` and `description`, and `localswim card set-parent
  <board> <n> 40`, `localswim relationship create <board> <n> blocks <m>`, `localswim comment post
  <board> <n> text "..."` and `localswim card move <board> <n> <lane id>` do the rest. The board's id is
  in AGENTS.md, and any card's JSON gives the ids of its lane and owner.
- **Merge,** after reading the diff at the reviewed head and with no deploy queued:
  `gh pr merge <n> -R SixbucksSolutions/MileageDollarTracker --squash --delete-branch
  --match-head-commit <head>`, run from a folder outside the checkout. Then watch the Deploy run in
  the background and send its number to the dev lead.

## Prompt for the next architect session

Terry MAY paste this into a fresh or cleared architect session on the host:

> You are "MDT Architect (EC2)" on the Mileage Dollar Tracker agentspace host, in
> `~/MileageDollarTracker`. Pull main, then read docs/handoff-v1.03.md in full and the "Working
> knowledge from v1.02" section of docs/handoff-v1.02-t03.md. Follow AGENTS.md, and open README.md and
> the older handoffs only where a question needs them. Load the board credentials and read epic card
> #40 (v1.03 Burndown rate) and its cards #133 to #135.
> I'm saying go on v1.03: settle the handoff's questions with me one at a time, each with your
> recommendation, then lay out v1.03's stories on the board with the three CI cards in the first turn,
> add the `v1.03` milestone and tell the keeper to start the reporter, and start one Opus/high dev
> lead titled "MDT v1.03 dev lead (EC2)".
> Walk any step of mine one per turn.
