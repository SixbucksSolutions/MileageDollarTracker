# Architect handoff: v1.02 landed, v1.03 next

Written by the architect on 2026-12-15, when v1.02 had landed and work paused at Terry's word ("we'll
fully land 1.02 in on pass and then pause"), for the architect session that works v1.03.
[AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this file holds the
state and the working knowledge that neither records. [handoff-v1.02-t03.md](handoff-v1.02-t03.md)
holds v1.02's working knowledge, and its state and to-do list are superseded by this file. It and the
handoffs that [handoff-v1.02.md](handoff-v1.02.md) lists SHOULD be read with this one.

RFC 2119 keywords; the capitals are load-bearing.

## Where things stand

- **v1.02 Visual design (#111) is in Ready For Review and waits for Terry's approval.** All its
  stories, #112 to #132, are merged, deployed and in Ready For Review. Only Terry moves them to
  Completed.
- **His demo (#121) passed on the design as first deployed, before the eleven changes he asked for
  during it (#122 to #132).** He was asked to look over the changed pages before he approves, and to
  try one Create Export on his iPhone, because only a real iPhone can prove that the download starts
  after the status read that comes before it. Neither had been reported when this was written.
- **The last two stories landed on 2026-12-15:** #129, the activity list, as PR #101, `1a11381`,
  deploy run 49588210307; and #130, the import preview and the minus sign, as PR #102, `d93a5d6`,
  deploy run 49605635788.
- **`scripts/milestones.json` lists no milestone.** The architect MUST add `v1.03` when its epic card
  enters In Progress and tell the keeper, which may have stopped the reporter on an empty list.
- **Nothing is in progress.** Work MUST NOT start on v1.03, or on any other card, until Terry says go.
- **The v1.02 dev lead, "MDT v1.02 dev lead (EC2)", is finished.** Its final epic
  report, with all 31 leftovers in one list, is a comment on #111. It was
  archived on 2026-12-15 with Terry's OK.

## Starting v1.03 Burndown rate (#40)

[handoff-v1.02.md](handoff-v1.02.md), under Later epics, lists what the first turn SHOULD settle with
Terry, one question at a time: what the rate measures, where it shows, and whether the API keeps its
date. Its stories MUST NOT be laid out until he says so.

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

## Prompt for the next architect session

Terry MAY paste this into a fresh or cleared architect session on the host, once he has approved
v1.02:

> You are "MDT Architect (EC2)" on the Mileage Dollar Tracker agentspace host, in
> `~/MileageDollarTracker`. Pull main, then read AGENTS.md, README.md and docs/handoff-v1.03.md in
> full, then the working-knowledge sections of docs/handoff-v1.02-t03.md, docs/handoff-v1.02.md,
> docs/handoff-v1.1.md and docs/handoff-v1.0.md. Load the board credentials and read epic card #40
> (v1.03 Burndown rate) and its cards #133 to #135.
> I'm saying go on v1.03: settle the first-turn questions in the handoff with me one at a time, then
> lay out v1.03's stories on the board, add the `v1.03` milestone and tell the keeper to start the
> reporter, and start one Opus/high dev lead titled "MDT v1.03 dev lead (EC2)".
> Walk any step of mine one per turn.
